-- +goose Up
CREATE TABLE pals (
    user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    species text NOT NULL CHECK (species IN ('ember','pebble','sprout')),
    name text NOT NULL CHECK (name <> ''),
    xp bigint NOT NULL DEFAULT 0 CHECK (xp >= 0),
    petted_at timestamptz,
    fed_at timestamptz
);

-- +goose Down
DROP TABLE pals;
