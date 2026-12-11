// ACC-001 to ACC-005 (REQ-4.3.x, WCAG 2.1 A and AA) checked with axe-core in a real browser. Every page and state
// below is checked three times: light colours, dark colours, and 320px wide (WCAG 1.4.10, no sideways scrolling).
// Needs the API and web app running (npm run dev) and the accounts from `cd server && npm run seed`.

import type { AxeResults } from 'axe-core';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];

type AxeWindow = Window & { axe: { run: (context: Document, options: object) => Promise<AxeResults> }; eval: (code: string) => void };

function expectNoViolations() {
  cy.readFile('../node_modules/axe-core/axe.min.js', { log: false }).then((source: string) => {
    cy.window({ log: false }).then(async (win) => {
      const axeWin = win as unknown as AxeWindow;
      axeWin.eval(source);
      const results = await axeWin.axe.run(win.document, { runOnly: { type: 'tag', values: WCAG_TAGS } });
      const summary = results.violations
        .map((v) => `${v.id} (${v.impact}): ${v.help}\n${v.nodes.map((n) => `  ${n.target.join(' ')} - ${n.failureSummary?.split('\n')[1]?.trim()}`).join('\n')}`)
        .join('\n');
      expect(results.violations, summary).to.have.length(0);
      // A clean result only counts if the contrast rule really ran on this page
      expect(results.passes.map((rule) => rule.id), 'rules that passed').to.include('color-contrast');
    });
  });
}

// WCAG 1.4.10 at 320px the page never scrolls sideways (a wide table scrolls inside its own box)
function expectNoSidewaysScroll() {
  cy.get('main h1, main article h1').should('be.visible');
  cy.document().its('documentElement').should((root) => {
    const wide = [...root.querySelectorAll('main *, header *')]
      .filter((el) => el.getBoundingClientRect().right > root.clientWidth + 1 && !el.closest('.table-scroll'))
      .map((el) => `${el.tagName.toLowerCase()}.${el.className} "${el.textContent?.slice(0, 30)}"`);
    expect(root.scrollWidth, wide.slice(0, 5).join(' | ')).to.be.at.most(root.clientWidth);
  });
}

// What each page is checked for; each describe block below picks one
let check = expectNoViolations;

function logIn(email = 'test@test.com', password = 'Test123@') {
  cy.visit('/login');
  cy.get('input[type="email"]').type(email);
  cy.get('input[type="password"]').type(`${password}{enter}`);
  cy.location('pathname').should('eq', '/dashboard');
}

const logInAsAdmin = () => logIn('admin@test.com', 'Admin123@');

// A state-changing API call as whoever is logged in
function api(method: string, url: string, body: object = {}) {
  return cy.getCookie('csrf_token').then((csrf) => cy.request({ method, url, body, headers: { 'X-CSRF-Token': csrf?.value ?? '' } }));
}

// A post of the member's own to report, moderate and delete, so the sample posts are left alone
function withNewPost(use: (id: string, title: string) => void) {
  const title = `Axe moderation ${Date.now()}`;
  logIn();
  cy.request('/api/categories?type=forum').its('body.categories').then((categories) => {
    const category = categories.find((c: { name: string }) => c.name === 'Cultural Exchange');
    api('POST', '/api/forum/posts', { title, categoryId: category.id, content: 'A post with a very long address: https://example.com/' + 'a'.repeat(80) })
      .its('body.post.id')
      .then((id) => use(id, title));
  });
}

const publicPages = [
  ['home', '/'],
  ['business directory', '/businesses'],
  ['events', '/events'],
  ['forum', '/forum'],
  ['login', '/login'],
  ['register', '/register'],
  ['forgot password', '/forgot-password'],
  ['reset password', '/reset-password?token=abc'],
  ['reset link without a token', '/reset-password'],
  ['page not found', '/no-such-page'],
];

function pageChecks() {
  publicPages.forEach(([name, path]) => {
    it(`${name} page has no violations`, () => {
      cy.visit(path);
      // The page shows a spinner while it checks for a session, so wait for real content
      cy.get('main h1').should('be.visible');
      check();
    });
  });

  it('dashboard has no violations', () => {
    logIn();
    check();
  });

  it('business directory filtered by a category has no violations', () => {
    cy.visit('/businesses?category=Retail');
    // Wait for the buttons and the results, so the pressed button's colours are what gets scanned
    cy.get('.chip[aria-pressed="true"]').should('contain', 'Retail');
    cy.get('article').should('have.length.at.least', 1);
    check();
  });

  it('second page of the business directory has no violations', () => {
    cy.visit('/businesses?page=2');
    cy.get('nav[aria-label="Business pages"] [aria-current="page"]').should('have.text', '2');
    cy.get('article').should('have.length.at.least', 1);
    check();
  });

  it('business search results have no violations', () => {
    cy.visit('/businesses?search=restaurant');
    cy.get('article').should('have.length.at.least', 1);
    check();
  });

  it('business search with no results has no violations', () => {
    cy.visit('/businesses?search=zzzzzz');
    cy.contains('No businesses match');
    check();
  });

  it('add a business page has no violations', () => {
    logIn();
    cy.visit('/businesses/new');
    cy.contains('h1', 'Add a business');
    cy.get('select').should('be.visible');
    check();
  });

  it('add a business page showing its errors has no violations', () => {
    logIn();
    cy.visit('/businesses/new');
    cy.get('select').should('be.visible');
    cy.contains('button', 'Submit for review').click();
    cy.get('.field__error').should('have.length.at.least', 1);
    check();
  });

  it('second page of the events has no violations', () => {
    cy.visit('/events?page=2');
    cy.get('nav[aria-label="Event pages"] [aria-current="page"]').should('have.text', '2');
    cy.get('article').should('have.length.at.least', 1);
    check();
  });

  it('events filtered by a category have no violations', () => {
    cy.visit('/events?category=Cultural%20Events');
    // Wait for the buttons and the results, so the pressed button's colours are what gets scanned
    cy.get('.chip[aria-pressed="true"]').should('contain', 'Cultural Events');
    cy.get('article').should('have.length.at.least', 1);
    check();
  });

  it('event search results have no violations', () => {
    cy.visit('/events?search=persian');
    cy.get('article').should('have.length.at.least', 1);
    check();
  });

  it('event search with no results has no violations', () => {
    cy.visit('/events?search=zzzzzz');
    cy.contains('No events match');
    check();
  });

  it('add an event page has no violations', () => {
    logIn();
    cy.visit('/events/new');
    cy.contains('h1', 'Add an event');
    cy.get('select').should('be.visible');
    check();
  });

  it('add an event page showing its errors has no violations', () => {
    logIn();
    cy.visit('/events/new');
    cy.get('select').should('be.visible');
    cy.contains('button', 'Submit for review').click();
    cy.get('.field__error').should('have.length.at.least', 1);
    check();
  });

  it('business detail page has no violations', () => {
    cy.request('/api/businesses').its('body.businesses.0.id').then((id) => {
      cy.visit(`/businesses/${id}`);
      cy.contains('h2', 'Contact');
      check();
    });
  });

  it('event detail page has no violations', () => {
    cy.request('/api/events').its('body.events.0.id').then((id) => {
      cy.visit(`/events/${id}`);
      cy.contains('h2', 'Organizer');
      check();
    });
  });

  it('forum category page, and its second page, have no violations', () => {
    cy.request('/api/categories?type=forum').its('body.categories.0.id').then((id) => {
      cy.visit(`/forum/categories/${id}`);
      cy.get('article').should('have.length.at.least', 1);
      check();
      cy.visit(`/forum/categories/${id}?page=2`);
      cy.get('nav[aria-label="Forum post pages"] [aria-current="page"]').should('have.text', '2');
      check();
    });
  });

  it('forum search, with results and with none, has no violations', () => {
    cy.visit('/forum/search?category=General%20Discussion');
    cy.get('.chip[aria-pressed="true"]').should('contain', 'General Discussion');
    cy.get('article').should('have.length.at.least', 1);
    check();
    cy.visit('/forum/search?search=zzzzzz');
    cy.contains('No posts match');
    check();
  });

  it('forum post page has no violations', () => {
    cy.request('/api/forum/posts').its('body.posts.0.id').then((id) => {
      cy.visit(`/forum/posts/${id}`);
      cy.get('article h1').should('be.visible');
      check();
    });
  });

  it('forum post with a comment and the reply form has no violations', () => {
    logIn();
    cy.request('/api/categories?type=forum').its('body.categories').then((categories) => {
      const category = categories.find((c: { name: string }) => c.name === 'Cultural Exchange');
      cy.getCookie('csrf_token').then((csrf) => {
        const headers = { 'X-CSRF-Token': csrf?.value ?? '' };
        cy.request({ method: 'POST', url: '/api/forum/posts', headers, body: { title: 'Axe target', categoryId: category.id, content: 'Text.' } })
          .its('body.post.id').then((id) => {
            cy.request({ method: 'POST', url: `/api/forum/posts/${id}/comments`, headers, body: { content: 'Axe check' } });
            cy.visit(`/forum/posts/${id}`);
          });
      });
    });
    cy.contains('article', 'Axe check');
    cy.contains('button', 'Reply').click();
    check();
  });

  it('admin page, with its rejection form open, has no violations', () => {
    logInAsAdmin();

    // A fresh database has nothing pending, so submit an event for this test to open the form on
    const title = `Axe Review ${Date.now()}`;
    cy.request('/api/categories?type=event').its('body.categories.0.id').then((categoryId) => {
      cy.getCookie('csrf_token').then((csrf) => {
        const date = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
        cy.request({
          method: 'POST',
          url: '/api/events',
          headers: { 'X-CSRF-Token': csrf?.value ?? '' },
          body: { title, categoryId, description: 'Awaiting review.', location: 'Toronto', date, startTime: '19:00', endTime: '21:00', organizerName: 'Admin', organizerContact: 'host@example.com' },
        });
      });
    });

    cy.visit('/admin');
    cy.contains('h1', 'Administration');
    cy.contains('article', title).should('be.visible');
    check();
    cy.contains('button', `Reject ${title}`).click();
    cy.contains('article', title).find('textarea').should('be.visible');
    check();
  });

  it('flagged posts page has no violations', () => {
    logInAsAdmin();
    cy.visit('/admin/flagged-posts');
    cy.contains('h1', 'Flagged forum posts');
    cy.get('main').should('not.contain', 'Loading');
    check();
  });

  it('my submissions page has no violations', () => {
    logIn();
    cy.visit('/submissions');
    cy.contains('h1', 'My submissions');
    cy.get('main').should('not.contain', 'Loading');
    check();
  });

  it('new forum post page, empty and showing its errors, has no violations', () => {
    logIn();
    cy.visit('/forum/posts/new');
    cy.get('select').should('be.visible');
    check();
    cy.contains('button', 'Publish post').click();
    cy.get('.field__error').should('have.length', 3);
    check();
  });

  it('profile page has no violations', () => {
    logIn();
    cy.visit('/profile');
    cy.contains('dt', 'Email');
    check();
  });

  it('public profile page has no violations', () => {
    logIn();
    cy.request('/api/users/me').its('body.user.id').then((id) => {
      cy.visit(`/users/${id}`);
      cy.contains('dt', 'Submissions');
      check();
    });
  });

  it('edit profile page has no violations', () => {
    logIn();
    cy.visit('/profile/edit');
    cy.contains('h1', 'Edit profile');
    check();
  });

  it('change password page has no violations', () => {
    logIn();
    cy.visit('/change-password');
    cy.contains('h1', 'Change password');
    check();
  });

  it('a form showing its errors has no violations', () => {
    cy.visit('/register');
    cy.contains('button', 'Create account').click();
    cy.get('.field__error').should('have.length.at.least', 1);
    check();
  });

  it('the form for reporting a post has no violations', () => {
    withNewPost((id) => {
      cy.visit(`/forum/posts/${id}`);
      cy.contains('button', 'Report this post').click();
      cy.contains('label', 'Why are you reporting it?');
      check();
    });
  });

  it('flagged posts, the delete confirmation and the hidden list have no violations', () => {
    withNewPost((id, title) => {
      api('POST', `/api/forum/posts/${id}/flag`, { reason: 'Looks like spam.' });
      cy.clearCookies();
      logInAsAdmin();

      cy.visit(`/forum/posts/${id}`);
      cy.contains('button', `Delete ${title}`).click();
      cy.contains('button', 'Delete permanently');
      check();

      cy.visit('/admin/flagged-posts');
      cy.get('article').should('exist');
      check();

      api('POST', `/api/admin/posts/${id}/hide`);
      cy.visit('/admin/flagged-posts');
      cy.contains('button', 'Hidden').click();
      cy.get('article').should('exist');
      check();
      api('DELETE', `/api/admin/posts/${id}`);
    });
  });

  it('the confirmation for deactivating an account has no violations', () => {
    logInAsAdmin();
    cy.visit('/admin');
    cy.get('table').contains('button', 'Deactivate').click();
    cy.get('table').contains('button', 'Confirm');
    check();
  });

  it('the page refusing a member who is not an administrator has no violations', () => {
    logIn();
    cy.visit('/admin');
    cy.contains('h1', 'Not allowed');
    check();
  });

  it('a rejected submission, and the form to resubmit it, have no violations', () => {
    const title = `Axe rejected ${Date.now()}`;
    logIn();
    cy.request('/api/categories?type=event').its('body.categories.0.id').then((categoryId) => {
      const date = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
      api('POST', '/api/events', { title, categoryId, description: 'Awaiting review.', location: 'Toronto', date, startTime: '19:00', endTime: '21:00', organizerName: 'Member', organizerContact: 'host@example.com' })
        .its('body.event.id')
        .then((id) => {
          cy.clearCookies();
          logInAsAdmin();
          api('POST', `/api/admin/events/${id}/reject`, { reason: 'Please add the full address of the venue.' });
          cy.clearCookies();
          logIn();
          cy.visit('/submissions');
          cy.contains('article', title).should('contain', 'Rejected');
          check();
          cy.visit(`/events/new?resubmit=${id}`);
          cy.get('input').should('have.length.at.least', 3);
          cy.contains('Please add the full address');
          check();
        });
    });
  });
}

describe('Accessibility (axe, WCAG 2.1 A and AA)', () => {
  beforeEach(() => {
    check = expectNoViolations;
  });

  pageChecks();

  // ACC-005
  it('keeps body text at 14px or larger', () => {
    cy.visit('/login');
    cy.get('body').should(($body) => {
      expect(parseFloat($body.css('font-size'))).to.be.at.least(14);
    });
    cy.get('p, label, input, button, a').each(($el) => {
      expect(parseFloat($el.css('font-size')), `${$el.prop('tagName')} "${$el.text().slice(0, 30)}"`).to.be.at.least(14);
    });
  });
});

// ACC-001 the colour scheme follows the visitor's system setting, so dark mode needs the same contrast
describe('Accessibility in dark mode', () => {
  const colourScheme = (value: 'light' | 'dark') =>
    Cypress.automation('remote:debugger:protocol', {
      command: 'Emulation.setEmulatedMedia',
      params: { features: [{ name: 'prefers-color-scheme', value }] },
    });

  before(() => colourScheme('dark'));
  after(() => colourScheme('light'));
  beforeEach(() => {
    check = expectNoViolations;
  });

  it('is really using the dark scheme', () => {
    cy.visit('/login');
    cy.window().then((win) => {
      expect(win.matchMedia('(prefers-color-scheme: dark)').matches).to.equal(true);
    });
  });

  pageChecks();
});

describe('Reflow at 320px (WCAG 1.4.10)', () => {
  beforeEach(() => {
    cy.viewport(320, 800);
    check = expectNoSidewaysScroll;
  });

  pageChecks();
});

// ACC-003 (REQ-4.3.2) where focus goes, in a real browser. Buttons are activated with click(): the Enter that Cypress
// simulates sends a click that does not bubble, which React never receives. Real buttons answer to Enter natively.
describe('Keyboard focus', () => {
  it('follows the report form open and closed', () => {
    withNewPost((id, title) => {
      cy.visit(`/forum/posts/${id}`);
      cy.contains('No comments yet'); // the page has finished loading
      cy.contains('button', 'Report this post').focus().click();
      cy.focused().should('match', 'textarea');
      cy.contains('button', 'Cancel').focus().click();
      cy.focused().should('have.text', 'Report this post');

      cy.clearCookies();
      logInAsAdmin();
      cy.visit(`/forum/posts/${id}`);
      cy.contains('No comments yet');
      cy.contains('button', `Delete ${title}`).focus().click();
      cy.focused().should('contain', 'Delete permanently').click();
      cy.focused().should('contain', `“${title}” was deleted.`);
    });
  });
});
