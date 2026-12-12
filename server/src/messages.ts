import { pool } from './db';

// REQ-3.8.13 how many system messages a member has not opened yet. A member only gets messages sent after
// they joined, so a new account does not start with a pile of old announcements.
export async function unreadMessageCount(userId: string): Promise<number> {
  const { rows } = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count
     FROM system_messages m JOIN users u ON u.id = $1
     WHERE m.created_at >= u.created_at
       AND NOT EXISTS (SELECT 1 FROM system_message_reads r WHERE r.message_id = m.id AND r.user_id = u.id)`,
    [userId],
  );
  return rows[0].count;
}

// The count is a convenience beside the user, never a reason to refuse them. If it cannot be read (a failed query,
// a migration that has not run yet), logging in and "who am I" still work, with nothing shown as unread.
export async function unreadMessageCountOrZero(userId: string): Promise<number> {
  try {
    return await unreadMessageCount(userId);
  } catch (err) {
    console.error('Could not count unread messages', err instanceof Error ? err.message : err);
    return 0;
  }
}
