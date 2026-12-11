import { useState } from 'react';

import { ApiError, apiRequest } from '../lib/api';
import { ErrorBanner } from './error-banner';

// REQ-3.8.11 permanently delete a forum post. It cannot be undone, so it always asks first.
export function DeletePost({ post, onDeleted }: { post: { id: string; title: string }; onDeleted: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/admin/posts/${encodeURIComponent(post.id)}`, { method: 'DELETE' });
      onDeleted();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  return (
    <div>
      {error && <ErrorBanner message={error} />}
      {confirming ? (
        <>
          <p>Delete this post for good? Its comments and flags are deleted too. This cannot be undone.</p>
          <p>
            <button type="button" className="button" autoFocus disabled={busy} onClick={remove}>
              Delete permanently<span className="visually-hidden"> {post.title}</span>
            </button>{' '}
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setConfirming(false);
                setCancelled(true);
              }}>
              Cancel
            </button>
          </p>
        </>
      ) : (
        <p>
          <button type="button" className="link-button" autoFocus={cancelled} onClick={() => setConfirming(true)}>
            Delete<span className="visually-hidden"> {post.title}</span>…
          </button>
        </p>
      )}
    </div>
  );
}
