import { useEffect, useState } from 'react';
import { Link } from 'react-router';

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

type Result = { posts: FlaggedPost[]; page: number; total: number; totalPages: number };

// REQ-3.8.9 the forum posts members have reported, the longest waiting first, with who reported each and why
export function AdminFlaggedPage() {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    apiRequest<Result>(`/api/admin/flagged-posts?page=${page}`)
      .then((body) => current && setResult(body))
      .catch((err) => current && setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.'));
    return () => {
      current = false;
    };
  }, [page]);

  return (
    <section>
      <p>
        <Link to="/admin">Back to Administration</Link>
      </p>
      <h1>Flagged forum posts</h1>
      {error ? (
        <ErrorBanner message={error} />
      ) : !result || result.page !== page ? (
        <Spinner label="Loading flagged posts" />
      ) : result.total === 0 ? (
        <p>No posts are waiting for review.</p>
      ) : (
        <>
          <p role="status">
            {result.total} {result.total === 1 ? 'post is' : 'posts are'} waiting for review.
          </p>
          <ul className="comment-list">
            {result.posts.map((post) => (
              <li key={post.id}>
                <FlaggedCard post={post} />
              </li>
            ))}
          </ul>
          <Pagination page={result.page} totalPages={result.totalPages} label="Flagged posts pages" onChange={setPage} />
        </>
      )}
    </section>
  );
}

// Post, names and reasons are member text; React shows them as text, never as markup (REQ-4.1.3)
function FlaggedCard({ post }: { post: FlaggedPost }) {
  return (
    <article className="card">
      <h2>
        <Link to={`/forum/posts/${post.id}`}>{post.title}</Link>
      </h2>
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
    </article>
  );
}
