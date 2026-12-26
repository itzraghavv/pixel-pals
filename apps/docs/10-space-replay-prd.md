# 10 — Space Replay PRD

**Status:** Removed · **Owner:** @itzraghavv · **Last updated:** 2026-12-22 · **Idea:** [07 #4](./07-feature-ideas.md)

**Removed on 2026-12-26** to keep the app small. The code is gone; this PRD stays as a record.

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
- Switching recording off erases everything recorded.
- Events older than 24 hours are dropped, and a space keeps at most about 20,000.

## 4. Design

- The realtime room appends events to one Redis stream per space (`replay:{spaceId}`) through the background queue, so Redis latency never delays movement. A lost write is counted in `realtime_background_writes_lost_total`.
- Event types: `snapshot`, `join`, `move`, `leave`, `chat`. An occupied room writes a snapshot every minute, so a replay recovers after trimming and a silence longer than 150 s means the room was empty.
- The setting is `spaces.replay_enabled`. Changing it goes through the existing outbox, which is how a running room learns of it.
- The client folds events into a frame for any time `t`, and the timeline skips quiet stretches, including those in which nobody present did anything.

`GET /api/v1/space/{id}/replay?after=&limit=` pages events oldest first. `PUT /api/v1/space/{id}/replay` with `{enabled}` is owner only. The socket sends `recording {enabled}` on join and on change.

## 5. Requirements

| ID | Pri | Requirement |
|----|-----|-------------|
| REP-01 | P0 | Owner opt-in, visible to everyone inside; off erases. |
| REP-02 | P0 | Private areas, nearby chat and direct messages are not recorded. |
| REP-03 | P0 | 24-hour retention with a size cap per space. |
| REP-04 | P0 | Scrub, play and pause, with chat shown at the same moment. |
| REP-05 | P1 | 1×, 4× and 16× speeds, skipping quiet stretches. |

## 6. Acceptance criteria

- Unit tests cover what is and is not recorded, and the client's frame and timeline functions.
- An integration test covers the setting, ownership, paging and erasing.
- A browser test records, scrubs, checks chat at both ends of the timeline and switches off.

## 7. Open questions

- Should members be able to opt themselves out of a recording?
- Should a new member see only what happened after they joined?
