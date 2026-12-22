-- +goose Up
-- History is paged and trimmed by UUIDv7 message ID, which sorts by send time.
DROP INDEX chat_messages_space_id_created_at_idx;
CREATE INDEX chat_messages_space_id_id_idx ON chat_messages(space_id, id);

-- +goose Down
DROP INDEX chat_messages_space_id_id_idx;
CREATE INDEX chat_messages_space_id_created_at_idx ON chat_messages(space_id, created_at);
