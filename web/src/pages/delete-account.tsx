import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router';

import { ErrorBanner } from '../components/error-banner';
import { TextField } from '../components/text-field';
import { ApiError, apiRequest } from '../lib/api';
import { useSession } from '../lib/session';

// Screen: delete account. REQ-3.2.4 the account is removed on request, after the password is entered again
export function DeleteAccountPage() {
  const { state, signOut } = useSession();
  const location = useLocation();
  const [deleted, setDeleted] = useState(false);
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError('');
    if (!password) {
      setFieldError('Enter your password to confirm.');
      return;
    }
    setFieldError('');

    setLoading(true);
    try {
      await apiRequest('/api/users/me', { method: 'DELETE', body: { password } });
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors.password) setFieldError(err.fieldErrors.password);
      else setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setLoading(false);
      return;
    }
    // Show the confirmation first: once the session is cleared this page is no longer for a logged-in user.
    // The server has already ended the session, so signing out here only clears this tab's state.
    setDeleted(true);
    await signOut().catch(() => undefined);
  }

  // Like the other account pages, but the confirmation below has to outlive the session it came from
  if (deleted) {
    return (
      <section>
        <h1>Your account has been deleted</h1>
        <p>Your personal information has been removed and you are logged out. Thank you for being part of LittleIran.</p>
        <p>
          <Link to="/" className="button">
            Back to the home page
          </Link>
        </p>
      </section>
    );
  }
  if (state.status !== 'signedIn') return <Navigate to="/login" replace state={{ from: location.pathname }} />;

  return (
    <section className="form-page">
      <h1>Delete account</h1>
      <p className="notice notice--attention">
        This cannot be undone. Your name, email address and password are removed, and you will be logged out
        everywhere. Your forum posts, comments and submitted listings and events stay on the site, shown under
        the name “Deleted user”.
      </p>

      <form onSubmit={submit} noValidate className="form">
        {error && <ErrorBanner message={error} />}
        <TextField
          label="Your password"
          type="password"
          autoComplete="current-password"
          hint="Enter your password to confirm."
          value={password}
          error={fieldError}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit" className="button button--danger" disabled={loading}>
          {loading ? 'Deleting…' : 'Delete my account'}
        </button>
      </form>

      <p className="form-footer">
        <Link to="/profile">Keep my account</Link>
      </p>
    </section>
  );
}
