import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { mockFetch, renderApp } from '../test/render';

const person = { id: '1', email: 'a@x.ca', firstName: 'Ada', lastName: 'Admin', status: 'active', createdAt: '2026-10-01T12:00:00.000Z' };
const admin = { status: 200, body: { user: { ...person, role: 'admin' }, unreadMessages: 0 } };
const member = { status: 200, body: { user: { ...person, role: 'user' }, unreadMessages: 0 } };
const signedOut = { status: 401, body: { error: 'Please log in to continue.' } };

const old = { id: '1', subject: 'Welcome', body: 'Glad you are here.', sentAt: '2026-12-01T15:00:00.000Z', readCount: 3, recipientCount: 10 };
const sentList = (messages: object[] = [old]) => ({ status: 200, body: { messages } });
const created = { status: 201, body: { message: { id: '2', subject: 'Maintenance', body: 'Down on Sunday.', sentAt: '2026-12-11T15:00:00.000Z' } } };

async function open(...after: { status: number; body?: object }[]) {
  const fetchMock = mockFetch(admin, sentList(), ...after);
  renderApp('/admin/messages');
  await screen.findByRole('heading', { level: 1, name: 'Messages to members' });
  await screen.findByRole('heading', { level: 3, name: 'Welcome' });
  return fetchMock;
}

const send = () => userEvent.click(screen.getByRole('button', { name: 'Send to all members' }));

// REQ-3.8.13
describe('Send a message page', () => {
  it('lists what was sent, with how many members opened it', async () => {
    await open();

    expect(screen.getByText(/Opened by 3 of 10 members/)).toBeVisible();
    expect(screen.getByText('Glad you are here.')).toBeVisible();
  });

  it('sends the message to all members, empties the form and adds it to the list', async () => {
    const fetchMock = await open(created);

    await userEvent.type(screen.getByLabelText('Subject'), '  Maintenance ');
    await userEvent.type(screen.getByLabelText('Message'), 'Down on Sunday.');
    await send();

    expect(await screen.findByRole('status')).toHaveTextContent('Your message has been sent to all members.');
    const [path, init] = fetchMock.mock.calls[2];
    expect(path).toBe('/api/admin/messages');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ subject: 'Maintenance', body: 'Down on Sunday.' });
    expect(screen.getByLabelText('Subject')).toHaveValue('');
    expect(screen.getByLabelText('Message')).toHaveValue('');
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['Maintenance', 'Welcome']);
  });

  it('asks for a subject and a message without calling the server', async () => {
    const fetchMock = await open();

    await send();

    expect(screen.getByLabelText('Subject')).toHaveAccessibleDescription(/Enter a subject\./);
    expect(screen.getByLabelText('Message')).toHaveAccessibleDescription(/Enter the message\./);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('refuses a subject or message that is too long', async () => {
    const fetchMock = await open();

    await userEvent.type(screen.getByLabelText('Subject'), 'x'.repeat(101));
    await userEvent.click(screen.getByLabelText('Message'));
    await userEvent.paste('y'.repeat(2001));
    await send();

    expect(screen.getByLabelText('Subject')).toHaveAccessibleDescription(/at most 100 characters/);
    expect(screen.getByLabelText('Message')).toHaveAccessibleDescription(/at most 2000 characters/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows what the server refused, next to the field', async () => {
    await open({ status: 400, body: { errors: { body: 'The message contains characters that are not allowed.' } } });

    await userEvent.type(screen.getByLabelText('Subject'), 'Hi');
    await userEvent.type(screen.getByLabelText('Message'), 'Hello');
    await send();

    expect(await screen.findByText('The message contains characters that are not allowed.')).toBeVisible();
  });

  it('shows an error and keeps the text when the server cannot be reached', async () => {
    const fetchMock = await open();
    fetchMock.mockRejectedValueOnce(new TypeError('network'));

    await userEvent.type(screen.getByLabelText('Subject'), 'Hi');
    await userEvent.type(screen.getByLabelText('Message'), 'Hello');
    await send();

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server');
    expect(screen.getByLabelText('Subject')).toHaveValue('Hi');
  });

  it('says so when nothing has been sent yet', async () => {
    mockFetch(admin, sentList([]));
    renderApp('/admin/messages');

    expect(await screen.findByText('No messages have been sent yet.')).toBeVisible();
  });

  it('shows an error when the sent messages cannot be loaded', async () => {
    mockFetch(admin, { status: 500, body: { error: 'Something went wrong on our side.' } });
    renderApp('/admin/messages');

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('is only for administrators', async () => {
    mockFetch(member);
    renderApp('/admin/messages');

    expect(await screen.findByRole('heading', { name: 'Not allowed' })).toBeVisible();
    expect(screen.queryByLabelText('Subject')).not.toBeInTheDocument();
  });

  it('needs a logged-in user', async () => {
    mockFetch(signedOut);
    const router = renderApp('/admin/messages');

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('is reached from the administration page', async () => {
    mockFetch(admin, { status: 200, body: { users: [], page: 1, pageSize: 20, total: 0, totalPages: 1 } }, { status: 200, body: { businesses: [], events: [], flaggedPosts: 0 } }, sentList());
    const router = renderApp('/admin');

    await userEvent.click(await screen.findByRole('link', { name: 'Send a message' }));

    expect(router.state.location.pathname).toBe('/admin/messages');
  });
});
