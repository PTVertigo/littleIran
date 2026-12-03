-- REQ-4.5.2 / 4.5.3 indexes found by timing the API against a large database.

-- Every foreign key needs an index on the referencing side: deleting a row makes the database look up the rows
-- that point at it. Without the one on parent_id, deleting a post with 2000 comments took over 30 seconds,
-- because each comment's replies were found by reading the whole table.
CREATE INDEX forum_comments_parent_idx ON forum_comments (parent_id);
CREATE INDEX forum_comments_user_idx ON forum_comments (user_id);
CREATE INDEX forum_flags_user_idx ON forum_flags (user_id);
-- Also used to end a member's sessions on deactivation (REQ-3.8.7) and password reset
CREATE INDEX sessions_user_idx ON sessions (user_id);

-- Newest visible posts across all categories (forum search, REQ-3.7.3)
CREATE INDEX forum_posts_visible_created_idx ON forum_posts (created_at DESC, id DESC) WHERE status IN ('approved', 'flagged');
-- The few posts waiting for review or hidden (REQ-3.8.9)
CREATE INDEX forum_posts_moderation_idx ON forum_posts (status) WHERE status <> 'approved';
