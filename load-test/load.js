// REQ-4.5.5 at least 50 concurrent users, REQ-4.5.2 answers within 2 seconds. Run with k6; see docs/load-testing.md.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE || 'http://host.docker.internal:3999';
const USERS = Number(__ENV.USERS || 50);
const PASSWORD = 'LoadTest1!';

const NAMES = ['page', 'script', 'me', 'businesses', 'business search', 'business', 'events', 'event search', 'event', 'forum categories',
  'forum category', 'forum search', 'post', 'comments', 'login', 'submissions', 'comment', 'admin users', 'admin flagged'];

// 95% of every kind of request, and of all of them together, must answer within 2 s, with under 1% failures
const thresholds = { http_req_duration: ['p(95)<2000'], http_req_failed: ['rate<0.01'], checks: ['rate>0.99'] };
for (const name of NAMES) thresholds[`http_req_duration{name:${name}}`] = ['p(95)<2000'];

export const options = {
  scenarios: {
    // ordinary use: people arrive over 30 s, then all of them browse for 3 minutes, pausing to read
    browsing: { executor: 'ramping-vus', exec: 'browse', stages: [{ duration: '30s', target: USERS }, { duration: '3m', target: USERS }, { duration: '10s', target: 0 }] },
    // the worst moment: everyone logs in at the same instant
    loginRush: { executor: 'per-vu-iterations', exec: 'loginRush', vus: USERS, iterations: 1, startTime: '4m' },
  },
  thresholds,
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max', 'count'],
};

export function setup() {
  const script = http.get(`${BASE}/`).body.match(/\/assets\/[^"]+\.js/)[0];
  const first = (path, key) => http.get(`${BASE}${path}`).json(key).map((item) => item.id);
  return {
    script,
    businesses: first('/api/businesses', 'businesses'),
    events: first('/api/events', 'events'),
    posts: first('/api/forum/posts', 'posts'),
    forums: first('/api/categories?type=forum', 'categories'),
  };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const think = () => sleep(1 + Math.random() * 2);

// The cookies are Secure, which k6 will not send over the plain http of a local run, so they are set by hand
const headers = (session) => ({ Cookie: `csrf_token=load${session ? `; sid=${session}` : ''}`, 'X-CSRF-Token': 'load', 'Content-Type': 'application/json' });

function get(name, path, session) {
  const res = http.get(`${BASE}${path}`, { headers: headers(session), tags: { name } });
  check(res, { 'answered 200': (r) => r.status === 200 });
  return res;
}

function logIn(number) {
  const res = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email: `load${number}@example.com`, password: PASSWORD }), { headers: headers(), tags: { name: 'login' } });
  check(res, { 'logged in': (r) => r.status === 200 });
  return res.cookies.sid ? res.cookies.sid[0].value : null;
}

function visitor(data) {
  get('page', '/');
  get('script', data.script);
  think();
  get('businesses', `/api/businesses?page=${1 + Math.floor(Math.random() * 5)}`);
  think();
  get('business search', `/api/businesses?search=${pick(['a1', 'business', 'restaurant', 'ff'])}`);
  get('business', `/api/businesses/${pick(data.businesses)}`);
  think();
  get('events', '/api/events');
  get('event search', `/api/events?search=${pick(['b2', 'event', 'persian'])}`);
  get('event', `/api/events/${pick(data.events)}`);
  think();
  get('forum categories', '/api/categories?type=forum');
  get('forum category', `/api/forum/categories/${pick(data.forums)}/posts`);
  think();
  get('forum search', `/api/forum/posts?search=${pick(['abc', 'post', 'tea'])}`);
  const post = pick(data.posts);
  get('post', `/api/forum/posts/${post}`);
  get('comments', `/api/forum/posts/${post}/comments`);
  think();
}

let session = null;

function member(data) {
  // load2 upward are members; each virtual user logs in once and stays logged in
  session = session || logIn(1 + (__VU % 400) + 1);
  get('me', '/api/auth/me', session);
  get('submissions', '/api/submissions', session);
  think();
  const post = pick(data.posts);
  get('post', `/api/forum/posts/${post}`, session);
  const res = http.post(`${BASE}/api/forum/posts/${post}/comments`, JSON.stringify({ content: 'Load test comment' }), { headers: headers(session), tags: { name: 'comment' } });
  check(res, { commented: (r) => r.status === 201 });
  think();
}

let adminSession = null;

function administrator() {
  adminSession = adminSession || logIn(1);
  get('admin users', '/api/admin/users', adminSession);
  think();
  get('admin flagged', '/api/admin/flagged-posts', adminSession);
  think();
}

// By virtual user: 1 in 25 is an administrator, about 1 in 4 a logged-in member, the rest visitors
export function browse(data) {
  if (__VU % 25 === 1) administrator();
  else if (__VU % 4 === 0) member(data);
  else visitor(data);
}

export function loginRush() {
  logIn(1 + (__VU % 400) + 1);
}
