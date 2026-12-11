import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { mockFetch, renderApp } from '../test/render';

const signedOut = { status: 401, body: { error: 'Please log in to continue.' } };
const user = (role: 'user' | 'admin') => ({
  status: 200,
  body: { user: { id: '1', email: 'a@x.com', firstName: 'Ada', lastName: 'Admin', role, status: 'active', createdAt: '2026-10-01T12:00:00.000Z' } },
});
const who = { submitterId: '5', submitterName: 'Sara Ahmadi', submitterEmail: 'sara@example.com', submittedAt: '2026-11-01T15:00:00.000Z' };
const business = { ...who, id: '1', title: 'Saffron House', category: 'Restaurant', description: 'Tea and sweets', location: 'Toronto' };
const event = { ...who, id: '2', title: 'Nowruz Gala', category: 'Festival', description: 'Celebrate', location: 'Hamilton', startsAt: '2027-03-20T16:00:00.000Z', submitterName: null };
const pending = (businesses: object[] = [business], events: object[] = [event], flaggedPosts = 0) => ({ status: 200, body: { businesses, events, flaggedPosts } });
const ada = { id: '1', email: 'a@x.com', firstName: 'Ada', lastName: 'Admin', role: 'admin', status: 'active', createdAt: '2026-10-01T12:00:00.000Z' };
const sara = { id: '5', email: 'sara@example.com', firstName: 'Sara', lastName: 'Ahmadi', role: 'user', status: 'inactive', createdAt: '2026-10-05T12:00:00.000Z' };
const userPage = (users: object[] = [ada, sara], paging: { page?: number; total?: number; totalPages?: number } = {}) => ({
  status: 200,
  body: { users, page: paging.page ?? 1, pageSize: 20, total: paging.total ?? users.length, totalPages: paging.totalPages ?? 1 },
});

// REQ-3.8.1 to 3.8.5 administrator dashboard
describe('Admin page', () => {
  it('sends a visitor who is not logged in to log in', async () => {
    mockFetch(signedOut);
    const router = renderApp('/admin');

    await screen.findByRole('heading', { name: 'Log in' });
    expect(router.state.location.pathname).toBe('/login');
  });

  it('tells a member who is not an administrator, and asks the server for nothing', async () => {
    const fetchMock = mockFetch(user('user'));
    renderApp('/admin');

    expect(await screen.findByRole('heading', { name: 'Not allowed' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('shows an Admin link to administrators only', async () => {
    mockFetch(user('admin'), userPage(), pending());
    renderApp('/admin');

    expect(await screen.findByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin');
  });

  // REQ-3.8.9 reported posts are announced on the dashboard, with the way to the page that deals with them
  it('tells the administrator how many posts members have reported, and links to them', async () => {
    mockFetch(user('admin'), userPage(), pending([], [], 2));
    renderApp('/admin');

    expect(await screen.findByRole('heading', { name: 'Flagged forum posts (2)' })).toBeInTheDocument();
    expect(screen.getByText(/2 posts have been reported by members/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review flagged posts' })).toHaveAttribute('href', '/admin/flagged-posts');
  });

  it('says so when no post is waiting for review', async () => {
    mockFetch(user('admin'), userPage(), pending([], [], 0));
    renderApp('/admin');

    expect(await screen.findByRole('heading', { name: 'Flagged forum posts (0)' })).toBeInTheDocument();
    expect(screen.getByText('No posts are waiting for review.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review flagged posts' })).toBeInTheDocument();
  });

  it('uses the singular for one reported post', async () => {
    mockFetch(user('admin'), userPage(), pending([], [], 1));
    renderApp('/admin');

    expect(await screen.findByText(/1 post has been reported by members/)).toBeInTheDocument();
  });

  it('lists the pending businesses and events with who submitted them', async () => {
    const fetchMock = mockFetch(user('admin'), userPage(), pending());
    renderApp('/admin');

    expect(await screen.findByRole('heading', { name: 'Pending submissions (2)' })).toBeInTheDocument();
    expect(fetchMock.mock.calls[2][0]).toBe('/api/admin/submissions');
    const cards = screen.getAllByRole('article');
    expect(cards[0]).toHaveTextContent('Saffron House');
    expect(cards[0]).toHaveTextContent('Submitted by Sara Ahmadi (sara@example.com)');
    expect(cards[1]).toHaveTextContent('Nowruz Gala');
    expect(cards[1]).toHaveTextContent('Submitted by a former member');
  });

  it('says when nothing is waiting', async () => {
    mockFetch(user('admin'), userPage(), pending([], []));
    renderApp('/admin');

    expect(await screen.findByText('Nothing is waiting for review.')).toBeInTheDocument();
  });

  it('approves a submission, removes it and announces it', async () => {
    const fetchMock = mockFetch(user('admin'), userPage(), pending(), { status: 200, body: { business: { id: '1', status: 'approved' } } });
    renderApp('/admin');

    await userEvent.click(await screen.findByRole('button', { name: 'Approve Saffron House' }));

    expect(await screen.findByRole('heading', { name: 'Pending submissions (1)' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('“Saffron House” was approved.');
    expect(screen.queryByText('Tea and sweets')).not.toBeInTheDocument();
    const [path, init] = fetchMock.mock.calls[3];
    expect(path).toBe('/api/admin/businesses/1/approve');
    expect(init.method).toBe('POST');
  });

  it('rejects an event with the reason', async () => {
    const fetchMock = mockFetch(user('admin'), userPage(), pending(), { status: 200, body: { event: { id: '2', status: 'rejected' } } });
    renderApp('/admin');

    const card = (await screen.findByRole('heading', { name: 'Nowruz Gala' })).closest('article')!;
    await userEvent.click(within(card).getByRole('button', { name: /^Reject Nowruz Gala/ }));
    await userEvent.type(screen.getByLabelText('Reason for rejecting “Nowruz Gala”'), '  Date is in the past.  ');
    await userEvent.click(screen.getByRole('button', { name: 'Reject Nowruz Gala' }));

    expect(await screen.findByRole('status')).toHaveTextContent('“Nowruz Gala” was rejected.');
    const [path, init] = fetchMock.mock.calls[3];
    expect(path).toBe('/api/admin/events/2/reject');
    expect(JSON.parse(init.body)).toEqual({ reason: 'Date is in the past.' });
  });

  it('will not reject without a reason, and sends nothing', async () => {
    const fetchMock = mockFetch(user('admin'), userPage(), pending());
    renderApp('/admin');

    await userEvent.click(await screen.findByRole('button', { name: /^Reject Saffron House/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Reject Saffron House' }));

    expect(screen.getByLabelText('Reason for rejecting “Saffron House”')).toHaveAccessibleDescription(/Give the reason for the rejection\./);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('can cancel a rejection', async () => {
    mockFetch(user('admin'), userPage(), pending());
    renderApp('/admin');

    await userEvent.click(await screen.findByRole('button', { name: /^Reject Saffron House/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByLabelText('Reason for rejecting “Saffron House”')).not.toBeInTheDocument();
  });

  it('shows the message of the server when a decision fails and keeps the submission', async () => {
    mockFetch(user('admin'), userPage(), pending(), { status: 409, body: { error: 'This business has already been reviewed.' } });
    renderApp('/admin');

    await userEvent.click(await screen.findByRole('button', { name: 'Approve Saffron House' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This business has already been reviewed.');
    expect(screen.getByRole('heading', { name: 'Saffron House' })).toBeInTheDocument();
  });

  // REQ-4.2.1
  it('explains a failure to load', async () => {
    mockFetch(user('admin'), userPage(), { status: 500, body: { error: 'Something went wrong. Please try again.' } });
    renderApp('/admin');

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.');
  });

  // REQ-3.8.6
  it('lists every user with name, email, role and account status', async () => {
    const fetchMock = mockFetch(user('admin'), userPage(), pending([], []));
    renderApp('/admin');

    expect(await screen.findByRole('heading', { name: 'Users (2)' })).toBeInTheDocument();
    expect(fetchMock.mock.calls[1][0]).toBe('/api/admin/users?page=1');
    const table = screen.getByRole('table', { name: 'Registered users' });
    const rows = within(table).getAllByRole('row');
    expect(within(rows[1]).getByRole('rowheader')).toHaveTextContent('Ada Admin');
    expect(rows[1]).toHaveTextContent('a@x.com');
    expect(rows[1]).toHaveTextContent('Administrator');
    expect(rows[1]).toHaveTextContent('Active');
    expect(rows[2]).toHaveTextContent('Sara Ahmadi');
    expect(rows[2]).toHaveTextContent('Member');
    expect(rows[2]).toHaveTextContent('Deactivated');
  });

  it('moves to the next page of users', async () => {
    const fetchMock = mockFetch(user('admin'), userPage([ada], { total: 21, totalPages: 2 }), pending([], []), userPage([sara], { page: 2, total: 21, totalPages: 2 }));
    renderApp('/admin');

    await userEvent.click(await screen.findByRole('button', { name: 'Next' }));

    expect(await screen.findByText('sara@example.com')).toBeInTheDocument();
    expect(fetchMock.mock.calls[3][0]).toBe('/api/admin/users?page=2');
  });

  it('explains a failure to load the users', async () => {
    mockFetch(user('admin'), { status: 500, body: { error: 'Something went wrong. Please try again.' } }, pending([], []));
    renderApp('/admin');

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.');
    expect(screen.getByText('Nothing is waiting for review.')).toBeInTheDocument();
  });

  // REQ-3.8.7
  const reza = { ...sara, id: '6', firstName: 'Reza', email: 'reza@example.com', status: 'active' };

  it('offers to deactivate other active accounts only', async () => {
    mockFetch(user('admin'), userPage([ada, sara, reza]), pending([], []));
    renderApp('/admin');

    expect(await screen.findByRole('button', { name: /^Deactivate Reza/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Deactivate/ })).toHaveLength(1);
  });

  it('deactivates an account after confirming, and announces it', async () => {
    const fetchMock = mockFetch(user('admin'), userPage([reza]), pending([], []), { status: 200, body: { user: { id: '6', status: 'inactive' } } });
    renderApp('/admin');

    await userEvent.click(await screen.findByRole('button', { name: /^Deactivate Reza/ }));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await userEvent.click(screen.getByRole('button', { name: /^Confirm deactivating Reza/ }));

    expect(await screen.findByText('Reza Ahmadi’s account was deactivated.')).toHaveAttribute('role', 'status');
    const [path, init] = fetchMock.mock.calls[3];
    expect(path).toBe('/api/admin/users/6/deactivate');
    expect(init.method).toBe('POST');
    expect(screen.getByRole('table')).toHaveTextContent('Deactivated');
    expect(screen.queryByRole('button', { name: /^Deactivate/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Reactivate Reza/ })).toBeInTheDocument();
  });

  it('can cancel a deactivation', async () => {
    const fetchMock = mockFetch(user('admin'), userPage([reza]), pending([], []));
    renderApp('/admin');

    await userEvent.click(await screen.findByRole('button', { name: /^Deactivate Reza/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('button', { name: /^Deactivate Reza/ })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('shows why a deactivation failed', async () => {
    mockFetch(user('admin'), userPage([reza]), pending([], []), { status: 409, body: { error: 'This account is already deactivated.' } });
    renderApp('/admin');

    await userEvent.click(await screen.findByRole('button', { name: /^Deactivate Reza/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Confirm deactivating Reza/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This account is already deactivated.');
  });

  // REQ-3.8.8
  it('reactivates a deactivated account and announces it', async () => {
    const fetchMock = mockFetch(user('admin'), userPage([sara]), pending([], []), { status: 200, body: { user: { id: '5', status: 'active' } } });
    renderApp('/admin');

    await userEvent.click(await screen.findByRole('button', { name: /^Reactivate Sara/ }));

    expect(await screen.findByText('Sara Ahmadi’s account was reactivated.')).toHaveAttribute('role', 'status');
    const [path, init] = fetchMock.mock.calls[3];
    expect(path).toBe('/api/admin/users/5/reactivate');
    expect(init.method).toBe('POST');
    expect(within(screen.getByRole('table')).getByRole('cell', { name: 'Active' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Deactivate Sara/ })).toBeInTheDocument();
  });

  it('shows why a reactivation failed', async () => {
    mockFetch(user('admin'), userPage([sara]), pending([], []), { status: 409, body: { error: 'This account is already active.' } });
    renderApp('/admin');

    await userEvent.click(await screen.findByRole('button', { name: /^Reactivate Sara/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This account is already active.');
  });
});
