-- Fills a THROWAWAY database for load testing (see docs/load-testing.md). Never run this on a real database.
-- psql variables: scale (1 = about 500 members, 1,000 listings, 5,000 posts) and hash (bcrypt of LoadTest1!)
INSERT INTO users (email, password_hash, first_name, last_name, role)
SELECT 'load' || n || '@example.com', :'hash', 'Load', 'User' || n, CASE WHEN n = 1 THEN 'admin' ELSE 'user' END
FROM generate_series(1, 500 * :scale) n;

INSERT INTO businesses (user_id, category_id, name, description, street, city, postal_code, phone, email, status)
SELECT u.id, (SELECT min(id) FROM categories WHERE type = 'business') + n % 6, 'Business ' || md5(n::text), repeat('Tea and sweets. ', 10),
       '1 Main St', 'Toronto', 'M5V 2T6', '416-555-0100', 'a@example.com', CASE WHEN n % 100 = 0 THEN 'pending' ELSE 'approved' END
FROM generate_series(1, 1000 * :scale) n JOIN users u ON u.email = 'load' || (1 + n % (500 * :scale)) || '@example.com';

INSERT INTO events (user_id, category_id, title, description, location, starts_at, organizer_name, organizer_contact, status)
SELECT u.id, (SELECT min(id) FROM categories WHERE type = 'event') + n % 6, 'Event ' || md5(n::text), repeat('Celebrate. ', 10),
       'Toronto', now() + ((n % 700 - 350) || ' days')::interval, 'Org', 'org@example.com', CASE WHEN n % 100 = 0 THEN 'pending' ELSE 'approved' END
FROM generate_series(1, 1000 * :scale) n JOIN users u ON u.email = 'load' || (1 + n % (500 * :scale)) || '@example.com';

INSERT INTO forum_posts (user_id, category_id, title, content, status, created_at)
SELECT u.id, (SELECT min(id) FROM categories WHERE type = 'forum') + n % 5, 'Post ' || md5(n::text), repeat(md5((n * 7)::text) || ' ', 20),
       CASE WHEN n % 500 = 0 THEN 'flagged' ELSE 'approved' END, now() - (n || ' minutes')::interval
FROM generate_series(1, 5000 * :scale) n JOIN users u ON u.email = 'load' || (1 + n % (500 * :scale)) || '@example.com';

INSERT INTO forum_comments (post_id, user_id, content)
SELECT p.id, p.user_id, 'A comment' FROM forum_posts p CROSS JOIN generate_series(1, 4);

ANALYZE;
