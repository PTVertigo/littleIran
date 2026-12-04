import type { NextFunction, Request, Response } from 'express';
import { errorHandler } from '../src/app';

// REQ-4.2 unit tests of the one place errors become answers. error-handling.test.ts checks it through the API.
function handle(err: unknown, headersSent = false) {
  const res = { headersSent, status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  errorHandler(err, {} as Request, res as unknown as Response, next as NextFunction);
  return { res, next };
}

const failure = (properties: object) => Object.assign(new Error('internal detail'), properties);

let log: jest.SpyInstance;
beforeEach(() => {
  log = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('errorHandler', () => {
  it.each([
    [{ type: 'entity.parse.failed', status: 400 }, 400, 'Request body must be valid JSON.'],
    [{ type: 'entity.too.large', status: 413 }, 413, 'That request is too large.'],
    [{ code: '22021' }, 400, 'That text contains characters that are not allowed.'],
    [{ status: 415 }, 415, 'That request could not be understood.'],
    [{ statusCode: 404 }, 404, 'That request could not be understood.'],
  ])('treats %j as the sender\'s mistake and logs nothing', (properties, status, message) => {
    const { res } = handle(failure(properties));

    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith({ error: message });
    expect(log).not.toHaveBeenCalled();
  });

  it.each([[failure({})], [failure({ status: 503 })], [failure({ code: '23505' })], ['a thrown string']])(
    'answers anything else with a plain 500 and logs it: %s',
    (err) => {
      const { res } = handle(err);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: 'Something went wrong. Please try again.' });
      expect(log).toHaveBeenCalledTimes(1);
    },
  );

  it('logs the stack, not the other properties of the error', () => {
    handle(failure({ detail: 'Key (email)=(secret@test.com)' }));

    expect(JSON.stringify(log.mock.calls)).toContain('internal detail');
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret@test.com');
  });

  it('leaves a response that has already started to Express', () => {
    const err = failure({});

    const { res, next } = handle(err, true);

    expect(next).toHaveBeenCalledWith(err);
    expect(res.status).not.toHaveBeenCalled();
  });
});
