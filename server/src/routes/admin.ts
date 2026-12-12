import { Router } from 'express';
import { validateBusiness } from '../business-validation';
import { pool } from '../db';
import { validateEvent } from '../event-validation';
import { validateMessage } from '../message-validation';
import { requireAdmin } from '../middleware/admin';
import { logSecurity } from '../security-log';
import { PAGE_SIZE, USER_PAGE_SIZE, pageDetails, parsePage } from '../pagination';
import { isRecordId } from '../validation';

export const adminRouter = Router();
adminRouter.use(requireAdmin);

export const REASON_MAX = 500;

// REQ-3.8.1 everything waiting for a decision, oldest first so nothing is left behind. It also says how many forum
// posts members have reported (REQ-3.8.9), so the dashboard can point the administrator at them; the posts
// themselves come from /flagged-posts.
adminRouter.get('/submissions', async (_req, res) => {
  const businesses = await pool.query(
    `SELECT b.id, b.name AS title, c.name AS category, b.description, b.city AS location, b.created_at AS "submittedAt",
            u.id AS "submitterId", u.first_name || ' ' || u.last_name AS "submitterName", u.email AS "submitterEmail"
     FROM businesses b JOIN categories c ON c.id = b.category_id LEFT JOIN users u ON u.id = b.user_id
     WHERE b.status = 'pending' ORDER BY b.created_at, b.id`,
  );
  const events = await pool.query(
    `SELECT e.id, e.title, c.name AS category, e.description, e.location, e.starts_at AS "startsAt", e.created_at AS "submittedAt",
            u.id AS "submitterId", u.first_name || ' ' || u.last_name AS "submitterName", u.email AS "submitterEmail"
     FROM events e JOIN categories c ON c.id = e.category_id LEFT JOIN users u ON u.id = e.user_id
     WHERE e.status = 'pending' ORDER BY e.created_at, e.id`,
  );
  const flagged = await pool.query("SELECT count(*)::int AS total FROM forum_posts WHERE status = 'flagged'");
  res.json({ businesses: businesses.rows, events: events.rows, flaggedPosts: flagged.rows[0].total });
});

// REQ-3.8.6 every registered user with email, name, role and account status, oldest account first, 20 to a page.
// Password hashes, reset tokens and lockout counters are never selected.
adminRouter.get('/users', async (req, res) => {
  const paging = parsePage(req.query.page);
  if ('error' in paging) {
    res.status(400).json({ error: paging.error });
    return;
  }
  const count = await pool.query('SELECT count(*)::int AS total FROM users');
  const { rows } = await pool.query(
    `SELECT id, email, first_name AS "firstName", last_name AS "lastName", role, status, created_at AS "createdAt"
     FROM users ORDER BY created_at, id LIMIT ${USER_PAGE_SIZE} OFFSET $1`,
    [(paging.page - 1) * USER_PAGE_SIZE],
  );
  res.json({ users: rows, ...pageDetails(paging.page, count.rows[0].total, USER_PAGE_SIZE) });
});

// REQ-3.8.7 deactivate an account. In one statement the account is marked inactive, any reset link is withdrawn
// and every session it holds is ended. Administrators cannot deactivate themselves, so one always remains.
adminRouter.post('/users/:id/deactivate', async (req, res) => {
  const id = String(req.params.id);
  const adminId = req.auth!.user.id;
  if (!isRecordId(id)) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (id === String(adminId)) {
    res.status(409).json({ error: 'You cannot deactivate your own account.' });
    return;
  }
  const { rows } = await pool.query(
    `WITH changed AS (
       UPDATE users SET status = 'inactive', reset_token_hash = NULL, reset_token_expires_at = NULL
       WHERE id = $1 AND status = 'active' RETURNING id
     ), ended AS (
       DELETE FROM sessions WHERE user_id IN (SELECT id FROM changed)
     )
     SELECT id FROM changed`,
    [id],
  );
  if (rows[0]) {
    logSecurity('account deactivated', { userId: adminId, targetUserId: rows[0].id });
    res.json({ user: { id: rows[0].id, status: 'inactive' } });
    return;
  }
  const exists = await pool.query('SELECT 1 FROM users WHERE id = $1', [id]);
  if (exists.rowCount) res.status(409).json({ error: 'This account is already deactivated.' });
  else res.status(404).json({ error: 'User not found.' });
});

// REQ-3.8.8 reactivate a deactivated account. Any lockout from before is cleared, so the member can log in at once.
// Sessions ended by the deactivation stay ended.
adminRouter.post('/users/:id/reactivate', async (req, res) => {
  const id = String(req.params.id);
  if (!isRecordId(id)) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const { rows } = await pool.query(
    `UPDATE users SET status = 'active', failed_login_count = 0, first_failed_login_at = NULL, locked_until = NULL
     WHERE id = $1 AND status = 'inactive' AND email NOT LIKE '%@deleted.invalid' RETURNING id`,
    [id],
  );
  if (rows[0]) {
    logSecurity('account reactivated', { userId: req.auth!.user.id, targetUserId: rows[0].id });
    res.json({ user: { id: rows[0].id, status: 'active' } });
    return;
  }
  const exists = await pool.query('SELECT email FROM users WHERE id = $1', [id]);
  if (!exists.rowCount) res.status(404).json({ error: 'User not found.' });
  // REQ-3.2.4 an account its owner deleted has no one to give it back to
  else if (exists.rows[0].email.endsWith('@deleted.invalid')) {
    res.status(409).json({ error: 'The owner deleted this account, so it cannot be reactivated.' });
  } else res.status(409).json({ error: 'This account is already active.' });
});

// REQ-3.8.12 correct a published business listing. Only an approved listing can be edited here (a pending or
// rejected one belongs to its submitter's review), and it stays approved, so it does not leave the directory.
// The GET fills the edit form with the listing as it is now.
adminRouter.get('/businesses/:id', async (req, res) => {
  const id = String(req.params.id);
  const found = isRecordId(id)
    ? await pool.query(
        `SELECT name, category_id AS "categoryId", description, street, city, postal_code AS "postalCode", phone, email,
                coalesce(website, '') AS website
         FROM businesses WHERE id = $1 AND status = 'approved'`,
        [id],
      )
    : { rows: [] };
  if (!found.rows[0]) {
    res.status(404).json({ error: 'Business not found.' });
    return;
  }
  const { rows: hours } = await pool.query(
    `SELECT day_of_week AS day, to_char(opens_at, 'HH24:MI') AS opens, to_char(closes_at, 'HH24:MI') AS closes
     FROM business_hours WHERE business_id = $1 ORDER BY day_of_week`,
    [id],
  );
  res.json({ business: { ...found.rows[0], hours } });
});

adminRouter.put('/businesses/:id', async (req, res) => {
  const id = String(req.params.id);
  const published = isRecordId(id)
    ? await pool.query("SELECT 1 FROM businesses WHERE id = $1 AND status = 'approved'", [id])
    : { rowCount: 0 };
  if (!published.rowCount) {
    res.status(404).json({ error: 'Business not found.' });
    return;
  }

  const { errors, value } = validateBusiness(req.body);
  if (!value) {
    res.status(400).json({ errors });
    return;
  }
  const category = await pool.query("SELECT 1 FROM categories WHERE id = $1 AND type = 'business'", [value.categoryId]);
  if (!category.rowCount) {
    res.status(400).json({ errors: { categoryId: 'Choose a category.' } });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE businesses SET category_id = $2, name = $3, description = $4, street = $5, city = $6, postal_code = $7,
              phone = $8, email = $9, website = $10
       WHERE id = $1 AND status = 'approved'`,
      [id, value.categoryId, value.name, value.description, value.street, value.city, value.postalCode, value.phone, value.email, value.website],
    );
    if (!updated.rowCount) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Business not found.' });
      return;
    }
    await client.query('DELETE FROM business_hours WHERE business_id = $1', [id]);
    for (const { day, opens, closes } of value.hours) {
      await client.query(
        'INSERT INTO business_hours (business_id, day_of_week, opens_at, closes_at) VALUES ($1, $2, $3, $4)',
        [id, day, opens, closes],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  logSecurity('business edited', { userId: req.auth!.user.id, businessId: id });
  res.json({ business: { id, name: value.name, status: 'approved' } });
});

// REQ-3.8.12 the same for a published event. The date and times are Ontario wall-clock time. There is no
// "must be in the future" rule here, since a mistake in an event that has already happened is worth fixing too.
adminRouter.get('/events/:id', async (req, res) => {
  const id = String(req.params.id);
  const found = isRecordId(id)
    ? await pool.query(
        `SELECT title, category_id AS "categoryId", description, location,
                to_char(starts_at AT TIME ZONE 'America/Toronto', 'YYYY-MM-DD') AS date,
                to_char(starts_at AT TIME ZONE 'America/Toronto', 'HH24:MI') AS "startTime",
                coalesce(to_char(ends_at AT TIME ZONE 'America/Toronto', 'HH24:MI'), '') AS "endTime",
                organizer_name AS "organizerName", organizer_contact AS "organizerContact"
         FROM events WHERE id = $1 AND status = 'approved'`,
        [id],
      )
    : { rows: [] };
  if (!found.rows[0]) {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }
  res.json({ event: found.rows[0] });
});

adminRouter.put('/events/:id', async (req, res) => {
  const id = String(req.params.id);
  const published = isRecordId(id)
    ? await pool.query("SELECT 1 FROM events WHERE id = $1 AND status = 'approved'", [id])
    : { rowCount: 0 };
  if (!published.rowCount) {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }

  const { errors, value } = validateEvent(req.body);
  if (!value) {
    res.status(400).json({ errors });
    return;
  }
  const category = await pool.query("SELECT 1 FROM categories WHERE id = $1 AND type = 'event'", [value.categoryId]);
  if (!category.rowCount) {
    res.status(400).json({ errors: { categoryId: 'Choose a category.' } });
    return;
  }

  const { rows } = await pool.query<{ id: string }>(
    `WITH times AS (
       SELECT ($2::date + $3::time) AT TIME ZONE 'America/Toronto' AS starts_at,
              CASE WHEN $4::time IS NULL THEN NULL ELSE ($2::date + $4::time) AT TIME ZONE 'America/Toronto' END AS ends_at
     )
     UPDATE events SET category_id = $5, title = $6, description = $7, location = $8, organizer_name = $9, organizer_contact = $10,
            starts_at = times.starts_at, ends_at = times.ends_at
     FROM times
     WHERE events.id = $1 AND events.status = 'approved'
     RETURNING events.id`,
    [id, value.date, value.startTime, value.endTime, value.categoryId, value.title, value.description, value.location, value.organizerName, value.organizerContact],
  );
  if (!rows[0]) {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }
  logSecurity('event edited', { userId: req.auth!.user.id, eventId: id });
  res.json({ event: { id, title: value.title, status: 'approved' } });
});

// REQ-3.8.13 send a message to every member. It shows up in each member's Messages page, and in the count
// next to it, until they open it. Members who join later do not get it.
adminRouter.post('/messages', async (req, res) => {
  const { errors, value } = validateMessage(req.body);
  if (!value) {
    res.status(400).json({ errors });
    return;
  }
  const { rows } = await pool.query(
    `INSERT INTO system_messages (sender_id, subject, body) VALUES ($1, $2, $3)
     RETURNING id, subject, body, created_at AS "sentAt"`,
    [req.auth!.user.id, value.subject, value.body],
  );
  // The text is free writing, so only the ids are logged (REQ-4.2.3)
  logSecurity('system message sent', { userId: req.auth!.user.id, messageId: rows[0].id }, 'info');
  res.status(201).json({ message: rows[0] });
});

// REQ-3.8.13 what has been sent, newest first, with how many members have opened each one
adminRouter.get('/messages', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT m.id, m.subject, m.body, m.created_at AS "sentAt",
            (SELECT count(*)::int FROM system_message_reads r WHERE r.message_id = m.id) AS "readCount",
            (SELECT count(*)::int FROM users u WHERE u.status = 'active' AND u.created_at <= m.created_at) AS "recipientCount"
     FROM system_messages m ORDER BY m.created_at DESC, m.id DESC LIMIT 50`,
  );
  res.json({ messages: rows });
});

// REQ-3.8.9 forum posts that members have flagged and nobody has acted on yet, the longest waiting first,
// 10 to a page, each with its author and every flag: who, when and why. ?status=hidden lists the posts that
// have been hidden (REQ-3.8.10), so that one can be restored.
adminRouter.get('/flagged-posts', async (req, res) => {
  const status = req.query.status ?? 'flagged';
  if (status !== 'flagged' && status !== 'hidden') {
    res.status(400).json({ error: 'Choose flagged or hidden posts.' });
    return;
  }
  const paging = parsePage(req.query.page);
  if ('error' in paging) {
    res.status(400).json({ error: paging.error });
    return;
  }
  const count = await pool.query('SELECT count(*)::int AS total FROM forum_posts WHERE status = $1', [status]);
  const { rows } = await pool.query(
    `SELECT p.id, p.title, p.content, c.name AS category, p.created_at AS "createdAt",
            a.id AS "authorId", a.first_name || ' ' || a.last_name AS "authorName", a.email AS "authorEmail",
            count(f.user_id)::int AS "flagCount",
            coalesce(
              json_agg(json_build_object('reason', f.reason, 'createdAt', f.created_at,
                                         'reporterName', r.first_name || ' ' || r.last_name, 'reporterEmail', r.email)
                       ORDER BY f.created_at, f.user_id) FILTER (WHERE f.user_id IS NOT NULL),
              '[]') AS flags
     FROM forum_posts p
     JOIN categories c ON c.id = p.category_id
     LEFT JOIN users a ON a.id = p.user_id
     LEFT JOIN forum_flags f ON f.post_id = p.id
     LEFT JOIN users r ON r.id = f.user_id
     WHERE p.status = $2
     GROUP BY p.id, c.id, a.id
     ORDER BY min(f.created_at), p.id
     LIMIT ${PAGE_SIZE} OFFSET $1`,
    [(paging.page - 1) * PAGE_SIZE, status],
  );
  res.json({ posts: rows, ...pageDetails(paging.page, count.rows[0].total) });
});

// REQ-3.8.10 hide a flagged post from public view. Its flags are kept as the record of why.
adminRouter.post('/posts/:id/hide', async (req, res) => {
  const id = String(req.params.id);
  if (!isRecordId(id)) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const { rows } = await pool.query("UPDATE forum_posts SET status = 'hidden' WHERE id = $1 AND status = 'flagged' RETURNING id", [id]);
  if (rows[0]) {
    logSecurity('forum post hidden', { userId: req.auth!.user.id, postId: rows[0].id });
    res.json({ post: { id: rows[0].id, status: 'hidden' } });
    return;
  }
  const exists = await pool.query('SELECT 1 FROM forum_posts WHERE id = $1', [id]);
  if (exists.rowCount) res.status(409).json({ error: 'Only a flagged post can be hidden. Reload the page to see its current state.' });
  else res.status(404).json({ error: 'Post not found.' });
});

// REQ-3.8.10 restore a post to "approved": either one that was hidden, or a flagged one that turns out to be
// fine. Its flags are cleared, so a later flag brings it back for a fresh look.
adminRouter.post('/posts/:id/restore', async (req, res) => {
  const id = String(req.params.id);
  if (!isRecordId(id)) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const { rows } = await pool.query(
    `WITH restored AS (
       UPDATE forum_posts SET status = 'approved' WHERE id = $1 AND status IN ('flagged', 'hidden') RETURNING id
     ), cleared AS (
       DELETE FROM forum_flags WHERE post_id IN (SELECT id FROM restored)
     )
     SELECT id FROM restored`,
    [id],
  );
  if (rows[0]) {
    logSecurity('forum post restored', { userId: req.auth!.user.id, postId: rows[0].id });
    res.json({ post: { id: rows[0].id, status: 'approved' } });
    return;
  }
  const exists = await pool.query('SELECT 1 FROM forum_posts WHERE id = $1', [id]);
  if (exists.rowCount) res.status(409).json({ error: 'This post is already published.' });
  else res.status(404).json({ error: 'Post not found.' });
});

// REQ-3.8.11 permanently delete a forum post, whatever its status. The database removes its comments and
// flags with it.
adminRouter.delete('/posts/:id', async (req, res) => {
  const id = String(req.params.id);
  const { rows } = isRecordId(id) ? await pool.query('DELETE FROM forum_posts WHERE id = $1 RETURNING id', [id]) : { rows: [] };
  if (!rows[0]) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  logSecurity('forum post deleted', { userId: req.auth!.user.id, postId: rows[0].id });
  res.status(204).end();
});

// The reason a submitter is shown (REQ-3.6.2). Required, kept as typed, escaped where it is shown.
export function validateReason(body: unknown): { errors: Record<string, string>; value?: string } {
  const raw = body && typeof body === 'object' ? (body as Record<string, unknown>).reason : undefined;
  const reason = typeof raw === 'string' ? raw.trim() : '';
  if (!reason) return { errors: { reason: 'Give the reason for the rejection.' } };
  if (reason.length > REASON_MAX) return { errors: { reason: `The reason can be at most ${REASON_MAX} characters.` } };
  if (reason.includes('\0')) return { errors: { reason: 'The reason contains characters that are not allowed.' } };
  return { errors: {}, value: reason };
}

// Only a pending submission can be decided; the table name is one of two constants, never user input
function decision(table: 'businesses' | 'events', label: string, action: 'approve' | 'reject') {
  adminRouter.post(`/${table}/:id/${action}`, async (req, res) => {
    const id = String(req.params.id);
    let reason: string | null = null;
    if (action === 'reject') {
      const checked = validateReason(req.body);
      if (!checked.value) {
        res.status(400).json({ errors: checked.errors });
        return;
      }
      reason = checked.value;
    }
    if (!isRecordId(id)) {
      res.status(404).json({ error: `${label} not found.` });
      return;
    }

    const status = action === 'approve' ? 'approved' : 'rejected';
    const { rows } = await pool.query(
      `UPDATE ${table} SET status = $2, rejection_reason = $3 WHERE id = $1 AND status = 'pending' RETURNING id`,
      [id, status, reason],
    );
    if (rows[0]) {
      // REQ-4.2.2 who decided what. The reason is free text about a member's submission, so it is not logged (4.2.3).
      const target = table === 'businesses' ? { businessId: rows[0].id } : { eventId: rows[0].id };
      logSecurity(`${label.toLowerCase()} ${status}`, { userId: req.auth!.user.id, ...target });
      res.json({ [label.toLowerCase()]: { id: rows[0].id, status } });
      return;
    }
    const exists = await pool.query(`SELECT 1 FROM ${table} WHERE id = $1`, [id]);
    if (exists.rowCount) res.status(409).json({ error: `This ${label.toLowerCase()} has already been reviewed.` });
    else res.status(404).json({ error: `${label} not found.` });
  });
}

// REQ-3.8.2 / 3.8.3 businesses, REQ-3.8.4 / 3.8.5 events
decision('businesses', 'Business', 'approve');
decision('businesses', 'Business', 'reject');
decision('events', 'Event', 'approve');
decision('events', 'Event', 'reject');
