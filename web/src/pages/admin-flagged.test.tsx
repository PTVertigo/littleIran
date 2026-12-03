import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { mockFetch, renderApp } from '../test/render';

const user = (role: 'user' | 'admin') => ({
  status: 200,
  body: { user: { id: '1', email: 'a@x.com', firstName: 'Ada', lastName: 'Admin', role, status: 'active', createdAt: '2026-10-01T12:00:00.000Z' } },
});
const flag = { reason: 'This is spam.', createdAt: '2026-11-10T15:00:00.000Z', reporterName: 'Reza Karimi', reporterEmail: 'reza@example.com' };
const post = {
  id: '7',
  title: 'Cheap watches',
  content: '<script>alert(1)</script>',
  category: 'General Discussion',
  createdAt: '2026-11-09T15:00:00.000Z',
  authorName: 'Sam Spam',
  authorEmail: 'sam@example.com',
  flagCount: 2,
  flags: [flag, { ...flag, reason: null, reporterName: 'Sara Ahmadi', reporterEmail: 'sara@example.com' }],
};
const flagged = (posts: object[] = [post], paging: { page?: number; total?: number; totalPages?: number } = {}) => ({
  status: 200,
  body: { posts, page: paging.page ?? 1, pageSize: 10, total: paging.total ?? posts.length, totalPages: paging.totalPages ?? 1 },
});

// REQ-3.8.9 flagged forum posts
describe('Flagged posts page', () => {
  it('tells a member who is not an administrator, and asks the server for nothing', async () => {
    const fetchMock = mockFetch(user('user'));
    renderApp('/admin/flagged-posts');

    expect(await screen.findByRole('heading', { name: 'Not allowed' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows each post with its author, who flagged it and why', async () => {
    const fetchMock = mockFetch(user('admin'), flagged());
    renderApp('/admin/flagged-posts');

    expect(await screen.findByRole('link', { name: 'Cheap watches' })).toHaveAttribute('href', '/forum/posts/7');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/admin/flagged-posts?status=flagged&page=1');
    const card = screen.getByRole('article');
    expect(card).toHaveTextContent('Sam Spam (sam@example.com)');
    expect(card).toHaveTextContent('Flagged 2 times');
    expect(card).toHaveTextContent('Reza Karimi (reza@example.com)');
    expect(card).toHaveTextContent('This is spam.');
    expect(card).toHaveTextContent('no reason given');
    expect(screen.getByText('1 post is waiting for review.')).toBeInTheDocument();
  });

  // REQ-4.1.3
  it('shows markup in a post as plain text', async () => {
    mockFetch(user('admin'), flagged());
    renderApp('/admin/flagged-posts');

    expect(await screen.findByText('<script>alert(1)</script>')).toBeInTheDocument();
    expect(document.querySelector('article script')).toBeNull();
  });

  it('says when nothing is flagged', async () => {
    mockFetch(user('admin'), flagged([]));
    renderApp('/admin/flagged-posts');

    expect(await screen.findByText('No posts are waiting for review.')).toBeInTheDocument();
  });

  it('moves to the next page', async () => {
    const fetchMock = mockFetch(user('admin'), flagged([post], { total: 11, totalPages: 2 }), flagged([{ ...post, id: '8', title: 'Second page post' }], { page: 2, total: 11, totalPages: 2 }));
    renderApp('/admin/flagged-posts');

    await userEvent.click(await screen.findByRole('button', { name: 'Next' }));

    expect(await screen.findByRole('link', { name: 'Second page post' })).toBeInTheDocument();
    expect(fetchMock.mock.calls[2][0]).toBe('/api/admin/flagged-posts?status=flagged&page=2');
  });

  // REQ-4.2.1
  it('explains a failure to load', async () => {
    mockFetch(user('admin'), { status: 500, body: { error: 'Something went wrong. Please try again.' } });
    renderApp('/admin/flagged-posts');

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.');
  });

  // REQ-3.8.10
  it.each([
    [/^Hide Cheap watches/, 'hide', 'hidden'],
    [/^Keep Cheap watches/, 'restore', 'restored'],
  ])('acts on a flagged post with %s, then reloads the list and announces it', async (button, action, outcome) => {
    const fetchMock = mockFetch(user('admin'), flagged(), { status: 200, body: {} }, flagged([]));
    renderApp('/admin/flagged-posts');

    await userEvent.click(await screen.findByRole('button', { name: button }));

    expect(await screen.findByText('No posts are waiting for review.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(`“Cheap watches” was ${outcome}.`);
    const [path, init] = fetchMock.mock.calls[2];
    expect(path).toBe(`/api/admin/posts/7/${action}`);
    expect(init.method).toBe('POST');
  });

  it('lists hidden posts, without a link, and restores one', async () => {
    const fetchMock = mockFetch(user('admin'), flagged([]), flagged(), { status: 200, body: {} }, flagged([]));
    renderApp('/admin/flagged-posts');

    await userEvent.click(await screen.findByRole('button', { name: 'Hidden' }));
    expect(await screen.findByRole('heading', { name: 'Cheap watches' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cheap watches' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls[2][0]).toBe('/api/admin/flagged-posts?status=hidden&page=1');

    await userEvent.click(screen.getByRole('button', { name: /^Restore Cheap watches/ }));

    expect(await screen.findByText('No posts are hidden.')).toBeInTheDocument();
    expect(fetchMock.mock.calls[3][0]).toBe('/api/admin/posts/7/restore');
  });

  it('steps back a page after acting on the last post of it', async () => {
    const last = flagged([{ ...post, id: '8', title: 'Last one' }], { page: 2, total: 11, totalPages: 2 });
    const fetchMock = mockFetch(user('admin'), flagged([post], { total: 11, totalPages: 2 }), last, { status: 200, body: {} },
      flagged([], { page: 2, total: 10, totalPages: 1 }), flagged([post], { total: 10 }));
    renderApp('/admin/flagged-posts');

    await userEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await userEvent.click(await screen.findByRole('button', { name: /^Hide Last one/ }));

    expect(await screen.findByText('10 posts are waiting for review.')).toBeInTheDocument();
    expect(fetchMock.mock.calls[5][0]).toBe('/api/admin/flagged-posts?status=flagged&page=1');
  });

  it('shows why an action failed and keeps the post', async () => {
    mockFetch(user('admin'), flagged(), { status: 409, body: { error: 'Only a flagged post can be hidden.' } });
    renderApp('/admin/flagged-posts');

    await userEvent.click(await screen.findByRole('button', { name: /^Hide Cheap watches/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Only a flagged post can be hidden.');
    expect(screen.getByRole('article')).toBeInTheDocument();
  });

  // REQ-3.8.11
  it('deletes a post only after confirming, then announces it', async () => {
    const fetchMock = mockFetch(user('admin'), flagged(), { status: 204 }, flagged([]));
    renderApp('/admin/flagged-posts');

    await userEvent.click(await screen.findByRole('button', { name: /^Delete Cheap watches/ }));
    expect(screen.getByText(/This cannot be undone\./)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole('button', { name: /^Delete permanently Cheap watches/ }));

    expect(await screen.findByText('No posts are waiting for review.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('“Cheap watches” was deleted.');
    expect(fetchMock.mock.calls[2][0]).toBe('/api/admin/posts/7');
    expect(fetchMock.mock.calls[2][1].method).toBe('DELETE');
  });

  it('can cancel a deletion', async () => {
    const fetchMock = mockFetch(user('admin'), flagged());
    renderApp('/admin/flagged-posts');

    await userEvent.click(await screen.findByRole('button', { name: /^Delete Cheap watches/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('button', { name: /^Delete Cheap watches/ })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows why a deletion failed', async () => {
    mockFetch(user('admin'), flagged(), { status: 404, body: { error: 'Post not found.' } });
    renderApp('/admin/flagged-posts');

    await userEvent.click(await screen.findByRole('button', { name: /^Delete Cheap watches/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Delete permanently/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Post not found.');
  });
});
