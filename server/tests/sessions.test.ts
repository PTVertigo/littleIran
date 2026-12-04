import { pool } from '../src/db';
import { createSession, deleteSession, touchSession } from '../src/sessions';
import { hashToken } from '../src/tokens';

const WEEK = 7 * 24 * 60 * 60 * 1000;

// Unit tests: the database is replaced, so these check what is asked of it. session.test.ts runs against the real one.
const answer = (rows: object[] = []) => jest.spyOn(pool, 'query').mockResolvedValue({ rows } as never);
const asked = (query: ReturnType<typeof answer>) => query.mock.calls[0] as unknown as [string, unknown[]];

afterEach(() => {
  jest.restoreAllMocks();
});

// REQ-3.1.5 / REQ-4.1.4
describe('createSession', () => {
  it('stores only the hash of the token it hands out, for seven days', async () => {
    const query = answer();
    const before = Date.now();

    const { token, expiresAt } = await createSession('42');

    const [sql, values] = asked(query);
    expect(sql).toContain('INSERT INTO sessions');
    expect(values).toEqual(['42', hashToken(token), expiresAt]);
    expect(values).not.toContain(token);
    expect(expiresAt.getTime() - before).toBeGreaterThanOrEqual(WEEK);
    expect(expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(WEEK);
  });
});

describe('touchSession', () => {
  it('looks the session up by the hash of the token', async () => {
    const query = answer();

    await touchSession('the-token');

    const [sql, values] = asked(query);
    expect(values).toEqual([hashToken('the-token'), WEEK / 1000]);
    expect(sql).toContain('expires_at > now()');
    // REQ-3.8.7
    expect(sql).toContain("u.status = 'active'");
  });

  it('is nothing when no live session matches', async () => {
    answer([]);

    expect(await touchSession('unknown')).toBeNull();
  });

  it('keeps the session details apart from the user', async () => {
    const expiry = new Date('2026-12-10T00:00:00Z');
    answer([{ sessionId: '7', sessionExpiresAt: expiry, id: '42', email: 'a@b.ca' }]);

    expect(await touchSession('the-token')).toEqual({ sessionId: '7', expiresAt: expiry, user: { id: '42', email: 'a@b.ca' } });
  });
});

// REQ-3.1.8
describe('deleteSession', () => {
  it('removes that one session', async () => {
    const query = answer();

    await deleteSession('7');

    expect(asked(query)).toEqual(['DELETE FROM sessions WHERE id = $1', ['7']]);
  });
});
