import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { mockFetch, renderApp } from '../test/render';

const user = (role: 'user' | 'admin') => ({
  status: 200,
  body: { user: { id: '1', email: 'a@x.com', firstName: 'Ada', lastName: 'Admin', role, status: 'active', createdAt: '2026-10-01T12:00:00.000Z' } },
});
const ok = { status: 200, body: {} };
const when = '2026-11-01T15:00:00.000Z';

const business = { id: '1', title: 'Saffron House', category: 'Restaurant', description: 'Tea', location: 'Toronto', submittedAt: when, submitterId: null, submitterName: null, submitterEmail: null };
const pending = { status: 200, body: { businesses: [business], events: [] } };
const reza = { id: '6', email: 'reza@example.com', firstName: 'Reza', lastName: 'Karimi', role: 'user', status: 'active', createdAt: when };
const users = (page = 1, totalPages = 1) => ({ status: 200, body: { users: [reza], page, pageSize: 20, total: 1 + 20 * (totalPages - 1), totalPages } });

const flaggedPost = { id: '7', title: 'Cheap watches', content: 'Buy now', category: 'General Discussion', createdAt: when, authorName: 'Sam', authorEmail: 'sam@example.com', flagCount: 0, flags: [] };
const flagged = (posts: object[] = [flaggedPost], page = 1, totalPages = 1) => ({ status: 200, body: { posts, page, pageSize: 10, total: posts.length + 10 * (totalPages - 1), totalPages } });

const post = { status: 200, body: { post: { id: '8', title: 'Tea shops', content: 'Where?', views: 2, createdAt: when, editedAt: null, categoryId: '14', category: 'General Discussion', authorId: '2', authorName: 'Ava Rahimi' } } };
const comments = { status: 200, body: { comments: [{ id: '1', parentId: null, content: 'Here', createdAt: when, authorId: '2', authorName: 'Ava Rahimi' }] } };

const button = (name: string | RegExp) => screen.findByRole('button', { name });
const click = async (name: string | RegExp) => userEvent.click(await button(name));

// ACC-003 (REQ-4.3.2, WCAG 2.4.3) using or closing something never leaves a keyboard user without a place
describe('Keyboard focus on the administrator pages', () => {
  it('moves into the rejection form, and back to the button when it is cancelled', async () => {
    mockFetch(user('admin'), users(), pending);
    renderApp('/admin');

    await click(/^Reject Saffron House/);
    expect(screen.getByRole('textbox')).toHaveFocus();
    await click('Cancel');

    expect(await button(/^Reject Saffron House/)).toHaveFocus();
  });

  it('moves to the announcement when a decided submission disappears', async () => {
    mockFetch(user('admin'), users(), pending, ok);
    renderApp('/admin');

    await click(/^Approve Saffron House/);

    expect(await screen.findByText('“Saffron House” was approved.')).toHaveFocus();
  });

  it('returns to Deactivate after cancelling, and goes to Reactivate after deactivating', async () => {
    mockFetch(user('admin'), users(), pending, ok);
    renderApp('/admin');

    await click(/^Deactivate Reza/);
    await click('Cancel');
    expect(await button(/^Deactivate Reza/)).toHaveFocus();

    await click(/^Deactivate Reza/);
    await click(/^Confirm deactivating Reza/);

    expect(await button(/^Reactivate Reza/)).toHaveFocus();
  });

  it('goes to the heading of the user list after changing its page', async () => {
    mockFetch(user('admin'), users(1, 2), pending, users(2, 2));
    renderApp('/admin');

    await click('Next');

    expect(await screen.findByRole('heading', { name: 'Users (21)' })).toHaveFocus();
  });

  it('moves to the announcement after acting on a flagged post', async () => {
    mockFetch(user('admin'), flagged(), ok, flagged([]));
    renderApp('/admin/flagged-posts');

    await click(/^Hide Cheap watches/);

    expect(await screen.findByText('“Cheap watches” was hidden.')).toHaveFocus();
  });

  it('goes to the top of the list after changing the page of flagged posts', async () => {
    mockFetch(user('admin'), flagged([flaggedPost], 1, 2), flagged([flaggedPost], 2, 2));
    renderApp('/admin/flagged-posts');

    await click('Next');

    expect(await screen.findByText('11 posts are waiting for review.')).toHaveFocus();
  });

  it('returns to Delete when deleting is cancelled, and moves to the result when it is done', async () => {
    mockFetch(user('admin'), post, comments, { status: 204, body: {} });
    renderApp('/forum/posts/8');

    await click(/^Delete Tea shops/);
    await click('Cancel');
    expect(await button(/^Delete Tea shops/)).toHaveFocus();

    await click(/^Delete Tea shops/);
    await click(/^Delete permanently/);

    expect(await screen.findByText('“Tea shops” was deleted.')).toHaveFocus();
  });
});

describe('Keyboard focus on a forum post', () => {
  it('moves into a reply form, and back to Reply when it is cancelled', async () => {
    mockFetch(user('user'), post, comments);
    renderApp('/forum/posts/8');

    await click('Reply to Ava Rahimi');
    expect(screen.getByLabelText('Reply to Ava Rahimi')).toHaveFocus();
    await click('Cancel');

    expect(await button('Reply to Ava Rahimi')).toHaveFocus();
  });

  it('moves into the report form, back when it is cancelled, and to the thanks when it is sent', async () => {
    mockFetch(user('user'), post, comments, { status: 201, body: { flagged: true } });
    renderApp('/forum/posts/8');

    await click('Report this post');
    expect(screen.getByLabelText('Why are you reporting it? (optional)')).toHaveFocus();
    await click('Cancel');
    expect(await button('Report this post')).toHaveFocus();

    await click('Report this post');
    await click('Send report');

    expect(await screen.findByText(/administrators will review/)).toHaveFocus();
  });
});
