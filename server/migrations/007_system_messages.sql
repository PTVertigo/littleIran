-- REQ-3.8.13 messages an administrator sends to every member (platform changes, community announcements).
-- One row per message, however many members there are; who has read it is a row in system_message_reads.
CREATE TABLE system_messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- SET NULL: the message stays if its sender's account is ever removed
  sender_id BIGINT REFERENCES users (id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX system_messages_created_idx ON system_messages (created_at DESC, id DESC);
CREATE INDEX system_messages_sender_idx ON system_messages (sender_id);

CREATE TABLE system_message_reads (
  message_id BIGINT NOT NULL REFERENCES system_messages (id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);

-- "which messages has this member not read" looks up by member
CREATE INDEX system_message_reads_user_idx ON system_message_reads (user_id);
