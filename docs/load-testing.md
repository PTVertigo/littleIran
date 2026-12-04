# Load testing (REQ-4.5.2, REQ-4.5.5)

**Requirements:** at least 50 concurrent users, with responses within 2 seconds.

## How to run

Needs Docker, the local database container and a production build of the web app.

```bash
cd web && npm run build && cd ..
sh load-test/run.sh 1 50     # data scale, concurrent users
```

The script creates a throwaway database, fills it (`load-test/seed.sql`), serves the production build against it, runs `load-test/load.js` with [k6](https://k6.io) (`grafana/k6` image) and deletes the database. Do not point it at the live site.

## What is simulated

* **Browsing (3 minutes 40 seconds):** the users arrive over 30 seconds, then browse with pauses of 1 to 3 seconds. Most are visitors (home page, lists, searches, details, forum), about 1 in 4 is a logged-in member who also comments, and 1 in 25 is an administrator.
* **Log-in rush:** afterwards, every user logs in at the same instant.

A run passes when 95% of each kind of request, log in included, answers within 2 seconds and fewer than 1% fail.

## Results, 2026-12-03

Server, database and k6 ran together on one 8-core Windows development machine. Data at scale 1: 500 members, 1,000 businesses, 1,000 events, 5,000 forum posts, 20,000 comments. Scale 20 is twenty times that.

| Run | Hashing threads | Requests | Failed | 95%, all requests | 95%, log in | 95%, forum search | Result |
|---|---|---|---|---|---|---|---|
| Scale 1, 50 users | 4 (Node default) | 10,564 | 0 | 31 ms | **2.63 s** | 89 ms | Failed on log in |
| Scale 1, 50 users | 8 | 10,523 | 0 | 31 ms | 1.61 s | 82 ms | Passed |
| Scale 20, 50 users | 8 | 10,286 | 0 | 55 ms | 1.36 s | 0.80 s | Passed |
| Scale 1, 100 users | 8 | 21,219 | 0 | 31 ms | **3.04 s** | 77 ms | Failed on log in only |

No run produced an unhandled server error.

## Finding and fix

Password hashing (bcrypt, 12 rounds) is deliberately slow, and Node runs only 4 hashes at once unless `UV_THREADPOOL_SIZE` says otherwise. With 50 people logging in at the same instant, they queued. Setting `UV_THREADPOOL_SIZE` to the number of cores fixes this. It has to be set in the environment before Node starts; setting it from the application's code had no effect.

**Host setting:** on a host with more than 4 cores, set `UV_THREADPOOL_SIZE` to the number of cores. It does not help on a host with less processing power than that.

## Limits

* These are local figures. The live site runs on a smaller Render instance with the database in Azure, across a network, so they do not show how fast the live site is. Password hashing in particular depends on processor speed.
* Only server responses are timed, including the page and script downloads, not how long a browser takes to draw the page.
* 100 users is twice the requirement; only the simultaneous log in exceeded 2 seconds there.
