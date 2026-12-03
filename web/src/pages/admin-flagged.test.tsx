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
    expect(fetchMock.mock.calls[1][0]).toBe('/api/admin/flagged-posts?page=1');
    const card = screen.getByRole('article');
    expect(card).toHaveTextContent('Sam Spam (sam@example.com)');
    expect(card).toHaveTextContent('Flagged 2 times');
    expect(card).toHaveTextContent('Reza Karimi (reza@example.com)');
    expect(card).toHaveTextContent('This is spam.');
    expect(card).toHaveTextContent('no reason given');
    expect(screen.getByRole('status')).toHaveTextContent('1 post is waiting for review.');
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
    expect(fetchMock.mock.calls[2][0]).toBe('/api/admin/flagged-posts?page=2');
  });

  // REQ-4.2.1
  it('explains a failure to load', async () => {
    mockFetch(user('admin'), { status: 500, body: { error: 'Something went wrong. Please try again.' } });
    renderApp('/admin/flagged-posts');

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.');
  });
});
