export const MESSAGE_LIMITS = { subject: 100, body: 2000 } as const;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

// REQ-4.1.7 the rules for a system message (REQ-3.8.13). A null character is refused: PostgreSQL cannot store one.
export function validateMessage(body: unknown): { errors: Record<string, string>; value?: { subject: string; body: string } } {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const subject = text(input.subject);
  const content = text(input.body);
  const errors: Record<string, string> = {};

  if (!subject) errors.subject = 'Enter a subject.';
  else if (subject.length > MESSAGE_LIMITS.subject) errors.subject = `The subject can be at most ${MESSAGE_LIMITS.subject} characters.`;
  else if (subject.includes('\0')) errors.subject = 'The subject contains characters that are not allowed.';

  if (!content) errors.body = 'Enter the message.';
  else if (content.length > MESSAGE_LIMITS.body) errors.body = `The message can be at most ${MESSAGE_LIMITS.body} characters.`;
  else if (content.includes('\0')) errors.body = 'The message contains characters that are not allowed.';

  return Object.keys(errors).length > 0 ? { errors } : { errors, value: { subject, body: content } };
}
