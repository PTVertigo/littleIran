import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';

import { DeletePost } from '../components/delete-post';
import { ErrorBanner } from '../components/error-banner';
import { Pagination } from '../components/pagination';
import { Spinner } from '../components/spinner';
import { ApiError, apiRequest } from '../lib/api';
import { formatDateTime } from '../lib/format';

type Flag = { reason: string | null; createdAt: string; reporterName: string; reporterEmail: string };

type FlaggedPost = {
  id: string;
  title: string;
  content: string;
  category: string;
  createdAt: string;
  authorName: string | null;
  authorEmail: string | null;
  flagCount: number;
  flags: Flag[];
};

type View = 'flagged' | 'hidden';
type Action = 'hide' | 'restore' | 'delete';
type Result = { view: View; posts: FlaggedPost[]; page: number; total: number; totalPages: number };

const VIEWS: { view: View; label: string }[] = [
  { view: 'flagged', label: 'Waiting for review' },
  { view: 'hidden', label: 'Hidden' },
];

const OUTCOMES: Record<Action, string> = { hide: 'hidden', restore: 'restored', delete: 'deleted' };

const failure = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');

// REQ-3.8.9 the forum posts members have reported, the longest waiting first, with who reported each and why.
// REQ-3.8.10 each can be hidden or kept, and a hidden post can be restored. REQ-3.8.11 or deleted for good.
export function AdminFlaggedPage() {
  const [view, setView] = useState<View>('flagged');
  const [page, setPage] = useState(1);
  const [changes, setChanges] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const statusRef = useRef<HTMLParagraphElement>(null);
  const countRef = useRef<HTMLParagraphElement>(null);
  const movedPage = useRef(false);

  useEffect(() => {
    let current = true;
    apiRequest<Omit<Result, 'view'>>(`/api/admin/flagged-posts?status=${view}&page=${page}`)
      .then((body) => {
        if (!current) return;
        // Acting on the only post of the last page leaves that page empty, so step back
        if (body.page > body.totalPages) setPage(body.totalPages);
        else setResult({ ...body, view });
        setError('');
      })
      .catch((err) => current && setError(failure(err)));
    return () => {
      current = false;
    };
  }, [view, page, changes]);

  // The page buttons are below the list, so after using them focus goes back up to the top of the new page
  useEffect(() => {
    if (result && movedPage.current) {
      movedPage.current = false;
      countRef.current?.focus();
    }
  }, [result]);

  function changePage(next: number) {
    movedPage.current = true;
    setPage(next);
  }

  function show(next: View) {
    setView(next);
    setPage(1);
    setMessage('');
  }

  function done(post: FlaggedPost, action: Action) {
    setMessage(`“${post.title}” was ${OUTCOMES[action]}.`);
    setChanges((count) => count + 1);
    // The card and its buttons are about to go
    statusRef.current?.focus();
  }

  return (
    <section>
      <p>
        <Link to="/admin">Back to Administration</Link>
      </p>
      <h1>Flagged forum posts</h1>
      <div role="group" aria-label="Which posts" className="filter">
        <ul className="filter__list">
          {VIEWS.map((option) => (
            <li key={option.view}>
              <button type="button" className="chip" aria-pressed={view === option.view} onClick={() => show(option.view)}>
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      </div>
      {/* A status message, so a screen reader announces each decision */}
      <p role="status" ref={statusRef} tabIndex={-1} className={message ? 'success-banner' : undefined}>
        {message}
      </p>
      {error ? (
        <ErrorBanner message={error} />
      ) : !result || result.view !== view ? (
        <Spinner label="Loading posts" />
      ) : result.total === 0 ? (
        <p>{view === 'flagged' ? 'No posts are waiting for review.' : 'No posts are hidden.'}</p>
      ) : (
        <>
          <p ref={countRef} tabIndex={-1}>
            {result.total} {result.total === 1 ? 'post is' : 'posts are'} {view === 'flagged' ? 'waiting for review' : 'hidden'}.
          </p>
          <ul className="comment-list">
            {result.posts.map((post) => (
              <li key={post.id}>
                <FlaggedCard post={post} view={view} onDone={done} />
              </li>
            ))}
          </ul>
          <Pagination page={result.page} totalPages={result.totalPages} label="Flagged posts pages" onChange={changePage} />
        </>
      )}
    </section>
  );
}

// Post, names and reasons are member text; React shows them as text, never as markup (REQ-4.1.3)
function FlaggedCard({ post, view, onDone }: { post: FlaggedPost; view: View; onDone: (post: FlaggedPost, action: Action) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function act(action: Exclude<Action, 'delete'>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/admin/posts/${encodeURIComponent(post.id)}/${action}`, { method: 'POST', body: {} });
      onDone(post, action);
    } catch (err) {
      setError(failure(err));
      setBusy(false);
    }
  }

  return (
    <article className="card">
      {/* A hidden post has no public page to link to */}
      <h2>{view === 'hidden' ? post.title : <Link to={`/forum/posts/${post.id}`}>{post.title}</Link>}</h2>
      <p className="card__meta">
        {post.category} · {post.authorName ?? 'Former member'}
        {post.authorEmail && ` (${post.authorEmail})`} · <time dateTime={post.createdAt}>{formatDateTime(post.createdAt)}</time>
      </p>
      <p className="post-body">{post.content}</p>
      <h3>
        Flagged {post.flagCount} {post.flagCount === 1 ? 'time' : 'times'}
      </h3>
      <ul>
        {post.flags.map((flag) => (
          <li key={flag.reporterEmail}>
            {flag.reporterName} ({flag.reporterEmail}) on <time dateTime={flag.createdAt}>{formatDateTime(flag.createdAt)}</time>:{' '}
            {flag.reason ?? <em>no reason given</em>}
          </li>
        ))}
      </ul>
      {error && <ErrorBanner message={error} />}
      <p>
        {view === 'flagged' ? (
          <>
            <button type="button" className="button" disabled={busy} onClick={() => act('hide')}>
              Hide<span className="visually-hidden"> {post.title}</span>
            </button>{' '}
            <button type="button" className="link-button" disabled={busy} onClick={() => act('restore')}>
              Keep<span className="visually-hidden"> {post.title}</span> published
            </button>
          </>
        ) : (
          <button type="button" className="button" disabled={busy} onClick={() => act('restore')}>
            Restore<span className="visually-hidden"> {post.title}</span>
          </button>
        )}
      </p>
      <DeletePost post={post} onDeleted={() => onDone(post, 'delete')} />
    </article>
  );
}
