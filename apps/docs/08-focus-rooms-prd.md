# 08 — Focus Rooms PRD

**Status:** Removed · **Owner:** @itzraghavv · **Last updated:** 2026-12-22 · **Idea:** [07 #2](./07-feature-ideas.md)

**Removed on 2026-12-26** to keep the app small. The code is gone; this PRD stays as a record.

## 1. Goals

- Give people a reason to come back: study or work together on one Pomodoro timer.
- Exercise new infrastructure: a server-authoritative timer and Redis sorted-set leaderboards.

## 2. Non-goals

- Several timers in one space, sounds or browser notifications, long breaks.
- Checking that a participant is really working.

## 3. Behaviour

- Anyone in a space can start a timer (focus 1–120 min, default 25; break 1–60 min, default 5). It alternates focus and break until stopped.
- Taking part is opt-in. The person who starts it takes part; others press **Join in** or **Step out**.
- A participant or the space owner can stop it. Bystanders cannot.
- Focus time counts only while a participant is in the space, and never during breaks.
- Someone who takes part in two spaces at once earns the time in both, so the same minutes count twice in their own totals and streak. Each space's ranking is right.
- A timer lasts at most 12 hours.

## 4. Design

- The stored state is `{startedAt, focusSeconds, breakSeconds, members}`. The phase is computed from `startedAt`, so no process has to advance it and every client counts down from the same clock.
- The timer lives in Redis (`focus:timer:{spaceId}`), so it survives a room eviction or a node restart.
- Time is recorded every 15 seconds, and on leave and stop, to PostgreSQL (`focus_days`, per user and UTC day) and to a Redis sorted set per space and week. A new week is a new key, which replaces the scheduled reset job suggested in 07.
- Writes leave the room goroutine through a bounded queue. A full queue or a failed write is counted in `realtime_background_writes_lost_total` and never delays movement.

### Protocol

| Direction | Type | Payload |
|-----------|------|---------|
| client → server | `focus` | `{action: "start" \| "join" \| "leave" \| "stop", focusMinutes?, breakMinutes?}` |
| server → client | `focus` | `{running, startedAt?, focusSeconds?, breakSeconds?, startedBy?, participants, serverTime}` — on join and on every change |

`GET /api/v1/space/{id}/focus` (owner or member) returns the caller's today, total and streak, plus this week's top ten for the space.

## 5. Requirements

| ID | Pri | Requirement |
|----|-----|-------------|
| FOC-01 | P0 | One server-timed focus/break timer per space, shown identically to everyone. |
| FOC-02 | P0 | Opt in and out; only participants or the owner stop it. |
| FOC-03 | P0 | Credit only present participants during focus phases. |
| FOC-04 | P0 | Weekly leaderboard per space, weeks starting Monday UTC. |
| FOC-05 | P1 | Daily streak across all spaces; a day counts from 5 minutes. |
| FOC-06 | P1 | Participants show "Focusing" or "On break" in the people list and on the map. |

## 6. Acceptance criteria

- Unit tests with a controlled clock cover phase arithmetic, join, leave, rejoin and stop.
- An integration test covers the Redis timer, leaderboard and PostgreSQL totals.
- A browser test has two people share a timer, reload, stop it and see the ranking.

## 7. Open questions

- Should streaks follow each user's time zone instead of UTC?
