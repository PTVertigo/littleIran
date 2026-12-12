import request from 'supertest';
import { browser, sessionToken } from './browser';
import { createApp } from '../src/app';
import { pool } from '../src/db';
import { MESSAGE_LIMITS, validateMessage } from '../src/message-validation';

const app = createApp();

async function signIn(email: string, role: 'user' | 'admin' = 'user') {
  const registered = await browser(app).post('/api/users').send({ email, password: 'Test123@', firstName: 'Ada', lastName: role });
  await pool.query('UPDATE users SET role = $2 WHERE id = $1', [registered.body.id, role]);
  const login = await browser(app).post('/api/auth/login').send({ email, password: 'Test123@' });
  return { id: registered.body.id as string, token: sessionToken(login)!, login };
}

const message = { subject: 'Scheduled maintenance', body: 'The site will be down on Sunday at 2 AM.' };

beforeEach(async () => {
  await pool.query('TRUNCATE users RESTART IDENTITY CASCADE');
  await pool.query('TRUNCATE system_messages RESTART IDENTITY CASCADE');
});

afterAll(async () => {
  await pool.end();
});

// REQ-3.8.13
describe('System messages', () => {
  let admin: { id: string; token: string };
  let member: { id: string; token: string };

  beforeEach(async () => {
    admin = await signIn('admin@test.com', 'admin');
    member = await signIn('member@test.com');
  });

  const send = (body: object = message, token: string | null = admin.token) => browser(app, token ?? undefined).post('/api/admin/messages').send(body);
  const inbox = (token: string | null = member.token) => browser(app, token ?? undefined).get('/api/messages');
  const open = (token: string | null = member.token) => browser(app, token ?? undefined).post('/api/messages/read').send({});
  const me = (token: string | null = member.token) => browser(app, token ?? undefined).get('/api/auth/me');

  describe('POST /api/admin/messages', () => {
    it('stores the message and returns it', async () => {
      const res = await send();

      expect(res.status).toBe(201);
      expect(res.body.message).toEqual({ id: expect.any(String), ...message, sentAt: expect.any(String) });
      const { rows } = await pool.query('SELECT sender_id, subject, body FROM system_messages');
      expect(rows).toEqual([{ sender_id: admin.id, ...message }]);
    });

    it('trims the text', async () => {
      const res = await send({ subject: '  Hello  ', body: '  Welcome.  ' });

      expect(res.body.message).toMatchObject({ subject: 'Hello', body: 'Welcome.' });
    });

    it('keeps text exactly as written, markup included, for the page to escape', async () => {
      await send({ subject: '<b>Hi</b>', body: '<script>alert(1)</script>' });

      expect((await inbox()).body.messages[0]).toMatchObject({ subject: '<b>Hi</b>', body: '<script>alert(1)</script>' });
    });

    it.each([
      [{ subject: '', body: 'x' }, 'subject'],
      [{ subject: '   ', body: 'x' }, 'subject'],
      [{ subject: 'x', body: '' }, 'body'],
      [{ subject: 'x'.repeat(MESSAGE_LIMITS.subject + 1), body: 'x' }, 'subject'],
      [{ subject: 'x', body: 'x'.repeat(MESSAGE_LIMITS.body + 1) }, 'body'],
      [{ subject: 'a\0b', body: 'x' }, 'subject'],
      [{ subject: 'x', body: 'a\0b' }, 'body'],
      [{ subject: 5, body: ['x'] }, 'subject'],
      [{}, 'subject'],
    ])('refuses %j, with a message for the %s', async (body, field) => {
      const res = await send(body);

      expect(res.status).toBe(400);
      expect(res.body.errors[field]).toBeDefined();
      expect((await pool.query('SELECT 1 FROM system_messages')).rowCount).toBe(0);
    });

    it('accepts the longest subject and message', async () => {
      const res = await send({ subject: 'x'.repeat(MESSAGE_LIMITS.subject), body: 'y'.repeat(MESSAGE_LIMITS.body) });

      expect(res.status).toBe(201);
    });

    it('refuses a member', async () => {
      expect((await send(message, member.token)).status).toBe(403);
      expect((await pool.query('SELECT 1 FROM system_messages')).rowCount).toBe(0);
    });

    it('needs a session and the CSRF header', async () => {
      expect((await send(message, null)).status).toBe(401);
      const res = await request(app).post('/api/admin/messages').set('Cookie', `sid=${admin.token}`).send(message);
      expect(res.status).toBe(403);
    });

    it('logs who sent it by id only, never the text', async () => {
      const info = jest.spyOn(console, 'info').mockImplementation(() => undefined);

      const res = await send();

      expect(info).toHaveBeenCalledWith('security: system message sent', { userId: admin.id, messageId: res.body.message.id });
      expect(JSON.stringify(info.mock.calls)).not.toContain('maintenance');
      info.mockRestore();
    });
  });

  describe('GET /api/admin/messages', () => {
    it('lists what was sent, newest first, with how many members opened each', async () => {
      await send({ subject: 'First', body: 'One' });
      await send({ subject: 'Second', body: 'Two' });
      await open();

      const res = await browser(app, admin.token).get('/api/admin/messages');

      expect(res.status).toBe(200);
      expect(res.body.messages.map((m: { subject: string }) => m.subject)).toEqual(['Second', 'First']);
      expect(res.body.messages[0]).toMatchObject({ readCount: 1, recipientCount: 2 });
    });

    it('is empty before anything is sent', async () => {
      expect((await browser(app, admin.token).get('/api/admin/messages')).body).toEqual({ messages: [] });
    });

    it('refuses a member', async () => {
      expect((await browser(app, member.token).get('/api/admin/messages')).status).toBe(403);
    });
  });

  describe('GET /api/messages', () => {
    it('lists the messages newest first, unread until opened', async () => {
      await send({ subject: 'First', body: 'One' });
      await send({ subject: 'Second', body: 'Two' });

      const res = await inbox();

      expect(res.status).toBe(200);
      expect(res.body.unread).toBe(2);
      expect(res.body.messages).toEqual([
        { id: expect.any(String), subject: 'Second', body: 'Two', sentAt: expect.any(String), read: false },
        { id: expect.any(String), subject: 'First', body: 'One', sentAt: expect.any(String), read: false },
      ]);
    });

    it('also reaches the administrator who wrote them', async () => {
      await send();

      expect((await inbox(admin.token)).body.unread).toBe(1);
    });

    it('is empty when nothing was sent', async () => {
      expect((await inbox()).body).toEqual({ messages: [], unread: 0 });
    });

    it('does not show messages sent before the member joined', async () => {
      await pool.query("INSERT INTO system_messages (sender_id, subject, body, created_at) VALUES ($1, 'Old news', 'Before you', now() - interval '3 days')", [admin.id]);
      await send();

      const res = await inbox();

      expect(res.body.messages.map((m: { subject: string }) => m.subject)).toEqual(['Scheduled maintenance']);
      expect(res.body.unread).toBe(1);
    });

    it('shows only the latest 50 but counts every unread one', async () => {
      await pool.query(
        `INSERT INTO system_messages (sender_id, subject, body) SELECT $1, 'Message ' || n, 'Text' FROM generate_series(1, 55) AS n`,
        [admin.id],
      );

      const res = await inbox();

      expect(res.body.messages).toHaveLength(50);
      expect(res.body.unread).toBe(55);
    });

    it('needs a session', async () => {
      expect((await inbox(null)).status).toBe(401);
    });
  });

  describe('POST /api/messages/read', () => {
    it('marks everything as read', async () => {
      await send();
      await send({ subject: 'Second', body: 'Two' });

      const res = await open();

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ unread: 0 });
      const after = await inbox();
      expect(after.body.unread).toBe(0);
      expect(after.body.messages.every((m: { read: boolean }) => m.read)).toBe(true);
    });

    it('can be done again without harm', async () => {
      await send();
      await open();

      expect((await open()).status).toBe(200);
      expect((await pool.query('SELECT 1 FROM system_message_reads')).rowCount).toBe(1);
    });

    it('leaves other members\' messages unread', async () => {
      await send();

      await open();

      expect((await inbox(admin.token)).body.unread).toBe(1);
    });

    it('does not cover a message sent afterwards', async () => {
      await send();
      await open();

      await send({ subject: 'Later', body: 'Another' });

      const res = await inbox();
      expect(res.body.unread).toBe(1);
      expect(res.body.messages.map((m: { read: boolean }) => m.read)).toEqual([false, true]);
    });

    it('needs a session and the CSRF header', async () => {
      expect((await open(null)).status).toBe(401);
      const res = await request(app).post('/api/messages/read').set('Cookie', `sid=${member.token}`);
      expect(res.status).toBe(403);
    });
  });

  describe('the unread count in the login and "who am I" answers', () => {
    it('is in the answer to /api/auth/me', async () => {
      expect((await me()).body.unreadMessages).toBe(0);

      await send();

      expect((await me()).body.unreadMessages).toBe(1);
      await open();
      expect((await me()).body.unreadMessages).toBe(0);
    });

    it('is in the answer to logging in', async () => {
      await send();

      const res = await browser(app).post('/api/auth/login').send({ email: 'member@test.com', password: 'Test123@' });

      expect(res.body.unreadMessages).toBe(1);
    });
  });

  describe('when the messages cannot be counted', () => {
    afterEach(() => jest.restoreAllMocks());

    // Logging in must never depend on the messages table: here its queries fail and everything else works
    function breakMessages() {
      const query = pool.query.bind(pool) as (...args: unknown[]) => Promise<unknown>;
      jest.spyOn(pool, 'query').mockImplementation(((...args: unknown[]) =>
        String(args[0]).includes('system_messages') ? Promise.reject(new Error('relation "system_messages" does not exist')) : query(...args)) as never);
      return jest.spyOn(console, 'error').mockImplementation(() => undefined);
    }

    it('still logs in, with nothing shown as unread', async () => {
      const error = breakMessages();

      const res = await browser(app).post('/api/auth/login').send({ email: 'member@test.com', password: 'Test123@' });

      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe('member@test.com');
      expect(res.body.unreadMessages).toBe(0);
      expect(error).toHaveBeenCalledWith('Could not count unread messages', 'relation "system_messages" does not exist');
    });

    it('still answers /api/auth/me', async () => {
      breakMessages();

      const res = await me();

      expect(res.status).toBe(200);
      expect(res.body.unreadMessages).toBe(0);
    });
  });

  it('stays when its sender is removed', async () => {
    await send();

    await pool.query('DELETE FROM users WHERE id = $1', [admin.id]);

    expect((await inbox()).body.messages).toHaveLength(1);
    expect((await pool.query('SELECT sender_id FROM system_messages')).rows[0].sender_id).toBeNull();
  });
});

describe('validateMessage', () => {
  it('gives no value when something is wrong', () => {
    expect(validateMessage(null).value).toBeUndefined();
    expect(validateMessage('text').errors.subject).toBeDefined();
  });
});
