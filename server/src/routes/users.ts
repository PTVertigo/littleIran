import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { pool } from '../db';
import { requireAuth } from '../middleware/auth';
import { clearSessionCookie } from '../cookies';
import { logSecurity } from '../security-log';
import { countSubmissions } from '../submissions';
import { BCRYPT_ROUNDS, PUBLIC_USER_COLUMNS } from '../users';
import { isRecordId, isStrongPassword, isValidEmail, PASSWORD_RULES_MESSAGE, validateNames } from '../validation';

const UNIQUE_VIOLATION = '23505';

export const usersRouter = Router();

// REQ-3.2.1 view own profile: email, first and last name, registration date, role
usersRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.auth!.user });
});

// REQ-3.2.3 public profile: what another member may see. Never the email, role, status or dates.
// Defined after /me so that address is not read as an id. Ids are checked before they reach the
// query, since a value that is not a number would otherwise be a database error.
usersRouter.get('/:id', requireAuth, async (req, res) => {
  const id = String(req.params.id);
  const { rows } = isRecordId(id)
    ? await pool.query(
        `SELECT id, first_name AS "firstName", last_name AS "lastName"
         FROM users WHERE id = $1 AND status = 'active'`,
        [id],
      )
    : { rows: [] };
  if (!rows[0]) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ user: { ...rows[0], submissionCount: await countSubmissions(id) } });
});

// REQ-3.2.2 update own profile. Only the two names can change, whatever else the body carries.
usersRouter.put('/me', requireAuth, async (req, res) => {
  const body = req.body ?? {};
  const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
  const lastName = typeof body.lastName === 'string' ? body.lastName.trim() : '';

  const errors = validateNames(firstName, lastName);
  if (Object.keys(errors).length > 0) {
    res.status(400).json({ errors });
    return;
  }

  const { rows } = await pool.query(
    `UPDATE users SET first_name = $2, last_name = $3 WHERE id = $1 RETURNING ${PUBLIC_USER_COLUMNS}`,
    [req.auth!.user.id, firstName, lastName],
  );
  res.json({ user: rows[0] });
});

// REQ-3.2.4 delete own account. The password is asked for again, so a stolen session alone cannot do it.
// The row is kept but emptied of personal data: forum posts, comments, listings and events that point at
// it stay, shown under an anonymous name. The email is freed so it can register again, and the password
// is replaced by one nobody knows. Sessions go in the same statement, so there is no half-done state.
usersRouter.delete('/me', requireAuth, async (req, res) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const { id, role } = req.auth!.user;

  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [id]);
  if (!(await bcrypt.compare(password, rows[0].password_hash))) {
    logSecurity('account deletion refused for a wrong password', { userId: id });
    res.status(400).json({ errors: { password: 'Your password is incorrect.' } });
    return;
  }

  // The site must always keep an administrator who can log in
  if (role === 'admin') {
    const { rows: admins } = await pool.query(
      `SELECT count(*)::int AS count FROM users WHERE role = 'admin' AND status = 'active'`,
    );
    if (admins[0].count <= 1) {
      res.status(409).json({ error: 'You are the only administrator. Make someone else an administrator first.' });
      return;
    }
  }

  const unusableHash = await bcrypt.hash(randomBytes(32).toString('hex'), BCRYPT_ROUNDS);
  await pool.query(
    `WITH ended AS (DELETE FROM sessions WHERE user_id = $1)
     UPDATE users
     SET email = 'deleted-' || id || '@deleted.invalid', first_name = 'Deleted', last_name = 'user',
         password_hash = $2, status = 'inactive', reset_token_hash = NULL, reset_token_expires_at = NULL,
         failed_login_count = 0, first_failed_login_at = NULL, locked_until = NULL, last_login_at = NULL
     WHERE id = $1`,
    [id, unusableHash],
  );
  clearSessionCookie(res);
  logSecurity('account deleted', { userId: id }, 'info');
  res.status(204).end();
});

// REQ-3.1.1 registration
usersRouter.post('/', async (req, res) => {
  const body = req.body ?? {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
  const lastName = typeof body.lastName === 'string' ? body.lastName.trim() : '';

  const errors: Record<string, string> = validateNames(firstName, lastName);
  if (!isValidEmail(email)) errors.email = 'Enter a valid email address.';
  if (!isStrongPassword(password)) {
    errors.password = PASSWORD_RULES_MESSAGE;
  }
  if (Object.keys(errors).length > 0) {
    res.status(400).json({ errors });
    return;
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  try {
    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, first_name, last_name)
       VALUES ($1, $2, $3, $4)
       RETURNING ${PUBLIC_USER_COLUMNS}`,
      [email, passwordHash, firstName, lastName],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    // REQ-3.1.2 email must not already be registered
    if ((err as { code?: string }).code === UNIQUE_VIOLATION) {
      res.status(409).json({ errors: { email: 'That email is already registered.' } });
      return;
    }
    throw err;
  }
});
