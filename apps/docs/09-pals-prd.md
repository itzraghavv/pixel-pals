# 09 — Pals PRD

**Status:** Implemented locally · **Owner:** @itzraghavv · **Last updated:** 2026-12-22 · **Idea:** [07 #1](./07-feature-ideas.md)

## 1. Goals

- Give the world its own character with the thing in its name: a pet that follows you.
- Persistent game state that grows with time, focus and chat, and that others can interact with.

## 2. Non-goals

- Battles, items, currency, breeding, or losing a pal through neglect.
- Removing a pal once adopted (it can be renamed or changed).

## 3. Behaviour

- Each user may adopt one pal: **Ember** (fire fox), **Pebble** (rock turtle) or **Sprout** (seedling), with a name of 1–20 visible characters. Changing species or name keeps experience.
- The pal trails its owner on the map. Others see its name, level and mood in the people list.
- Anyone within two tiles can **pet** or **feed** it, including its owner.
- Adopting or changing a pal shows in a space when its owner next joins it. The page says so.
- Moods: `happy` if cared for in the last 4 hours, `content` within 24 hours, otherwise `sleepy`.

### Experience

| Source | XP |
|--------|----|
| Each minute in a space | 1 |
| Each minute focused ([PRD 08](./08-focus-rooms-prd.md)) | 2 extra |
| Space chat, at most once a minute | 1 |
| Care from a person, once per action per 4 hours | 2 |

Level `n` starts at `20 × (n − 1)²` XP.

## 4. Design

- `pals` table in PostgreSQL, one row per user. Level and mood are computed from `xp`, `petted_at` and `fed_at`.
- The realtime room keeps each connected pal in memory, awards time on its 15-second tick and writes increments through the background queue. This replaces the separate XP/mood worker suggested in 07: nothing has to run while nobody is online.
- The care cooldown is a Redis key with a 4-hour TTL, checked outside the room goroutine.
- Pals are drawn by the client, one step behind the owner. They have no position or collision on the server.

### Protocol

| Direction | Type | Payload |
|-----------|------|---------|
| server → client | presence (`space-joined`, `user-joined`) | adds `pal?: {species, name, level, mood}` |
| client → server | `pal` | `{action: "pet" \| "feed", userId}` |
| server → client | `pal-reaction` | `{userId, byUserId, action}` |
| server → client | `pal` | `{userId, pal}` when level or mood changes |

`GET` and `PUT /api/v1/pal` read and set the caller's pal.

## 5. Requirements

| ID | Pri | Requirement |
|----|-----|-------------|
| PAL-01 | P0 | Adopt, rename and change species; experience is kept. |
| PAL-02 | P0 | Pals are visible to everyone in the space and follow their owner. |
| PAL-03 | P0 | Server-side experience from time, focus and chat. |
| PAL-04 | P0 | Pet and feed require standing within two tiles, checked by the server. |
| PAL-05 | P1 | Care experience is limited per person, pal and action. |

## 6. Acceptance criteria

- Unit tests cover levels, moods, experience sources and reach.
- An integration test covers adoption, experience and the care cooldown.
- A browser test adopts a pal, has another person feed it and sees the result on the owner's page.

## 7. Open questions

- Being in several spaces at once earns time experience in each. Cap it per user?
- A pal picked while already in a space appears after rejoining. Push it live?
