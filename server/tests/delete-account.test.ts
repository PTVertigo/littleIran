import { browser, sessionToken } from './browser';
import { createApp } from '../src/app';
import { pool } from '../src/db';

const app = createApp();
const password = 'Test123@';

async function signUp(email: string, role: 'user' | 'admin' = 'user') {
  const registered = await browser(app).post('/api/users').send({ email, password, firstName: 'Sara', lastName: 'Ahmadi' });
  await pool.query('UPDATE users SET role = $2 WHERE id = $1', [registered.body.id, role]);
  const login = await browser(app).post('/api/auth/login').send({ email, password });
  return { id: registered.body.id as string, token: sessionToken(login)!, login };
}

const remove = (token: string | undefined, body: object = { password }) =>
  browser(app, token).delete('/api/users/me').send(body);
const logIn = (email: string, pw = password) => browser(app).post('/api/auth/login').send({ email, password: pw });

beforeEach(async () => {
  await pool.query('TRUNCATE users RESTART IDENTITY CASCADE');
  await pool.query('DELETE FROM businesses');
});

afterAll(async () => {
  await pool.end();
});

// REQ-3.2.4
describe('DELETE /api/users/me', () => {
  it('removes the personal information and ends the session', async () => {
    const { id, token } = await signUp('sara@test.com');

    const res = await remove(token);

    expect(res.status).toBe(204);
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
    expect(rows[0]).toMatchObject({ first_name: 'Deleted', last_name: 'user', status: 'inactive' });
    expect(rows[0].email).toBe(`deleted-${id}@deleted.invalid`);
    expect(JSON.stringify(rows[0])).not.toMatch(/sara|ahmadi/i);
    expect((await browser(app, token).get('/api/auth/me')).status).toBe(401);
  });

  it('can no longer be logged in to, with the old password or any other', async () => {
    const { token } = await signUp('sara@test.com');
    await remove(token);

    expect((await logIn('sara@test.com')).status).toBe(401);
    expect((await logIn('sara@test.com', 'Other123@')).status).toBe(401);
  });

  it('frees the email address for a new registration', async () => {
    const { token } = await signUp('sara@test.com');
    await remove(token);

    const again = await browser(app).post('/api/users').send({ email: 'sara@test.com', password, firstName: 'New', lastName: 'Person' });

    expect(again.status).toBe(201);
  });

  it('keeps the submissions and forum posts, now under an anonymous name', async () => {
    const { id, token } = await signUp('sara@test.com');
    const { rows: category } = await pool.query("SELECT id FROM categories WHERE type = 'forum' LIMIT 1");
    await pool.query("INSERT INTO forum_posts (category_id, user_id, title, content) VALUES ($1, $2, 'Tea shops', 'Where?')", [category[0].id, id]);
    const { rows: business } = await pool.query("SELECT id FROM categories WHERE type = 'business' LIMIT 1");
    await pool.query(
      `INSERT INTO businesses (user_id, category_id, name, description, street, city, postal_code, phone, email, status)
       VALUES ($1, $2, 'Saffron House', 'Tea', '1 Main St', 'Toronto', 'M5V 2T6', '4165550100', 'a@b.ca', 'approved')`,
      [id, business[0].id],
    );

    await remove(token);

    const posts = await browser(app).get(`/api/forum/categories/${category[0].id}/posts`);
    expect(posts.body.posts).toHaveLength(1);
    expect(posts.body.posts[0]).toMatchObject({ title: 'Tea shops', authorName: 'Deleted user' });
    const listing = await pool.query('SELECT user_id FROM businesses');
    expect(listing.rows).toEqual([{ user_id: id }]);
  });

  it('hides the public profile', async () => {
    const { id, token } = await signUp('sara@test.com');
    const viewer = await signUp('viewer@test.com');
    await remove(token);

    expect((await browser(app, viewer.token).get(`/api/users/${id}`)).status).toBe(404);
  });

  it('refuses a wrong password and changes nothing', async () => {
    const { id, token } = await signUp('sara@test.com');

    const res = await remove(token, { password: 'Wrong123@' });

    expect(res.status).toBe(400);
    expect(res.body.errors.password).toBeDefined();
    expect((await pool.query('SELECT email FROM users WHERE id = $1', [id])).rows[0].email).toBe('sara@test.com');
    expect((await browser(app, token).get('/api/auth/me')).status).toBe(200);
  });

  it('refuses a missing password', async () => {
    const { token } = await signUp('sara@test.com');

    expect((await remove(token, {})).status).toBe(400);
  });

  it('needs a session', async () => {
    expect((await remove(undefined)).status).toBe(401);
  });

  it('needs the CSRF header', async () => {
    const { token } = await signUp('sara@test.com');
    const request = (await import('supertest')).default;

    const res = await request(app).delete('/api/users/me').set('Cookie', `sid=${token}`).send({ password });

    expect(res.status).toBe(403);
  });

  it('only affects the signed-in account', async () => {
    const { token } = await signUp('sara@test.com');
    await signUp('other@test.com');

    await remove(token);

    expect((await logIn('other@test.com')).status).toBe(200);
  });

  it('lets an administrator delete their account when another administrator remains', async () => {
    const first = await signUp('admin1@test.com', 'admin');
    await signUp('admin2@test.com', 'admin');

    expect((await remove(first.token)).status).toBe(204);
  });

  it('does not let the only administrator delete the account', async () => {
    const { token } = await signUp('admin@test.com', 'admin');

    const res = await remove(token);

    expect(res.status).toBe(409);
    expect((await browser(app, token).get('/api/auth/me')).status).toBe(200);
  });

  it('logs the deletion by id only', async () => {
    const info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    const { id, token } = await signUp('sara@test.com');

    await remove(token);

    expect(info).toHaveBeenCalledWith('security: account deleted', { userId: id });
    expect(JSON.stringify(info.mock.calls)).not.toContain('sara@test.com');
    info.mockRestore();
  });

  it('cannot be undone by an administrator reactivating it', async () => {
    const admin = await signUp('admin@test.com', 'admin');
    const { id, token } = await signUp('sara@test.com');
    await remove(token);

    const res = await browser(app, admin.token).post(`/api/admin/users/${id}/reactivate`).send({});

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/deleted/i);
    expect((await pool.query('SELECT status FROM users WHERE id = $1', [id])).rows[0].status).toBe('inactive');
  });
});
