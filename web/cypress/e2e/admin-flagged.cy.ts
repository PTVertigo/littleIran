// REQ-3.8.9 to 3.8.11 Needs the API and web app running (npm run dev) and the accounts from `cd server && npm run seed`.
// The test writes its own post in Cultural Exchange and flags it, so the sample posts are never flagged.

function logIn(email: string, password: string) {
  cy.visit('/login');
  cy.get('input[type="email"]').type(email);
  cy.get('input[type="password"]').type(`${password}{enter}`);
  cy.location('pathname').should('eq', '/dashboard');
}

function csrfHeaders() {
  return cy.getCookie('csrf_token').then((cookie) => ({ 'X-CSRF-Token': cookie?.value ?? '' }));
}

describe('Flagged forum posts', () => {
  it('refuses a member who is not an administrator', () => {
    logIn('test@test.com', 'Test123@');

    cy.visit('/admin/flagged-posts');
    cy.contains('h1', 'Not allowed');
    cy.request({ url: '/api/admin/flagged-posts', failOnStatusCode: false }).its('status').should('eq', 403);
  });

  it('shows the administrator a flagged post with its reason, reachable from the dashboard', () => {
    const title = `Flag review ${Date.now()}`;
    logIn('test@test.com', 'Test123@');
    cy.request('/api/categories?type=forum').its('body.categories').then((categories) => {
      const category = categories.find((c: { name: string }) => c.name === 'Cultural Exchange');
      csrfHeaders().then((headers) => {
        cy.request({ method: 'POST', url: '/api/forum/posts', headers, body: { title, categoryId: category.id, content: 'Buy <b>now</b>.' } })
          .its('body.post.id')
          .then((id) => cy.request({ method: 'POST', url: `/api/forum/posts/${id}/flag`, headers, body: { reason: 'Looks like spam.' } }));
      });
    });

    cy.clearCookies();
    logIn('admin@test.com', 'Admin123@');
    cy.get('nav a[href="/admin"]').click();
    cy.contains('a', 'Review flagged posts').click();
    cy.contains('h1', 'Flagged forum posts');

    // The newest flag is on the last page
    cy.request('/api/admin/flagged-posts').its('body.totalPages').then((totalPages) => {
      cy.get('article').should('exist');
      if (Number(totalPages) > 1) cy.get(`button[aria-label="Page ${totalPages}"]`).click();
    });
    cy.contains('article', title)
      .should('contain', 'Looks like spam.')
      .and('contain', 'test@test.com')
      .and('contain', 'Buy <b>now</b>.');

    // REQ-4.4.1
    cy.viewport(375, 800);
    cy.document().its('documentElement').should((root) => {
      expect(root.scrollWidth).to.be.at.most(root.clientWidth);
    });
    cy.viewport(1280, 720);

    // REQ-3.8.10 hide it: the public can no longer open it, then restore it
    cy.contains('article', title).find('h2 a').invoke('attr', 'href').then((href) => {
      const api = `/api${href}`;
      cy.contains('article', title).contains('button', 'Hide').click();
      cy.get('[role="status"]').should('contain', `“${title}” was hidden.`);
      cy.request({ url: api, failOnStatusCode: false }).its('status').should('eq', 404);

      cy.contains('button', 'Hidden').click();
      cy.get('main').should('not.contain', 'Loading');
      cy.request('/api/admin/flagged-posts?status=hidden').its('body.totalPages').then((totalPages) => {
        if (Number(totalPages) > 1) cy.get(`button[aria-label="Page ${totalPages}"]`).click();
      });
      cy.contains('article', title).contains('button', 'Restore').click();
      cy.get('[role="status"]').should('contain', `“${title}” was restored.`);
      cy.request(api).its('status').should('eq', 200);

      // REQ-3.8.11 delete it from its own page; this also cleans up the test post
      cy.visit(href as string);
      cy.contains('button', `Delete ${title}`).click();
      cy.contains('button', 'Delete permanently').click();
      cy.contains('h1', 'Post deleted');
      cy.request({ url: api, failOnStatusCode: false }).its('status').should('eq', 404);
    });
  });
});
