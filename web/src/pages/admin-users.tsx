import { useEffect, useState } from 'react';

import { ErrorBanner } from '../components/error-banner';
import { Pagination } from '../components/pagination';
import { Spinner } from '../components/spinner';
import { ApiError, apiRequest } from '../lib/api';
import { formatDateTime } from '../lib/format';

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
export function AdminUsers() {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<UserPage | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    apiRequest<UserPage>(`/api/admin/users?page=${page}`)
      .then((body) => current && setResult(body))
      .catch((err) => current && setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.'));
    return () => {
      current = false;
    };
  }, [page]);

  return (
    <section aria-labelledby="users-heading">
      <h2 id="users-heading">Users{result ? ` (${result.total})` : ''}</h2>
      {error ? (
        <ErrorBanner message={error} />
      ) : !result || result.page !== page ? (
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={result.page} totalPages={result.totalPages} label="Users pages" onChange={setPage} />
        </>
      )}
    </section>
  );
}
