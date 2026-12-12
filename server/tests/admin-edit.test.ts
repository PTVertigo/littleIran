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

const categoryId = async (type: string, offset = 0) =>
  (await pool.query('SELECT id FROM categories WHERE type = $1 ORDER BY id OFFSET $2 LIMIT 1', [type, offset])).rows[0].id as string;

async function addBusiness(status = 'approved', userId: string | null = null) {
  const { rows } = await pool.query(
    `INSERT INTO businesses (user_id, category_id, name, description, street, city, postal_code, phone, email, website, status, rejection_reason)
     VALUES ($1, $2, 'Saffron House', 'Tea and sweets', '1 Main St', 'Toronto', 'M5V 2T6', '416-555-0100', 'a@b.ca', 'https://old.example', $3, $4) RETURNING id`,
    [userId, await categoryId('business'), status, status === 'rejected' ? 'Old reason' : null],
  );
  await pool.query("INSERT INTO business_hours (business_id, day_of_week, opens_at, closes_at) VALUES ($1, 1, '09:00', '17:00')", [rows[0].id]);
  return rows[0].id as string;
}

async function addEvent(status = 'approved', userId: string | null = null) {
  const { rows } = await pool.query(
    `INSERT INTO events (user_id, category_id, title, description, location, starts_at, ends_at, organizer_name, organizer_contact, status, rejection_reason)
     VALUES ($1, $2, 'Nowruz Gala', 'Celebrate', 'Hamilton', '2027-03-20 18:00-04', '2027-03-20 21:00-04', 'Org', 'org@x.ca', $3, $4) RETURNING id`,
    [userId, await categoryId('event'), status, status === 'rejected' ? 'Old reason' : null],
  );
  return rows[0].id as string;
}

beforeEach(async () => {
  await pool.query('TRUNCATE users RESTART IDENTITY CASCADE');
  await pool.query('DELETE FROM businesses');
  await pool.query('DELETE FROM events');
});

afterAll(async () => {
  await pool.end();
});

// REQ-3.8.12
describe('Editing published content as an administrator', () => {
  let admin: { id: string; token: string };
  let member: { id: string; token: string };

  beforeEach(async () => {
    admin = await signIn('admin@test.com', 'admin');
    member = await signIn('member@test.com', 'user');
  });

  const get = (path: string, token = admin.token) => browser(app, token).get(path);
  const put = (path: string, body: object, token = admin.token) => browser(app, token).put(path).send(body);

  describe('businesses', () => {
    const edited = async () => ({
      name: 'Saffron House Cafe',
      categoryId: await categoryId('business', 1),
      description: 'Tea, sweets and light lunches',
      street: '2 Main St',
      city: 'Hamilton',
      postalCode: 'l8p 1a1',
      phone: '905 555 0199',
      email: 'new@b.ca',
      website: '',
      hours: [
        { day: 2, opens: '10:00', closes: '18:00' },
        { day: 6, opens: '11:00', closes: '15:00' },
      ],
    });

    it('returns the listing as it is now, to fill the edit form', async () => {
      const id = await addBusiness();

      const res = await get(`/api/admin/businesses/${id}`);

      expect(res.status).toBe(200);
      expect(res.body.business).toEqual({
        name: 'Saffron House',
        categoryId: await categoryId('business'),
        description: 'Tea and sweets',
        street: '1 Main St',
        city: 'Toronto',
        postalCode: 'M5V 2T6',
        phone: '416-555-0100',
        email: 'a@b.ca',
        website: 'https://old.example',
        hours: [{ day: 1, opens: '09:00', closes: '17:00' }],
      });
    });

    it('saves every field and replaces the opening hours, with the same checks as a submission', async () => {
      const id = await addBusiness();

      const res = await put(`/api/admin/businesses/${id}`, await edited());

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ business: { id, name: 'Saffron House Cafe', status: 'approved' } });
      const { rows } = await pool.query('SELECT * FROM businesses WHERE id = $1', [id]);
      expect(rows[0]).toMatchObject({
        name: 'Saffron House Cafe', city: 'Hamilton', postal_code: 'L8P 1A1', phone: '905-555-0199', email: 'new@b.ca', website: null, status: 'approved',
      });
      const hours = await pool.query('SELECT day_of_week FROM business_hours WHERE business_id = $1 ORDER BY day_of_week', [id]);
      expect(hours.rows.map((h) => h.day_of_week)).toEqual([2, 6]);
    });

    it('keeps the listing public, with the new details', async () => {
      const id = await addBusiness();
      await put(`/api/admin/businesses/${id}`, await edited());

      const res = await browser(app).get(`/api/businesses/${id}`);

      expect(res.status).toBe(200);
      expect(res.body.business).toMatchObject({ name: 'Saffron House Cafe', city: 'Hamilton' });
    });

    it('keeps the owner of the listing', async () => {
      const id = await addBusiness('approved', member.id);
      await put(`/api/admin/businesses/${id}`, await edited());

      expect((await pool.query('SELECT user_id FROM businesses WHERE id = $1', [id])).rows[0].user_id).toBe(member.id);
    });

    it('rejects bad values and changes nothing', async () => {
      const id = await addBusiness();

      const res = await put(`/api/admin/businesses/${id}`, { ...(await edited()), name: '', email: 'nope', hours: [] });

      expect(res.status).toBe(400);
      expect(Object.keys(res.body.errors)).toEqual(expect.arrayContaining(['name', 'email', 'hours']));
      expect((await pool.query('SELECT name FROM businesses WHERE id = $1', [id])).rows[0].name).toBe('Saffron House');
      expect((await pool.query('SELECT 1 FROM business_hours WHERE business_id = $1', [id])).rowCount).toBe(1);
    });

    it('rejects an event category', async () => {
      const id = await addBusiness();

      const res = await put(`/api/admin/businesses/${id}`, { ...(await edited()), categoryId: await categoryId('event') });

      expect(res.status).toBe(400);
      expect(res.body.errors.categoryId).toBeDefined();
    });

    it.each(['pending', 'rejected'])('answers 404 for a %s listing, which is not published', async (status) => {
      const id = await addBusiness(status);

      expect((await get(`/api/admin/businesses/${id}`)).status).toBe(404);
      const res = await put(`/api/admin/businesses/${id}`, await edited());
      expect(res.status).toBe(404);
      expect((await pool.query('SELECT name, status FROM businesses WHERE id = $1', [id])).rows[0]).toEqual({ name: 'Saffron House', status });
    });

    it('answers 404 for an id that does not exist or is not a number', async () => {
      expect((await get('/api/admin/businesses/99999')).status).toBe(404);
      expect((await put('/api/admin/businesses/99999', await edited())).status).toBe(404);
      expect((await put('/api/admin/businesses/abc', await edited())).status).toBe(404);
    });

    it('refuses a member and changes nothing', async () => {
      const id = await addBusiness('approved', member.id);

      const res = await put(`/api/admin/businesses/${id}`, await edited(), member.token);

      expect(res.status).toBe(403);
      expect((await pool.query('SELECT name FROM businesses WHERE id = $1', [id])).rows[0].name).toBe('Saffron House');
    });

    it('logs who edited which listing, by id only', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      const id = await addBusiness();

      await put(`/api/admin/businesses/${id}`, await edited());

      expect(warn).toHaveBeenCalledWith('security: business edited', { userId: admin.id, businessId: id });
      expect(JSON.stringify(warn.mock.calls)).not.toContain('Cafe');
      warn.mockRestore();
    });
  });

  describe('events', () => {
    const edited = async () => ({
      title: 'Nowruz Gala 2027',
      categoryId: await categoryId('event', 1),
      description: 'Celebrate the new year',
      location: 'Toronto Convention Centre',
      date: '2027-03-21',
      startTime: '19:00',
      endTime: '22:30',
      organizerName: 'New Org',
      organizerContact: 'new@x.ca',
    });

    it('returns the event as it is now, in Ontario time, to fill the edit form', async () => {
      const id = await addEvent();

      const res = await get(`/api/admin/events/${id}`);

      expect(res.status).toBe(200);
      expect(res.body.event).toEqual({
        title: 'Nowruz Gala',
        categoryId: await categoryId('event'),
        description: 'Celebrate',
        location: 'Hamilton',
        date: '2027-03-20',
        startTime: '18:00',
        endTime: '21:00',
        organizerName: 'Org',
        organizerContact: 'org@x.ca',
      });
    });

    it('saves every field and keeps the event published', async () => {
      const id = await addEvent();

      const res = await put(`/api/admin/events/${id}`, await edited());

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ event: { id, title: 'Nowruz Gala 2027', status: 'approved' } });
      const shown = await browser(app).get(`/api/events/${id}`);
      expect(shown.body.event).toMatchObject({ title: 'Nowruz Gala 2027', location: 'Toronto Convention Centre', organizerName: 'New Org' });
      const again = await get(`/api/admin/events/${id}`);
      expect(again.body.event).toMatchObject({ date: '2027-03-21', startTime: '19:00', endTime: '22:30' });
    });

    it('lets the end time be removed', async () => {
      const id = await addEvent();

      await put(`/api/admin/events/${id}`, { ...(await edited()), endTime: '' });

      expect((await get(`/api/admin/events/${id}`)).body.event.endTime).toBe('');
    });

    it('can correct an event that has already happened', async () => {
      const id = await addEvent();

      const res = await put(`/api/admin/events/${id}`, { ...(await edited()), date: '2020-01-05' });

      expect(res.status).toBe(200);
      expect((await get(`/api/admin/events/${id}`)).body.event.date).toBe('2020-01-05');
    });

    it('rejects bad values and changes nothing', async () => {
      const id = await addEvent();

      const res = await put(`/api/admin/events/${id}`, { ...(await edited()), title: '', date: '2027-02-30' });

      expect(res.status).toBe(400);
      expect(Object.keys(res.body.errors)).toEqual(expect.arrayContaining(['title', 'date']));
      expect((await pool.query('SELECT title FROM events WHERE id = $1', [id])).rows[0].title).toBe('Nowruz Gala');
    });

    it('rejects an end time before the start time', async () => {
      const id = await addEvent();

      const res = await put(`/api/admin/events/${id}`, { ...(await edited()), startTime: '20:00', endTime: '19:00' });

      expect(res.status).toBe(400);
    });

    it('rejects a business category', async () => {
      const id = await addEvent();

      const res = await put(`/api/admin/events/${id}`, { ...(await edited()), categoryId: await categoryId('business') });

      expect(res.status).toBe(400);
      expect(res.body.errors.categoryId).toBeDefined();
    });

    it.each(['pending', 'rejected'])('answers 404 for a %s event, which is not published', async (status) => {
      const id = await addEvent(status);

      expect((await get(`/api/admin/events/${id}`)).status).toBe(404);
      expect((await put(`/api/admin/events/${id}`, await edited())).status).toBe(404);
      expect((await pool.query('SELECT title, status FROM events WHERE id = $1', [id])).rows[0]).toEqual({ title: 'Nowruz Gala', status });
    });

    it('answers 404 for an id that does not exist or is not a number', async () => {
      expect((await get('/api/admin/events/99999')).status).toBe(404);
      expect((await put('/api/admin/events/99999', await edited())).status).toBe(404);
      expect((await put('/api/admin/events/abc', await edited())).status).toBe(404);
    });

    it('refuses a member and changes nothing', async () => {
      const id = await addEvent('approved', member.id);

      expect((await put(`/api/admin/events/${id}`, await edited(), member.token)).status).toBe(403);
      expect((await pool.query('SELECT title FROM events WHERE id = $1', [id])).rows[0].title).toBe('Nowruz Gala');
    });

    it('logs who edited which event, by id only', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      const id = await addEvent();

      await put(`/api/admin/events/${id}`, await edited());

      expect(warn).toHaveBeenCalledWith('security: event edited', { userId: admin.id, eventId: id });
      warn.mockRestore();
    });
  });
});
