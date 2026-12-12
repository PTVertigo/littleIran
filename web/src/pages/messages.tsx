import { useEffect, useState } from 'react';

import { ErrorBanner } from '../components/error-banner';
import { Spinner } from '../components/spinner';
import { ApiError, apiRequest } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { useSession } from '../lib/session';

type Message = { id: string; subject: string; body: string; sentAt: string; read: boolean };

// Screen: messages. REQ-3.8.13 what the administrators have announced, newest first. Opening the page counts as
// reading, so the number beside "Messages" in the header goes away; the messages that were new stay marked "New"
// until the member leaves.
export function MessagesPage() {
  const { setUnreadMessages } = useSession();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    apiRequest<{ messages: Message[] }>('/api/messages')
      .then(async (body) => {
        if (!current) return;
        setMessages(body.messages);
        if (body.messages.some((m) => !m.read)) {
          await apiRequest('/api/messages/read', { method: 'POST', body: {} });
          if (current) setUnreadMessages(0);
        }
      })
      .catch((err) => {
        if (current) setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      });
    return () => {
      current = false;
    };
  }, [setUnreadMessages]);

  return (
    <section>
      <h1>Messages</h1>
      <p className="muted">Announcements from the LittleIran administrators.</p>
      {error && <ErrorBanner message={error} />}
      {!error && !messages && <Spinner label="Loading your messages" />}
      {messages && messages.length === 0 && <p>You have no messages.</p>}
      {messages && messages.length > 0 && (
        <ul className="message-list">
          {messages.map((message) => (
            <li key={message.id} className="card">
              <h2>
                {message.subject}
                {!message.read && <span className="label-new"> New</span>}
              </h2>
              <p className="card__meta">
                <time dateTime={message.sentAt}>{formatDateTime(message.sentAt)}</time>
              </p>
              {/* Written by an administrator, shown as plain text, with its line breaks kept */}
              <p className="message-body">{message.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
