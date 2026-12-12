import bcrypt from 'bcrypt';
import { Router } from 'express';
import { clearSessionCookie, setSessionCookie } from '../cookies';
import { pool } from '../db';
import { recordFailedLogin } from '../lockout';
import { unreadMessageCountOrZero } from '../messages';
import { requireAuth } from '../middleware/auth';
import { logSecurity } from '../security-log';
import { createSession, deleteSession } from '../sessions';
import { BCRYPT_ROUNDS, PUBLIC_USER_COLUMNS } from '../users';
import { isStrongPassword, PASSWORD_RULES_MESSAGE } from '../validation';

// Compared against when the email is unknown so response time does not reveal which emails exist
const LOCKED_MESSAGE = 'Too many failed attempts. Try again in 30 minutes.';

const DEACTIVATED_MESSAGE = 'This account has been deactivated. Contact an administrator.';

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

export const authRouter = Router();

// REQ-3.1.4 login, REQ-3.1.5 session
authRouter.post('/login', async (req, res) => {
  const body = req.body ?? {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  const { rows } = await pool.query(
    `SELECT ${PUBLIC_USER_COLUMNS}, password_hash, locked_until FROM users WHERE lower(email) = $1`,
    [email],
  );
  const { password_hash: passwordHash, locked_until: lockedUntil, ...user } = rows[0] ?? {};

  if (lockedUntil && lockedUntil > new Date()) {
    logSecurity('login refused for locked account', { userId: user.id });
    res.status(423).json({ error: LOCKED_MESSAGE });
    return;
  }

  const passwordMatches = await bcrypt.compare(password, passwordHash ?? DUMMY_HASH);
  if (!user.id || !passwordMatches) {
    // The email is not logged, so an unknown account has no id to record
    logSecurity(user.id ? 'login failed' : 'login failed for an unknown account', { userId: user.id });
    if (user.id && (await recordFailedLogin(user.id))) {
      res.status(423).json({ error: LOCKED_MESSAGE });
      return;
    }
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  // REQ-3.8.7 said only to someone who knows the password, so it does not reveal which accounts exist
  if (user.status !== 'active') {
    logSecurity('login refused for deactivated account', { userId: user.id });
    res.status(403).json({ error: DEACTIVATED_MESSAGE });
    return;
  }

  const session = await createSession(user.id);
  await pool.query(
    `UPDATE users
     SET last_login_at = now(), failed_login_count = 0, first_failed_login_at = NULL, locked_until = NULL
     WHERE id = $1`,
    [user.id],
  );
  setSessionCookie(res, session.token, session.expiresAt);
  logSecurity('login succeeded', { userId: user.id }, 'info');
  res.json({ expiresAt: session.expiresAt, user, unreadMessages: await unreadMessageCountOrZero(user.id) });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  // REQ-3.8.13 beside the user, so the header can show how many messages are waiting
  res.json({ user: req.auth!.user, unreadMessages: await unreadMessageCountOrZero(req.auth!.user.id) });
});

// REQ-3.1.8 logout
authRouter.post('/logout', requireAuth, async (req, res) => {
  await deleteSession(req.auth!.sessionId);
  clearSessionCookie(res);
  logSecurity('logout', { userId: req.auth!.user.id }, 'info');
  res.status(204).end();
});

// REQ-3.1.7 password change
authRouter.post('/change-password', requireAuth, async (req, res) => {
  const body = req.body ?? {};
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if (!isStrongPassword(newPassword)) {
    res.status(400).json({ errors: { newPassword: PASSWORD_RULES_MESSAGE } });
    return;
  }

  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [
    req.auth!.user.id,
  ]);
  if (!(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
    logSecurity('password change refused for a wrong current password', { userId: req.auth!.user.id });
    res.status(400).json({ errors: { currentPassword: 'Your current password is incorrect.' } });
    return;
  }
  if (newPassword === currentPassword) {
    res.status(400).json({ errors: { newPassword: 'Choose a password you are not using now.' } });
    return;
  }

  await pool.query('UPDATE users SET password_hash = $2 WHERE id = $1', [
    req.auth!.user.id,
    await bcrypt.hash(newPassword, BCRYPT_ROUNDS),
  ]);
  // Other devices must log in again with the new password; this one stays logged in
  await pool.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [
    req.auth!.user.id,
    req.auth!.sessionId,
  ]);
  logSecurity('password changed', { userId: req.auth!.user.id }, 'info');
  res.json({ message: 'Password updated.' });
});
