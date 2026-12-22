-- +goose Up
CREATE TABLE focus_days (
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day date NOT NULL,
    seconds integer NOT NULL CHECK (seconds >= 0),
    PRIMARY KEY (user_id, day)
);

-- +goose Down
DROP TABLE focus_days;
