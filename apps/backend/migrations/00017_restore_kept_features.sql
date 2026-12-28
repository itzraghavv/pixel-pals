-- +goose Up
-- Focus rooms, space replay and pair-coding desks came back after 00016 dropped them.
CREATE TABLE focus_days (
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day date NOT NULL,
    seconds integer NOT NULL CHECK (seconds >= 0),
    PRIMARY KEY (user_id, day)
);
CREATE TABLE desks (
    id text PRIMARY KEY,
    space_id text NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    x integer NOT NULL CHECK (x >= 0),
    y integer NOT NULL CHECK (y >= 0),
    updates bytea[] NOT NULL DEFAULT '{}',
    UNIQUE (space_id, x, y)
);
ALTER TABLE spaces ADD COLUMN replay_enabled boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE spaces DROP COLUMN replay_enabled;
DROP TABLE desks;
DROP TABLE focus_days;
