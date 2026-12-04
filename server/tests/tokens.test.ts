import { generateToken, hashToken } from '../src/tokens';

// REQ-3.1.5 / REQ-4.1.4 session tokens
describe('Session tokens', () => {
  it('are 256 random bits written as 64 hex characters', () => {
    expect(generateToken()).toMatch(/^[0-9a-f]{64}$/);
  });

  it('are different every time', () => {
    const tokens = new Set(Array.from({ length: 1000 }, generateToken));

    expect(tokens.size).toBe(1000);
  });

  it('are stored as their SHA-256 hash', () => {
    expect(hashToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('give the same hash each time, and a hash that is not the token', () => {
    const token = generateToken();

    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).not.toBe(token);
    expect(hashToken(generateToken())).not.toBe(hashToken(token));
  });
});
