# Test report and coverage (Milestone 4)

Run on 2026-12-11 (Jest figures from the final run, after the account deletion, administrator editing and system message features were added), on the development machine (macOS, Node 26.15, Postgres 16 in Docker, Cypress 16.2.1). The Jest suites use the throwaway `littleiran_test` database. Cypress ran against the local development servers and database. SEC-003 was also run against the deployed site.

## Summary

| Suite | Tool | Files | Tests | Passed | Failed | Skipped |
|---|---|---|---|---|---|---|
| Server: unit and API | Jest + supertest | 38 | 1,109 | 1,109 | 0 | 0 |
| Web: unit and component | Jest + React Testing Library | 49 | 641 | 641 | 0 | 0 |
| Browser: functional, security and accessibility | Cypress | 34 | 447 | 441 | 0 | 6 (see below) |
| HTTPS checks against the deployed site | Cypress | 1 | 5 | 5 | 0 | 0 |

The 6 skipped Cypress tests are the SEC-003 HTTPS checks, which skip themselves on a local `http://` address. The 5 in `https.cy.ts` were run against the deployed site and passed (last row). The sixth, inside `test-plan.cy.ts`, repeats the same redirect and HSTS checks.

## The test plan (Milestone 4 document, section 5)

Every test title starts with its plan ID, so one case can be run alone, for example `npm run test:plan:server -- -t "UT-003"`. `server/tests/test-plan.test.ts`, `web/src/test-plan.test.tsx` and `web/cypress/e2e/test-plan.cy.ts` hold one test per plan case with the plan's own input and expected output. The feature test files cover the same cases in more depth.

| ID | What it checks | Requirement | Where it runs | Result |
|---|---|---|---|---|
| UT-001 | Password hashing: `Test123!@` is stored as a bcrypt hash | 4.1.2 | Jest (server) | Pass |
| UT-002 | Email format: `test@domain.com` valid, `test@invalid` not | 3.1.2 | Jest (server and web) | Pass |
| UT-003 | Password strength: only `Strong1!` and `Strong1@` pass | 3.1.3 | Jest (server and web) | Pass |
| UT-004 | XSS: `<script>` input is shown as plain text, never run | 4.1.3 | Jest (server and web), Cypress | Pass |
| UT-005 | Business validation returns errors for missing fields | 3.3 | Jest (server and web) | Pass |
| API-001 | `POST /api/users`: 201, password stored hashed | 3.1.1, 4.1.2 | Jest + supertest | Pass |
| API-002 | `POST /api/auth/login`: 200, session token | 3.1.4, 3.1.5 | Jest + supertest | Pass |
| API-003 | `POST /api/businesses`: 201, listing pending | 3.3, 3.6 | Jest + supertest | Pass |
| API-004 | Search with `'; DROP TABLE--`: 200, nothing dropped | 4.1.1 | Jest + supertest | Pass |
| API-005 | Non-admin approving a submission: 403, nothing approved | 3.8.2, 4.1.4 | Jest + supertest (3 files), Cypress | Pass |
| FE-001 | Login with `test@test.com`, lands on the dashboard | 3.1.4, 3.1.5 | Cypress | Pass |
| FE-002 | Wrong password shows "Invalid credentials" | 3.1.4 | Cypress | Pass |
| FE-003 | Search businesses for "Restaurant" | 3.7.1 | Cypress | Pass |
| FE-004 | Filter events by "Cultural Events", with pagination | 3.7.5, 3.7.8 | Cypress | Pass |
| FE-005 | Create a forum post, confirmation shown | 3.5 | Cypress | Pass |
| SEC-001 | SQL injection scan of the search parameters | 4.1.1 | OWASP ZAP, 2026-12-03 and 2026-12-11 | Pass: none found |
| SEC-002 | XSS scan of input fields and forum posts | 4.1.3 | OWASP ZAP, 2026-12-03 and 2026-12-11 | Pass: none found |
| SEC-003 | Plain http redirects to https, HSTS is set | 4.1.5 | Jest (production headers), Cypress against the deployed site | Pass |
| SEC-004 | Session cookie is HttpOnly and SameSite, Secure over https | 4.1.4 | Jest (production settings), Cypress; Cypress against the deployed site for the cookies it sets before login | Pass |
| SEC-005 | 5 failed logins in 15 minutes lock the account for 30 minutes | 3.1.9, 4.1.6 | Jest, Cypress | Pass |
| ACC-001 | Text contrast of at least 4.5:1 | 4.3.4 | Cypress + axe-core, light and dark | Pass |
| ACC-002 | Images have alt text | 4.3.1 | Cypress | Pass |
| ACC-003 | Everything reachable with Tab and Enter | 4.3.2 | Cypress, Jest | Pass |
| ACC-004 | Heading order and landmarks | 4.3.3 | Cypress, Jest | Pass |
| ACC-005 | Body text of at least 14px | 4.3.3 | Cypress | Pass |

Notes on the table:

* **SEC-001 and SEC-002** are the OWASP ZAP scans (API scan and full scan, run on 2026-12-03 and again on 2026-12-11, each with 0 failures). They are written up in [security-testing.md](security-testing.md) with the reports. API-004 and UT-004 test the same two vulnerabilities in the automated suites, and those ran today. The DOM based XSS rule could only run in the 2026-12-03 full scan (see below).
* **ACC-001 to ACC-005** each run on five pages: home, log in, sign up, business directory and events. Beyond that, `accessibility.cy.ts` (132 tests) scans every page with axe-core (WCAG 2.1 A and AA) in light colours, dark colours and at 320px wide. The Lighthouse and WAVE audits named in the plan were not run; axe-core was used for the automated scans.
* **SEC-003 and SEC-004 on the deployed site:** `https.cy.ts` (5 tests: redirect to https, redirect of deep links, HSTS, Secure flag on the cookies the site sets before login, no plain-http resources) was run against https://littleiran.onrender.com on 2026-12-11 and passed. It only makes GET requests. The rest of the Cypress suite was not pointed at the deployed site, because it signs in and creates accounts.

## Coverage

Measured by Jest (`npm run test:coverage`), which counts the lines, branches and functions that the Jest tests run. It does not include what the Cypress tests exercise in the browser.

| | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| Server (`server/src`, 32 files) | 98.69% (1,207/1,223) | 96.65% (607/628) | 100% (110/110) | 98.58% (1,112/1,128) |
| Web (`web/src`, 52 files) | 97.52% (1,775/1,820) | 91.4% (1,201/1,314) | 97.54% (358/367) | 99.32% (1,622/1,633) |

`server/src/index.ts` and `web/src/main.tsx` are left out: they only start the listener and mount the app in a browser, and the tests build the app with their own router. Test files and test helpers are not counted.

Files below 100% of lines on the server: `routes/businesses.ts` (91.86%), `routes/admin.ts` (96.71%), `routes/events.ts` (97.05%). On the web: `components/route-guards.tsx` (95.23%), `pages/forum-search.tsx` (95.71%), `lib/theme.ts` (96%), `pages/forum-category.tsx` (96%), `pages/reset-password.tsx` (97.14%), `pages/new-forum-post.tsx` (98.07%), `pages/new-business.tsx` (98.82%), `pages/forum-comments.tsx` (98.85%). Every other file has full line coverage. The gaps that remain are mostly branches, such as error paths. The HTML reports (`server/coverage/index.html` and `web/coverage/index.html`, not committed) list the exact lines.

## What the tests do not show

* The OWASP ZAP scans were repeated on 2026-12-11 against the current code. In that full scan the browser crawl and the DOM based XSS rule could not run (the container ran out of memory and has no usable browser), so DOM based XSS was last tested on 2026-12-03. Details are in [security-testing.md](security-testing.md).
* The load test (REQ-4.5.5) ran on an 8-core development machine, not on the deployed host. See [load-testing.md](load-testing.md).
* The deployed site's first request after it has been idle took 22.7 seconds on 2026-12-11. The hosting tier in use sleeps when idle, and that first request is far over the 2-second response requirement (4.5.2). Requests after it are fast.
* Run the suites one at a time. With server and web suites running together under coverage, some web tests timed out because the machine was overloaded. Under coverage with 8 parallel workers one timing-sensitive web test also failed once; it passed alone and in a run with `--maxWorkers=4`.
* The Cypress figures are from before the last three features (account deletion, administrator editing, system messages), which have Jest tests but no Cypress specs yet.

## How to run

```bash
npm run test:coverage                  # server suite, then web suite, with coverage (several minutes)
npm run test:plan                      # only the cases from the test plan

# Cypress needs `npm run dev` running and the local database
npm run cy:run

# SEC-003 against the deployed site (read-only requests)
npm run cy:run -- --config baseUrl=https://littleiran.onrender.com --spec web/cypress/e2e/https.cy.ts
```

## Appendix: Cypress specs of 2026-12-11

| Spec | Tests | Passed | Skipped |
|---|---|---|---|
| accessibility | 132 | 132 | 0 |
| admin | 7 | 7 | 0 |
| admin-flagged | 2 | 2 | 0 |
| business-detail | 6 | 6 | 0 |
| business-filter | 10 | 10 | 0 |
| business-pagination | 11 | 11 | 0 |
| business-search | 10 | 10 | 0 |
| businesses | 5 | 5 | 0 |
| change-password | 3 | 3 | 0 |
| event-detail | 6 | 6 | 0 |
| event-filter | 12 | 12 | 0 |
| event-pagination | 12 | 12 | 0 |
| event-search | 12 | 12 | 0 |
| events | 6 | 6 | 0 |
| forum-category | 10 | 10 | 0 |
| forum-comments | 6 | 6 | 0 |
| forum-post | 4 | 4 | 0 |
| forum-search | 7 | 7 | 0 |
| forum | 4 | 4 | 0 |
| https | 5 | 0 | 5 (local http) |
| lockout | 1 | 1 | 0 |
| login | 8 | 8 | 0 |
| milestone3 | 19 | 19 | 0 |
| navigation | 13 | 13 | 0 |
| new-business | 8 | 8 | 0 |
| new-event | 9 | 9 | 0 |
| new-forum-post | 7 | 7 | 0 |
| password-reset | 4 | 4 | 0 |
| profile | 4 | 4 | 0 |
| public-profile | 4 | 4 | 0 |
| register | 4 | 4 | 0 |
| responsive | 58 | 58 | 0 |
| submissions | 4 | 4 | 0 |
| test-plan | 34 | 33 | 1 (local http) |
| **Total** | **447** | **441** | **6** |
