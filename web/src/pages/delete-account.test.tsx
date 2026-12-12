import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { mockFetch, renderApp } from '../test/render';

const user = {
  id: '1',
  email: 'sara@example.com',
  firstName: 'Sara',
  lastName: 'Ahmadi',
  role: 'user',
  status: 'active',
  createdAt: '2026-10-01T12:00:00.000Z',
};
const session = { status: 200, body: { user } };

async function confirm(password: string) {
  await screen.findByRole('heading', { name: 'Delete account' });
  if (password) await userEvent.type(screen.getByLabelText('Your password'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }));
}

// REQ-3.2.4
describe('Delete account page', () => {
  it('is reached from the profile page', async () => {
    mockFetch(session, { status: 200, body: { user } });
    const router = renderApp('/profile');

    await userEvent.click(await screen.findByRole('link', { name: 'Delete my account' }));

    expect(await screen.findByRole('heading', { name: 'Delete account' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/delete-account');
  });

  it('explains what is removed and what stays', async () => {
    mockFetch(session);
    renderApp('/delete-account');

    await screen.findByRole('heading', { name: 'Delete account' });
    expect(screen.getByText(/cannot be undone/)).toHaveTextContent('Deleted user');
  });

  it('deletes the account with the password, then logs out and says so', async () => {
    const fetchMock = mockFetch(session, { status: 204 }, { status: 401, body: { error: 'Please log in to continue.' } });
    const router = renderApp('/delete-account');

    await confirm('Test123@');

    expect(await screen.findByRole('heading', { name: 'Your account has been deleted' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/delete-account');
    const [path, init] = fetchMock.mock.calls[1];
    expect(path).toBe('/api/users/me');
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(init.body)).toEqual({ password: 'Test123@' });
    expect(screen.getByRole('link', { name: 'Log in' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Log out' })).not.toBeInTheDocument();
  });

  it('asks for the password without calling the server', async () => {
    const fetchMock = mockFetch(session);
    renderApp('/delete-account');

    await confirm('');

    expect(screen.getByLabelText('Your password')).toHaveAccessibleDescription(/Enter your password to confirm\./);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows a wrong password next to the field and keeps the account', async () => {
    mockFetch(session, { status: 400, body: { errors: { password: 'Your password is incorrect.' } } });
    renderApp('/delete-account');

    await confirm('Wrong123@');

    expect(await screen.findByText('Your password is incorrect.')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Delete account' })).toBeVisible();
  });

  it('shows the reason when the only administrator tries to delete the account', async () => {
    mockFetch(
      { status: 200, body: { user: { ...user, role: 'admin' } } },
      { status: 409, body: { error: 'You are the only administrator. Make someone else an administrator first.' } },
    );
    renderApp('/delete-account');

    await confirm('Test123@');

    expect(await screen.findByRole('alert')).toHaveTextContent('only administrator');
  });

  it('shows a message when the server cannot be reached', async () => {
    const fetchMock = mockFetch(session);
    renderApp('/delete-account');
    await screen.findByRole('heading', { name: 'Delete account' });
    fetchMock.mockRejectedValueOnce(new TypeError('network'));

    await userEvent.type(screen.getByLabelText('Your password'), 'Test123@');
    await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server');
  });

  it('can be left without deleting', async () => {
    mockFetch(session, { status: 200, body: { user } });
    const router = renderApp('/delete-account');

    await userEvent.click(await screen.findByRole('link', { name: 'Keep my account' }));

    expect(router.state.location.pathname).toBe('/profile');
  });

  it('needs a logged-in user', async () => {
    mockFetch({ status: 401, body: { error: 'Please log in to continue.' } });
    const router = renderApp('/delete-account');

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/login');
  });
});
