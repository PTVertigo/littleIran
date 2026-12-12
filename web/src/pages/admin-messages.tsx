import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';

import { ErrorBanner } from '../components/error-banner';
import { Spinner } from '../components/spinner';
import { TextAreaField } from '../components/text-area-field';
import { TextField } from '../components/text-field';
import { ApiError, apiRequest } from '../lib/api';
import { formatDateTime } from '../lib/format';

const SUBJECT_MAX = 100;
const BODY_MAX = 2000;

type Sent = { id: string; subject: string; body: string; sentAt: string; readCount: number; recipientCount: number };
type Field = 'subject' | 'body';

const failure = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');

// Administrator page: send a message to every member (REQ-3.8.13) and see what has been sent
export function AdminMessagesPage() {
  const [values, setValues] = useState<Record<Field, string>>({ subject: '', body: '' });
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  const [error, setError] = useState('');
  const [sentNotice, setSentNotice] = useState(false);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<Sent[] | null>(null);
  const [historyError, setHistoryError] = useState('');

  useEffect(() => {
    apiRequest<{ messages: Sent[] }>('/api/admin/messages')
      .then((body) => setHistory(body.messages))
      .catch((err) => setHistoryError(failure(err)));
  }, []);

  function bind(field: Field) {
    return {
      value: values[field],
      error: fieldErrors[field],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        setValues({ ...values, [field]: e.target.value });
        setSentNotice(false);
      },
    };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;

    // REQ-4.1.7 the same limits as the server, so a mistake is caught before it is sent
    const errors: Partial<Record<Field, string>> = {};
    const subject = values.subject.trim();
    const body = values.body.trim();
    if (!subject) errors.subject = 'Enter a subject.';
    else if (subject.length > SUBJECT_MAX) errors.subject = `The subject can be at most ${SUBJECT_MAX} characters.`;
    if (!body) errors.body = 'Enter the message.';
    else if (body.length > BODY_MAX) errors.body = `The message can be at most ${BODY_MAX} characters.`;
    setFieldErrors(errors);
    setError('');
    setSentNotice(false);
    if (Object.keys(errors).length > 0) return;

    setLoading(true);
    try {
      const { message } = await apiRequest<{ message: Omit<Sent, 'readCount' | 'recipientCount'> }>('/api/admin/messages', {
        method: 'POST',
        body: { subject, body },
      });
      setValues({ subject: '', body: '' });
      setSentNotice(true);
      setHistory((current) => [{ ...message, readCount: 0, recipientCount: 0 }, ...(current ?? [])]);
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0) setFieldErrors(err.fieldErrors);
      else setError(failure(err));
    }
    setLoading(false);
  }

  return (
    <section className="form-page">
      <h1>Messages to members</h1>
      <p className="muted">
        A message goes to every member who has an account when you send it, and shows in their Messages page. It cannot
        be taken back.
      </p>

      <form onSubmit={submit} noValidate className="form">
        {error && <ErrorBanner message={error} />}
        {sentNotice && (
          <p role="status" className="success-banner">
            Your message has been sent to all members.
          </p>
        )}
        <TextField label="Subject" hint={`Up to ${SUBJECT_MAX} characters.`} {...bind('subject')} />
        <TextAreaField label="Message" hint={`Up to ${BODY_MAX} characters.`} rows={8} {...bind('body')} />
        <button type="submit" className="button" disabled={loading}>
          {loading ? 'Sending…' : 'Send to all members'}
        </button>
      </form>

      <h2>Sent messages</h2>
      {historyError && <ErrorBanner message={historyError} />}
      {!historyError && !history && <Spinner label="Loading sent messages" />}
      {history && history.length === 0 && <p>No messages have been sent yet.</p>}
      {history && history.length > 0 && (
        <ul className="message-list">
          {history.map((message) => (
            <li key={message.id} className="card">
              <h3>{message.subject}</h3>
              <p className="card__meta">
                <time dateTime={message.sentAt}>{formatDateTime(message.sentAt)}</time>
                {message.recipientCount > 0 && ` · Opened by ${message.readCount} of ${message.recipientCount} members`}
              </p>
              <p className="message-body">{message.body}</p>
            </li>
          ))}
        </ul>
      )}

      <p className="form-footer">
        <Link to="/admin">Back to administration</Link>
      </p>
    </section>
  );
}
