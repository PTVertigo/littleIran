import { useEffect, useRef, useState } from 'react';

import { ErrorBanner } from '../components/error-banner';
import { Pagination } from '../components/pagination';
import { Spinner } from '../components/spinner';
import { ApiError, apiRequest } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { useSession } from '../lib/session';

type AdminUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'user' | 'admin';
  status: 'active' | 'inactive';
  createdAt: string;
};

type UserPage = { users: AdminUser[]; page: number; total: number; totalPages: number };

// REQ-3.8.6 every registered user with email, name, role and account status, 20 to a page.
// REQ-3.8.7 any other active account can be deactivated, after a confirmation. REQ-3.8.8 and reactivated.
export function AdminUsers({ onMessage }: { onMessage: (message: string) => void }) {
  const { state } = useSession();
  const ownId = state.status === 'signedIn' ? state.user.id : '';
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<UserPage | null>(null);
  const [error, setError] = useState('');
  const [changedId, setChangedId] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const movedPage = useRef(false);

  useEffect(() => {
    let current = true;
    apiRequest<UserPage>(`/api/admin/users?page=${page}`)
      .then((body) => current && setResult(body))
      .catch((err) => current && setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.'));
    return () => {
      current = false;
    };
  }, [page]);

  // The page buttons are below the table, so after using them focus goes back up to the heading of the new page
  useEffect(() => {
    if (result && movedPage.current) {
      movedPage.current = false;
      headingRef.current?.focus();
    }
  }, [result]);

  function changePage(next: number) {
    movedPage.current = true;
    setChangedId('');
    setPage(next);
  }

  function changed(target: AdminUser, status: AdminUser['status']) {
    setChangedId(target.id);
    setResult((current) => current && { ...current, users: current.users.map((u) => (u.id === target.id ? { ...u, status } : u)) });
    onMessage(`${target.firstName} ${target.lastName}’s account was ${status === 'active' ? 'reactivated' : 'deactivated'}.`);
  }

  return (
    <section aria-labelledby="users-heading">
      <h2 id="users-heading" ref={headingRef} tabIndex={-1}>
        Users{result ? ` (${result.total})` : ''}
      </h2>
      {error ? (
        <ErrorBanner message={error} />
      ) : !result ? (
        <Spinner label="Loading users" />
      ) : (
        <>
          {/* Scrolls sideways on narrow screens; focusable so the keyboard can scroll it too */}
          <div className="table-scroll" role="region" aria-label="User table" tabIndex={0}>
            <table className="data-table">
              <caption className="visually-hidden">Registered users</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">Status</th>
                  <th scope="col">Joined</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {result.users.map((user) => (
                  <tr key={user.id}>
                    <th scope="row">
                      {user.firstName} {user.lastName}
                    </th>
                    <td>{user.email}</td>
                    <td>{user.role === 'admin' ? 'Administrator' : 'Member'}</td>
                    <td>{user.status === 'active' ? 'Active' : 'Deactivated'}</td>
                    <td>
                      <time dateTime={user.createdAt}>{formatDateTime(user.createdAt)}</time>
                    </td>
                    <td>
                      {user.id !== ownId && <StatusButton key={user.status} user={user} takeFocus={user.id === changedId} onDone={changed} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={result.page} totalPages={result.totalPages} label="Users pages" onChange={changePage} />
        </>
      )}
    </section>
  );
}

// Deactivating shuts a member out, so it asks first; reactivating can simply be undone, so it does not
function StatusButton({ user, takeFocus, onDone }: { user: AdminUser; takeFocus: boolean; onDone: (user: AdminUser, status: AdminUser['status']) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const name = `${user.firstName} ${user.lastName} (${user.email})`;

  async function change(action: 'deactivate' | 'reactivate') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/admin/users/${encodeURIComponent(user.id)}/${action}`, { method: 'POST', body: {} });
      onDone(user, action === 'reactivate' ? 'active' : 'inactive');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  return (
    <>
      {error && <ErrorBanner message={error} />}
      {user.status === 'inactive' ? (
        <button type="button" className="link-button" autoFocus={takeFocus} disabled={busy} onClick={() => change('reactivate')}>
          Reactivate<span className="visually-hidden"> {name}</span>
        </button>
      ) : confirming ? (
        <>
          <button type="button" className="button" autoFocus disabled={busy} onClick={() => change('deactivate')}>
            Confirm<span className="visually-hidden"> deactivating {name}</span>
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
        </>
      ) : (
        <button type="button" className="link-button" autoFocus={takeFocus || cancelled} onClick={() => setConfirming(true)}>
          Deactivate<span className="visually-hidden"> {name}</span>…
        </button>
      )}
    </>
  );
}
