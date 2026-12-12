import { Router } from 'express';
import { pool } from '../db';
import { requireAuth } from '../middleware/auth';
import { unreadMessageCount } from '../messages';

export const messagesRouter = Router();
messagesRouter.use(requireAuth);

const SHOWN = 50;

// REQ-3.8.13 the system messages a member can read, newest first, each saying whether they have opened it.
// Only the latest 50 are listed; "unread" counts all of them.
messagesRouter.get('/', async (req, res) => {
  const userId = req.auth!.user.id;
  const { rows } = await pool.query(
    `SELECT m.id, m.subject, m.body, m.created_at AS "sentAt",
            EXISTS (SELECT 1 FROM system_message_reads r WHERE r.message_id = m.id AND r.user_id = u.id) AS read
     FROM system_messages m JOIN users u ON u.id = $1
     WHERE m.created_at >= u.created_at
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT ${SHOWN}`,
    [userId],
  );
  res.json({ messages: rows, unread: await unreadMessageCount(userId) });
});

// REQ-3.8.13 the member has opened their messages. Marks everything they can see as read, once.
messagesRouter.post('/read', async (req, res) => {
  const userId = req.auth!.user.id;
  await pool.query(
    `INSERT INTO system_message_reads (message_id, user_id)
     SELECT m.id, u.id FROM system_messages m JOIN users u ON u.id = $1 WHERE m.created_at >= u.created_at
     ON CONFLICT DO NOTHING`,
    [userId],
  );
  res.json({ unread: 0 });
});
