# 10 — Space Replay PRD

**Status:** Implemented locally · **Owner:** @itzraghavv · **Last updated:** 2026-12-26 · **Idea:** [07 #4](./07-feature-ideas.md)

## 1. Goals

- Scrub back through who was where and what was said in a space.
- Exercise event sourcing with Redis Streams, a retention policy and a deterministic client replay.

## 2. Non-goals

- Keeping more than 24 hours, exporting recordings, or searching them.
- Replaying pals, focus timers, nearby chat, direct messages or layout history. The replay draws today's layout.

## 3. Behaviour and privacy

- Recording is **off** for every space until its owner switches it on.
- While on, everyone inside sees **Recording for replay**.
- **Private areas are never recorded**: a person inside one is absent from the replay. What they write to the whole space is still recorded with their name, because everyone saw it, and the replay page says so.
- Only movement and space-wide chat are recorded.
- The owner and members can watch, including members who joined after the recorded time.
- Switching recording off only stops it. What was recorded can still be watched, from the same **Watch replay** link, until each moment is 24 hours old. Switching it on again adds to the same recording.
- The owner can erase everything at once with **Delete recording** on the replay page, whether replay is on or off. If it is on, recording carries on from then.
- The replay page tells members when replay is off, and that the recording stays until it is 24 hours old or the owner deletes it.
- Events older than 24 hours are never shown, and a space keeps at most about 20,000.

## 4. Design

- The realtime room appends events to one Redis stream per space (`replay:{spaceId}`) through the background queue, so Redis latency never delays movement. A lost write is counted in `realtime_background_writes_lost_total`.
- Event types: `snapshot`, `join`, `move`, `leave`, `chat`. An occupied room writes a snapshot every minute, so a replay recovers after trimming and a silence longer than 150 s means the room was empty.
- Every write restarts a 24-hour expiry on the whole stream, so a recording nobody adds to is removed from Redis 24 hours after its last event. Reading also skips anything older than 24 hours.
- Switching off writes an empty `snapshot` if anyone is inside, so the replay does not keep showing people after it stopped.
- The setting is `spaces.replay_enabled`. Changing it goes through the existing outbox, which is how a running room learns of it.
- The client folds events into a frame for any time `t`, and the timeline skips quiet stretches, including those in which nobody present did anything.

`GET /api/v1/space/{id}/replay?after=&limit=` pages events oldest first. `PUT /api/v1/space/{id}/replay` with `{enabled}` and `DELETE /api/v1/space/{id}/replay` are owner only. `GET /api/v1/space/{id}` has `replayKept`, which says whether there is a recording to watch. The socket sends `recording {enabled}` on join and on change.

## 5. Requirements

| ID | Pri | Requirement |
|----|-----|-------------|
| REP-01 | P0 | Owner opt-in, visible to everyone inside. Off stops recording and keeps what was recorded. |
| REP-02 | P0 | Private areas, nearby chat and direct messages are not recorded. |
| REP-03 | P0 | 24-hour retention with a size cap per space. |
| REP-04 | P0 | Scrub, play and pause, with chat shown at the same moment. |
| REP-05 | P1 | 1×, 4× and 16× speeds, skipping quiet stretches. |
| REP-06 | P0 | The owner can delete the recording at any time. |

## 6. Acceptance criteria

- Unit tests cover what is and is not recorded, and the client's frame and timeline functions.
- An integration test covers the setting, ownership, paging, expiry, watching while off, and deleting.
- A browser test records, scrubs, checks chat at both ends of the timeline, switches off, watches again and deletes.

## 7. Open questions

- Should members be able to opt themselves out of a recording?
- Should a new member see only what happened after they joined?
