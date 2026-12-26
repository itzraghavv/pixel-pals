-- +goose Up
-- Deleted items leave the catalogue, but users, maps and spaces that use them keep them.
ALTER TABLE avatars ADD COLUMN deleted_at timestamptz;
ALTER TABLE elements ADD COLUMN deleted_at timestamptz;

-- +goose Down
ALTER TABLE elements DROP COLUMN deleted_at;
ALTER TABLE avatars DROP COLUMN deleted_at;
