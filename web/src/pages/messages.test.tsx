import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { mockFetch, renderApp } from '../test/render';

const person = { id: '1', email: 'a@x.ca', firstName: 'Sara', lastName: 'Ahmadi', role: 'user', status: 'active', createdAt: '2026-10-01T12:00:00.000Z' };
const session = (unreadMessages: number, role = 'user') => ({ status: 200, body: { user: { ...person, role }, unreadMessages } });
const signedOut = { status: 401, body: { error: 'Please log in to continue.' } };

const messages = [
  { id: '2', subject: 'Scheduled maintenance', body: 'Down on Sunday.\nBack by 3 AM.', sentAt: '2026-12-10T15:00:00.000Z', read: false },
  { id: '1', subject: 'Welcome', body: 'Glad you are here.', sentAt: '2026-12-01T15:00:00.000Z', read: true },
];
const inbox = (list = messages) => ({ status: 200, body: { messages: list, unread: list.filter((m) => !m.read).length } });

// REQ-3.8.13
describe('Messages page', () => {
  it('lists the messages, newest first, with the new ones marked in words', async () => {
    mockFetch(session(1), inbox(), { status: 200, body: { unread: 0 } });
    renderApp('/messages');

    await screen.findByRole('heading', { level: 1, name: 'Messages' });
    const headings = await screen.findAllByRole('heading', { level: 2 });
    expect(headings.map((h) => h.textContent?.trim())).toEqual(['Scheduled maintenance New', 'Welcome']);
    const first = headings[0].closest('li')!;
    expect(within(first).getByText('Down on Sunday.', { exact: false })).toHaveClass('message-body');
    expect(within(headings[1].closest('li')!).queryByText('New')).not.toBeInTheDocument();
  });

  it('shows the count beside Messages in the header, and clears it once the page is open', async () => {
    const fetchMock = mockFetch(session(3), inbox(), { status: 200, body: { unread: 0 } });
    renderApp('/messages');

    await screen.findByRole('heading', { level: 2, name: /Scheduled maintenance/ });

    await screen.findByRole('link', { name: 'Messages' });
    expect(fetchMock.mock.calls[2][0]).toBe('/api/messages/read');
    expect(fetchMock.mock.calls[2][1].method).toBe('POST');
    expect(screen.queryByText('unread')).not.toBeInTheDocument();
  });

  it('tells the member how many messages wait, in the name of the link', async () => {
    mockFetch(session(2), { status: 200, body: { messages: [], unread: 0 } });
    renderApp('/dashboard');

    expect(await screen.findByRole('link', { name: 'Messages 2 unread' })).toHaveAttribute('href', '/messages');
  });

  it('shows no number when nothing is unread', async () => {
    mockFetch(session(0));
    renderApp('/dashboard');

    expect(await screen.findByRole('link', { name: 'Messages' })).toBeVisible();
  });

  it('does not mark anything read when there is nothing new', async () => {
    const fetchMock = mockFetch(session(0), inbox([messages[1]]));
    renderApp('/messages');

    await screen.findByRole('heading', { level: 2, name: 'Welcome' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('says so when there are no messages', async () => {
    mockFetch(session(0), inbox([]));
    renderApp('/messages');

    expect(await screen.findByText('You have no messages.')).toBeVisible();
  });

  it('shows markup in a message as plain text', async () => {
    mockFetch(session(0), inbox([{ ...messages[1], subject: '<b>Hi</b>', body: '<img src=x onerror=alert(1)>' }]));
    renderApp('/messages');

    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeVisible();
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('shows an error when the messages cannot be loaded', async () => {
    mockFetch(session(0), { status: 500, body: { error: 'Something went wrong on our side.' } });
    renderApp('/messages');

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('needs a logged-in user', async () => {
    mockFetch(signedOut);
    const router = renderApp('/messages');

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('is reached from the header', async () => {
    mockFetch(session(0), inbox([]));
    const router = renderApp('/dashboard');

    await userEvent.click(await screen.findByRole('link', { name: 'Messages' }));

    expect(router.state.location.pathname).toBe('/messages');
  });
});
