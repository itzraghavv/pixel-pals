-- +goose Up
ALTER TABLE spaces ADD COLUMN replay_enabled boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE spaces DROP COLUMN replay_enabled;
