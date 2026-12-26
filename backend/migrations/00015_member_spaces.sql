-- +goose Up
-- Finds the spaces someone belongs to; the primary key starts with the space.
CREATE INDEX space_members_user ON space_members (user_id);

-- +goose Down
DROP INDEX space_members_user;
