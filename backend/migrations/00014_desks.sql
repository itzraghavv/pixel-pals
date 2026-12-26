-- +goose Up
CREATE TABLE desks (
    id text PRIMARY KEY,
    space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    x integer NOT NULL CHECK (x >= 0),
    y integer NOT NULL CHECK (y >= 0),
    updates bytea[] NOT NULL DEFAULT '{}',
    UNIQUE (space_id, x, y)
);

-- +goose Down
DROP TABLE desks;
