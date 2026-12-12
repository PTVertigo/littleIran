import { inspect } from 'node:util';
import request from 'supertest';
import { browser, sessionToken } from './browser';
import { createApp } from '../src/app';
import { pool } from '../src/db';

const app = createApp();

async function signIn(email: string, role: 'user' | 'admin') {
  const registered = await browser(app).post('/api/users').send({ email, password: 'Test123@', firstName: 'Ada', lastName: role });
  await pool.query('UPDATE users SET role = $2 WHERE id = $1', [registered.body.id, role]);
  const token = sessionToken(await browser(app).post('/api/auth/login').send({ email, password: 'Test123@' }))!;
  return { id: registered.body.id as string, token };
}

const categoryOf = async (type: string) => (await pool.query('SELECT id FROM categories WHERE type = $1 ORDER BY id LIMIT 1', [type])).rows[0].id as string;

async function addBusiness(status = 'pending', userId: string | null = null, name = 'Saffron House') {
  const { rows } = await pool.query(
    `INSERT INTO businesses (user_id, category_id, name, description, street, city, postal_code, phone, email, status, rejection_reason)
     VALUES ($1, $2, $3, 'Tea and sweets', '1 Main St', 'Toronto', 'M5V 2T6', '4165550100', 'a@b.ca', $4, $5) RETURNING id`,
    [userId, await categoryOf('business'), name, status, status === 'rejected' ? 'Old reason' : null],
  );
  return rows[0].id as string;
}

async function addEvent(status = 'pending', userId: string | null = null, title = 'Nowruz Gala') {
  const { rows } = await pool.query(
    `INSERT INTO events (user_id, category_id, title, description, location, starts_at, organizer_name, organizer_contact, status, rejection_reason)
     VALUES ($1, $2, $3, 'Celebrate', 'Hamilton', now() + interval '10 days', 'Org', 'org@x.ca', $4, $5) RETURNING id`,
    [userId, await categoryOf('event'), title, status, status === 'rejected' ? 'Old reason' : null],
  );
  return rows[0].id as string;
}

const statusOf = async (table: 'businesses' | 'events', id: string) =>
  (await pool.query(`SELECT status, rejection_reason FROM ${table} WHERE id = $1`, [id])).rows[0] as { status: string; rejection_reason: string | null };

beforeEach(async () => {
  await pool.query('TRUNCATE users RESTART IDENTITY CASCADE');
  await pool.query('DELETE FROM businesses');
  await pool.query('DELETE FROM events');
});

afterAll(async () => {
  await pool.end();
});

describe('Administrator endpoints', () => {
  let admin: { id: string; token: string };
  let member: { id: string; token: string };

  const get = (path: string, token: string | null) => browser(app, token ?? undefined).get(path);
  const post = (path: string, token: string | null, body: object = {}) => browser(app, token ?? undefined).post(path).send(body);

  beforeEach(async () => {
    admin = await signIn('admin@test.com', 'admin');
    member = await signIn('member@test.com', 'user');
  });

  // Every administrator endpoint; a new one belongs in this list
  const ENDPOINTS = [
    ['get', '/api/admin/submissions'],
    ['get', '/api/admin/users'],
    ['get', '/api/admin/flagged-posts'],
    ['post', '/api/admin/posts/1/hide'],
    ['post', '/api/admin/posts/1/restore'],
    ['delete', '/api/admin/posts/1'],
    ['post', '/api/admin/users/999/deactivate'],
    ['post', '/api/admin/users/1/reactivate'],
    ['post', '/api/admin/businesses/1/approve'],
    ['post', '/api/admin/businesses/1/reject'],
    ['post', '/api/admin/events/1/approve'],
    ['post', '/api/admin/events/1/reject'],
    ['post', '/api/admin/messages'],
    ['get', '/api/admin/messages'],
    ['get', '/api/admin/businesses/1'],
    ['put', '/api/admin/businesses/1'],
    ['get', '/api/admin/events/1'],
    ['put', '/api/admin/events/1'],
  ] as const;

  const call = (method: 'get' | 'post' | 'put' | 'delete', path: string, token: string | null) =>
    // The reason is for a rejection; the subject and body make a valid system message, so the request gets as far as the database
    browser(app, token ?? undefined)[method](path).send({ reason: 'x', subject: 'x', body: 'x' });

  // API-005
  describe('who may use them', () => {
    it.each(ENDPOINTS)('answers 403 to a member who is not an administrator: %s %s', async (method, path) => {
      const res = await call(method, path, member.token);

      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: 'You do not have permission to do that.' });
    });

    it.each(ENDPOINTS)('answers 401 to a visitor with no session: %s %s', async (method, path) => {
      const res = await call(method, path, null);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'Please log in to continue.' });
    });

    it('answers 403 and changes nothing when a member tries to approve', async () => {
      const id = await addBusiness();

      await post(`/api/admin/businesses/${id}/approve`, member.token);

      expect((await statusOf('businesses', id)).status).toBe('pending');
    });

    // REQ-4.1 another site can make an administrator's browser send the cookie, but not the CSRF header
    it.each(ENDPOINTS.filter(([method]) => method !== 'get'))('refuses %s %s without the CSRF header, even with an administrator session', async (method, path) => {
      const res = await request(app)[method](path).set('Cookie', `sid=${admin.token}`).send({ reason: 'x' });

      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: 'This page is out of date. Refresh it and try again.' });
    });

    // SEC-001 (REQ-4.1.1)
    it.each([
      ['post', '/api/admin/users/:id/deactivate'],
      ['post', '/api/admin/users/:id/reactivate'],
      ['post', '/api/admin/posts/:id/hide'],
      ['post', '/api/admin/posts/:id/restore'],
      ['delete', '/api/admin/posts/:id'],
      ['post', '/api/admin/businesses/:id/approve'],
      ['post', '/api/admin/events/:id/reject'],
      ['get', '/api/admin/businesses/:id'],
      ['put', '/api/admin/businesses/:id'],
      ['get', '/api/admin/events/:id'],
      ['put', '/api/admin/events/:id'],
      ['get', '/api/admin/users?page=:id'],
      ['get', '/api/admin/flagged-posts?status=:id'],
      ['get', '/api/admin/flagged-posts?page=:id'],
    ] as const)('treats SQL in %s %s as a bad value, not as SQL', async (method, path) => {
      const res = await call(method, path.replace(':id', encodeURIComponent("1' OR '1'='1'; DROP TABLE users;--")), admin.token);

      expect([400, 404]).toContain(res.status);
      expect((await pool.query("SELECT count(*)::int AS n FROM users WHERE status = 'active'")).rows[0].n).toBe(2);
    });

    it('needs the CSRF header on a decision', async () => {
      const id = await addBusiness();

      const res = await request(app).post(`/api/admin/businesses/${id}/approve`);

      expect(res.status).toBe(403);
      expect((await statusOf('businesses', id)).status).toBe('pending');
    });
  });

  // REQ-4.2.1 to 4.2.4
  describe('when the database fails', () => {
    afterEach(() => jest.restoreAllMocks());

    it.each(ENDPOINTS)('answers with a plain 500 and logs no values: %s %s', async (method, path) => {
      const query = pool.query.bind(pool) as (...args: unknown[]) => Promise<unknown>;
      const failure = Object.assign(new Error('relation "secret_table" does not exist'), { detail: 'Key (email)=(member@test.com)' });
      // The session lookup still works, so the request reaches the endpoint; everything after it fails
      jest.spyOn(pool, 'query').mockImplementation(((...args: unknown[]) =>
        String(args[0]).includes('WITH touched') ? query(...args) : Promise.reject(failure)) as never);
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});

      const res = await call(method, path, admin.token);

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Something went wrong. Please try again.' });
      const logged = inspect(error.mock.calls, { depth: null });
      expect(logged).toContain('relation "secret_table" does not exist');
      expect(logged).not.toContain('member@test.com');
    });
  });

  // REQ-3.8.6
  describe('GET /api/admin/users', () => {
    it('lists every user with email, name, role and status, oldest account first', async () => {
      await pool.query("UPDATE users SET status = 'inactive' WHERE id = $1", [member.id]);

      const res = await get('/api/admin/users', admin.token);

      expect(res.status).toBe(200);
      expect(res.body.users).toEqual([
        { id: admin.id, email: 'admin@test.com', firstName: 'Ada', lastName: 'admin', role: 'admin', status: 'active', createdAt: expect.any(String) },
        { id: member.id, email: 'member@test.com', firstName: 'Ada', lastName: 'user', role: 'user', status: 'inactive', createdAt: expect.any(String) },
      ]);
      expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: 2, totalPages: 1 });
    });

    it('never sends password hashes, reset tokens or lockout details', async () => {
      const res = await get('/api/admin/users', admin.token);

      expect(JSON.stringify(res.body)).not.toMatch(/password|hash|reset|failed|locked/i);
    });

    it('shows 20 to a page', async () => {
      await pool.query(
        `INSERT INTO users (email, password_hash, first_name, last_name)
         SELECT 'user' || n || '@test.com', 'x', 'Bulk', 'User' || n FROM generate_series(1, 23) n`,
      );

      const first = await get('/api/admin/users?page=1', admin.token);
      const second = await get('/api/admin/users?page=2', admin.token);

      expect(first.body.users).toHaveLength(20);
      expect(second.body.users).toHaveLength(5);
      expect(second.body).toMatchObject({ page: 2, total: 25, totalPages: 2 });
    });

    it.each(['0', 'abc', '-1', '1e3'])('refuses the page number %s', async (page) => {
      const res = await get(`/api/admin/users?page=${page}`, admin.token);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'Choose a page number from 1 upward.' });
    });
  });

  // REQ-3.8.7
  describe('POST /api/admin/users/:id/deactivate', () => {
    const deactivate = (id: string, token: string | null = admin.token) => post(`/api/admin/users/${id}/deactivate`, token);
    const accountStatus = async (id: string) => (await pool.query('SELECT status FROM users WHERE id = $1', [id])).rows[0].status as string;
    const logIn = (password = 'Test123@') => browser(app).post('/api/auth/login').send({ email: 'member@test.com', password });

    it('marks the account inactive', async () => {
      const res = await deactivate(member.id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ user: { id: member.id, status: 'inactive' } });
      expect(await accountStatus(member.id)).toBe('inactive');
    });

    it('ends the sessions the member already has', async () => {
      await deactivate(member.id);

      expect((await get('/api/auth/me', member.token)).status).toBe(401);
      expect((await pool.query('SELECT 1 FROM sessions WHERE user_id = $1', [member.id])).rowCount).toBe(0);
      expect((await get('/api/auth/me', admin.token)).status).toBe(200);
    });

    it('stops the account from logging in, and says why', async () => {
      await deactivate(member.id);

      const res = await logIn();

      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: 'This account has been deactivated. Contact an administrator.' });
      expect(sessionToken(res)).toBeUndefined();
    });

    it('does not say an account is deactivated to someone with the wrong password', async () => {
      await deactivate(member.id);

      const res = await logIn('Wrong123@');

      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'Invalid credentials' });
    });

    it('withdraws a password reset link', async () => {
      await pool.query("UPDATE users SET reset_token_hash = 'abc', reset_token_expires_at = now() + interval '1 hour' WHERE id = $1", [member.id]);

      await deactivate(member.id);

      expect((await pool.query('SELECT reset_token_hash FROM users WHERE id = $1', [member.id])).rows[0].reset_token_hash).toBeNull();
    });

    // REQ-4.2.2 / 4.2.3
    it('logs who deactivated which account, by id only', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

      await deactivate(member.id);

      expect(warn).toHaveBeenCalledWith('security: account deactivated', { userId: admin.id, targetUserId: member.id });
      warn.mockRestore();
    });

    it('will not let administrators deactivate themselves', async () => {
      const res = await deactivate(admin.id);

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: 'You cannot deactivate your own account.' });
      expect(await accountStatus(admin.id)).toBe('active');
    });

    it('answers 409 for an account that is already deactivated', async () => {
      await deactivate(member.id);

      const res = await deactivate(member.id);

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: 'This account is already deactivated.' });
    });

    it.each(['999999', 'abc', '1;DROP TABLE users'])('answers 404 for the id "%s"', async (id) => {
      const res = await deactivate(encodeURIComponent(id));

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'User not found.' });
    });

    it('changes nothing when a member tries it', async () => {
      await deactivate(admin.id, member.token);

      expect(await accountStatus(admin.id)).toBe('active');
    });

    it('needs the CSRF header', async () => {
      const res = await request(app).post(`/api/admin/users/${member.id}/deactivate`);

      expect(res.status).toBe(403);
      expect(await accountStatus(member.id)).toBe('active');
    });
  });

  // REQ-3.8.8
  describe('POST /api/admin/users/:id/reactivate', () => {
    const reactivate = (id: string, token: string | null = admin.token) => post(`/api/admin/users/${id}/reactivate`, token);
    const logIn = () => browser(app).post('/api/auth/login').send({ email: 'member@test.com', password: 'Test123@' });
    const deactivateMember = () => post(`/api/admin/users/${member.id}/deactivate`, admin.token);

    it('makes a deactivated account active, which can then log in', async () => {
      await deactivateMember();

      const res = await reactivate(member.id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ user: { id: member.id, status: 'active' } });
      expect((await logIn()).status).toBe(200);
    });

    it('does not bring back the sessions that were ended', async () => {
      await deactivateMember();

      await reactivate(member.id);

      expect((await get('/api/auth/me', member.token)).status).toBe(401);
    });

    it('clears an earlier lockout', async () => {
      await deactivateMember();
      await pool.query("UPDATE users SET failed_login_count = 5, first_failed_login_at = now(), locked_until = now() + interval '30 minutes' WHERE id = $1", [member.id]);

      await reactivate(member.id);

      expect((await logIn()).status).toBe(200);
    });

    // REQ-4.2.2 / 4.2.3
    it('logs who reactivated which account, by id only', async () => {
      await deactivateMember();
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

      await reactivate(member.id);

      expect(warn).toHaveBeenCalledWith('security: account reactivated', { userId: admin.id, targetUserId: member.id });
      warn.mockRestore();
    });

    it('answers 409 for an account that is already active, leaving any lockout in place', async () => {
      await pool.query("UPDATE users SET locked_until = now() + interval '30 minutes' WHERE id = $1", [member.id]);

      const res = await reactivate(member.id);

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: 'This account is already active.' });
      expect((await logIn()).status).toBe(423);
    });

    it.each(['999999', 'abc', '1;DROP TABLE users'])('answers 404 for the id "%s"', async (id) => {
      const res = await reactivate(encodeURIComponent(id));

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'User not found.' });
    });

    it('changes nothing without the CSRF header', async () => {
      await deactivateMember();

      const res = await request(app).post(`/api/admin/users/${member.id}/reactivate`);

      expect(res.status).toBe(403);
      expect((await logIn()).status).toBe(403);
    });
  });

  // REQ-3.8.9
  describe('GET /api/admin/flagged-posts', () => {
    async function addPost(title: string, status = 'flagged', authorId: string | null = member.id) {
      const { rows } = await pool.query(
        `INSERT INTO forum_posts (user_id, category_id, title, content, status) VALUES ($1, $2, $3, 'Some words.', $4) RETURNING id`,
        [authorId, await categoryOf('forum'), title, status],
      );
      return rows[0].id as string;
    }
    const addFlag = (postId: string, userId: string, reason: string | null, hoursAgo = 1) =>
      pool.query('INSERT INTO forum_flags (post_id, user_id, reason, created_at) VALUES ($1, $2, $3, now() - make_interval(hours => $4))', [postId, userId, reason, hoursAgo]);

    beforeEach(async () => {
      await pool.query('DELETE FROM forum_posts');
    });

    it('lists a flagged post with its author and every flag, oldest flag first', async () => {
      const id = await addPost('Spam');
      await addFlag(id, admin.id, null, 1);
      await addFlag(id, member.id, 'Rude', 5);

      const res = await get('/api/admin/flagged-posts', admin.token);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ page: 1, pageSize: 10, total: 1, totalPages: 1 });
      expect(res.body.posts[0]).toMatchObject({
        id, title: 'Spam', content: 'Some words.', category: expect.any(String), authorId: member.id,
        authorName: 'Ada user', authorEmail: 'member@test.com', flagCount: 2,
      });
      expect(res.body.posts[0].flags).toEqual([
        { reason: 'Rude', createdAt: expect.any(String), reporterName: 'Ada user', reporterEmail: 'member@test.com' },
        { reason: null, createdAt: expect.any(String), reporterName: 'Ada admin', reporterEmail: 'admin@test.com' },
      ]);
    });

    it('puts the longest waiting post first and leaves out approved and hidden posts', async () => {
      await addFlag(await addPost('Newer'), member.id, null, 1);
      await addFlag(await addPost('Older'), member.id, null, 8);
      await addPost('Fine', 'approved');
      await addFlag(await addPost('Gone', 'hidden'), member.id, null, 20);

      const res = await get('/api/admin/flagged-posts', admin.token);

      expect(res.body.posts.map((p: { title: string }) => p.title)).toEqual(['Older', 'Newer']);
      expect(res.body.total).toBe(2);
    });

    it('keeps a post whose author account was deleted', async () => {
      await addFlag(await addPost('Orphan', 'flagged', null), member.id, null);

      const res = await get('/api/admin/flagged-posts', admin.token);

      expect(res.body.posts[0]).toMatchObject({ title: 'Orphan', authorId: null, authorName: null, authorEmail: null });
    });

    it('lists a post a member has just flagged', async () => {
      const id = await addPost('Reported', 'approved', admin.id);

      await post(`/api/forum/posts/${id}/flag`, member.token, { reason: 'Off topic' });
      const res = await get('/api/admin/flagged-posts', admin.token);

      expect(res.body.posts).toHaveLength(1);
      expect(res.body.posts[0].flags[0].reason).toBe('Off topic');
    });

    it('shows 10 to a page', async () => {
      for (let n = 0; n < 12; n += 1) await addFlag(await addPost(`Post ${n}`), member.id, null, 30 - n);

      const second = await get('/api/admin/flagged-posts?page=2', admin.token);

      expect(second.body.posts.map((p: { title: string }) => p.title)).toEqual(['Post 10', 'Post 11']);
      expect(second.body).toMatchObject({ page: 2, total: 12, totalPages: 2 });
    });

    it('refuses a bad page number', async () => {
      expect((await get('/api/admin/flagged-posts?page=abc', admin.token)).status).toBe(400);
    });
  });

  // REQ-3.8.10
  describe('hiding and restoring a post', () => {
    let postId: string;
    let forumCategory: string;

    beforeEach(async () => {
      await pool.query('DELETE FROM forum_posts');
      forumCategory = await categoryOf('forum');
      postId = (await pool.query(
        "INSERT INTO forum_posts (user_id, category_id, title, content) VALUES ($1, $2, 'Unwanted', 'Buy now') RETURNING id",
        [member.id, forumCategory],
      )).rows[0].id;
      await post(`/api/forum/posts/${postId}/flag`, member.token, { reason: 'Spam' });
    });

    const act = (action: 'hide' | 'restore', id = postId, token: string | null = admin.token) => post(`/api/admin/posts/${id}/${action}`, token);
    const stored = async () => (await pool.query('SELECT status FROM forum_posts WHERE id = $1', [postId])).rows[0].status as string;
    const flagCount = async () => (await pool.query('SELECT 1 FROM forum_flags WHERE post_id = $1', [postId])).rowCount;
    const publicTitles = async (path: string) => (await get(path, null)).body.posts.map((p: { title: string }) => p.title);

    it('hides a flagged post from every public view', async () => {
      const res = await act('hide');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ post: { id: postId, status: 'hidden' } });
      expect(await publicTitles(`/api/forum/categories/${forumCategory}/posts`)).toEqual([]);
      expect(await publicTitles('/api/forum/posts?search=unwanted')).toEqual([]);
      expect((await get(`/api/forum/posts/${postId}`, null)).status).toBe(404);
      expect((await get(`/api/forum/posts/${postId}/comments`, null)).status).toBe(404);
    });

    it('moves it from the waiting list to the hidden list, keeping the flags', async () => {
      await act('hide');

      expect((await get('/api/admin/flagged-posts', admin.token)).body.total).toBe(0);
      const hidden = await get('/api/admin/flagged-posts?status=hidden', admin.token);
      expect(hidden.body.posts[0]).toMatchObject({ id: postId, flagCount: 1 });
    });

    it('restores a hidden post and clears its flags', async () => {
      await act('hide');

      const res = await act('restore');

      expect(res.body).toEqual({ post: { id: postId, status: 'approved' } });
      expect((await get(`/api/forum/posts/${postId}`, null)).status).toBe(200);
      expect(await flagCount()).toBe(0);
    });

    it('keeps a flagged post that is fine, and a later flag brings it back', async () => {
      await act('restore');
      expect(await stored()).toBe('approved');

      await post(`/api/forum/posts/${postId}/flag`, member.token, { reason: 'Again' });

      expect((await get('/api/admin/flagged-posts', admin.token)).body.posts[0].flags).toEqual([expect.objectContaining({ reason: 'Again' })]);
    });

    it('hides only a flagged post, and restores only a flagged or hidden one', async () => {
      await act('restore');

      expect((await act('hide')).status).toBe(409);
      expect((await act('restore')).status).toBe(409);
      expect(await stored()).toBe('approved');
    });

    // REQ-4.2.2
    it('logs who hid which post', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

      await act('hide');

      expect(warn).toHaveBeenCalledWith('security: forum post hidden', { userId: admin.id, postId });
      warn.mockRestore();
    });

    it.each(['hide', 'restore'] as const)('answers 404 to %s of a post that does not exist', async (action) => {
      expect((await act(action, '999999')).status).toBe(404);
      expect((await act(action, 'abc')).status).toBe(404);
    });

    it('changes nothing for a member or without the CSRF header', async () => {
      await act('hide', postId, member.token);
      await request(app).post(`/api/admin/posts/${postId}/hide`);

      expect(await stored()).toBe('flagged');
    });

    it('refuses an unknown list', async () => {
      expect((await get('/api/admin/flagged-posts?status=approved', admin.token)).status).toBe(400);
    });
  });

  // REQ-3.8.11
  describe('DELETE /api/admin/posts/:id', () => {
    async function addPost(status = 'flagged') {
      const { rows } = await pool.query(
        "INSERT INTO forum_posts (user_id, category_id, title, content, status) VALUES ($1, $2, 'Unwanted', 'Buy now', $3) RETURNING id",
        [member.id, await categoryOf('forum'), status],
      );
      const id = rows[0].id as string;
      await pool.query("INSERT INTO forum_comments (post_id, user_id, content) VALUES ($1, $2, 'No thanks')", [id, member.id]);
      await pool.query('INSERT INTO forum_flags (post_id, user_id) VALUES ($1, $2)', [id, member.id]);
      return id;
    }
    const remove = (id: string, token: string | null = admin.token) => browser(app, token ?? undefined).delete(`/api/admin/posts/${id}`);
    const rowsFor = async (table: 'forum_posts' | 'forum_comments' | 'forum_flags', id: string) =>
      (await pool.query(`SELECT 1 FROM ${table} WHERE ${table === 'forum_posts' ? 'id' : 'post_id'} = $1`, [id])).rowCount;

    it.each(['approved', 'flagged', 'hidden'])('deletes a %s post with its comments and flags', async (status) => {
      const id = await addPost(status);

      const res = await remove(id);

      expect(res.status).toBe(204);
      expect(await rowsFor('forum_posts', id)).toBe(0);
      expect(await rowsFor('forum_comments', id)).toBe(0);
      expect(await rowsFor('forum_flags', id)).toBe(0);
      expect((await get(`/api/forum/posts/${id}`, null)).status).toBe(404);
    });

    it('leaves other posts alone', async () => {
      const kept = await addPost();

      await remove(await addPost());

      expect(await rowsFor('forum_posts', kept)).toBe(1);
      expect(await rowsFor('forum_comments', kept)).toBe(1);
    });

    // REQ-4.2.2
    it('logs who deleted which post', async () => {
      const id = await addPost();
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

      await remove(id);

      expect(warn).toHaveBeenCalledWith('security: forum post deleted', { userId: admin.id, postId: id });
      warn.mockRestore();
    });

    it.each(['999999', 'abc', '1;DROP TABLE users'])('answers 404 for the id "%s"', async (id) => {
      const res = await remove(encodeURIComponent(id));

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Post not found.' });
    });

    // API-005
    it('refuses a member, a visitor and a request without the CSRF header, and deletes nothing', async () => {
      const id = await addPost();

      expect((await remove(id, member.token)).status).toBe(403);
      expect((await remove(id, null)).status).toBe(401);
      expect((await request(app).delete(`/api/admin/posts/${id}`)).status).toBe(403);
      expect(await rowsFor('forum_posts', id)).toBe(1);
    });
  });

  // REQ-3.8.1
  describe('GET /api/admin/submissions', () => {
    it('lists the pending businesses and events with who submitted them, oldest first', async () => {
      const first = await addBusiness('pending', member.id, 'First');
      await addBusiness('pending', null, 'Second');
      const event = await addEvent('pending', member.id);

      const res = await get('/api/admin/submissions', admin.token);

      expect(res.status).toBe(200);
      expect(res.body.businesses.map((b: { title: string }) => b.title)).toEqual(['First', 'Second']);
      expect(res.body.businesses[0]).toMatchObject({
        id: first, category: expect.any(String), submitterId: member.id, submitterName: 'Ada user', submitterEmail: 'member@test.com',
      });
      expect(res.body.businesses[1]).toMatchObject({ submitterId: null, submitterName: null });
      expect(res.body.events).toHaveLength(1);
      expect(res.body.events[0]).toMatchObject({ id: event, title: 'Nowruz Gala', startsAt: expect.any(String) });
    });

    it('leaves out approved and rejected submissions', async () => {
      await addBusiness('approved');
      await addBusiness('rejected');
      await addEvent('approved');
      await addEvent('rejected');

      const res = await get('/api/admin/submissions', admin.token);

      expect(res.body).toEqual({ businesses: [], events: [], flaggedPosts: 0 });
    });

    // REQ-3.8.9 the dashboard says how many reported posts are waiting
    it('counts the forum posts waiting for review, and only those', async () => {
      await pool.query('DELETE FROM forum_posts');
      const category = await categoryOf('forum');
      for (const status of ['flagged', 'flagged', 'hidden', 'approved']) {
        await pool.query("INSERT INTO forum_posts (user_id, category_id, title, content, status) VALUES ($1, $2, 'Post', 'Some words.', $3)", [member.id, category, status]);
      }

      const res = await get('/api/admin/submissions', admin.token);

      expect(res.body.flaggedPosts).toBe(2);
    });
  });

  // REQ-3.8.2 to 3.8.5
  describe.each([
    ['businesses', 'business', addBusiness],
    ['events', 'event', addEvent],
  ] as const)('%s', (table, key, add) => {
    it('approves a pending submission, which then appears in the public list', async () => {
      const id = await add();
      expect((await request(app).get(`/api/${table}/${id}`)).status).toBe(404);

      const res = await post(`/api/admin/${table}/${id}/approve`, admin.token);

      expect(res.status).toBe(200);
      expect(res.body[key]).toEqual({ id, status: 'approved' });
      expect(await statusOf(table, id)).toEqual({ status: 'approved', rejection_reason: null });
      expect((await request(app).get(`/api/${table}/${id}`)).status).toBe(200);
    });

    it('rejects a pending submission with a trimmed reason, and it stays out of the public list', async () => {
      const id = await add();

      const res = await post(`/api/admin/${table}/${id}/reject`, admin.token, { reason: '  Missing the address.  ' });

      expect(res.status).toBe(200);
      expect(res.body[key]).toEqual({ id, status: 'rejected' });
      expect(await statusOf(table, id)).toEqual({ status: 'rejected', rejection_reason: 'Missing the address.' });
      expect((await request(app).get(`/api/${table}/${id}`)).status).toBe(404);
    });

    it.each([
      [{}, 'Give the reason for the rejection.'],
      [{ reason: '   ' }, 'Give the reason for the rejection.'],
      [{ reason: 5 }, 'Give the reason for the rejection.'],
      [{ reason: 'x'.repeat(501) }, 'The reason can be at most 500 characters.'],
      [{ reason: 'a\0b' }, 'The reason contains characters that are not allowed.'],
    ])('refuses a rejection with %j', async (body, message) => {
      const id = await add();

      const res = await post(`/api/admin/${table}/${id}/reject`, admin.token, body);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ errors: { reason: message } });
      expect((await statusOf(table, id)).status).toBe('pending');
    });

    it('keeps markup and SQL in the reason as plain text', async () => {
      const id = await add();
      const reason = "<script>x</script>'; DROP TABLE users;--";

      await post(`/api/admin/${table}/${id}/reject`, admin.token, { reason });

      expect((await statusOf(table, id)).rejection_reason).toBe(reason);
    });

    // REQ-4.2.2 / 4.2.3
    it.each([
      ['approve', 'approved'],
      ['reject', 'rejected'],
    ])('logs who decided which submission, by id only: %s', async (action, status) => {
      const id = await add();
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      warn.mockClear(); // forget what earlier tests logged

      await post(`/api/admin/${table}/${id}/${action}`, admin.token, { reason: 'Call Sam at 416 555 0100' });
      await post(`/api/admin/${table}/${id}/${action}`, admin.token, { reason: 'Again' });

      // Once: the second request changed nothing
      expect(warn.mock.calls).toEqual([[`security: ${key} ${status}`, { userId: admin.id, [`${key}Id`]: id }]]);
      warn.mockRestore();
    });

    it('answers 409 for a submission that was already decided, and keeps the first decision', async () => {
      const id = await add();
      await post(`/api/admin/${table}/${id}/approve`, admin.token);

      const again = await post(`/api/admin/${table}/${id}/reject`, admin.token, { reason: 'Changed my mind' });
      const twice = await post(`/api/admin/${table}/${id}/approve`, admin.token);

      expect(again.status).toBe(409);
      expect(twice.status).toBe(409);
      expect(await statusOf(table, id)).toEqual({ status: 'approved', rejection_reason: null });
    });

    it.each(['99999', 'abc', '0', '-1', '1;DROP TABLE users'])('answers 404 for the id %p', async (id) => {
      const approve = await post(`/api/admin/${table}/${encodeURIComponent(id)}/approve`, admin.token);
      const reject = await post(`/api/admin/${table}/${encodeURIComponent(id)}/reject`, admin.token, { reason: 'No' });

      expect(approve.status).toBe(404);
      expect(reject.status).toBe(404);
    });
  });
});
