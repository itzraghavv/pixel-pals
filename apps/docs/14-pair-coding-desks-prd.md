# 14 — Pair-coding Desks PRD

**Status:** Removed · **Owner:** @itzraghavv · **Last updated:** 2026-12-26 · **Idea:** [07 #3](./07-feature-ideas.md)

**Removed on 2026-12-26** to keep the app small. The code is gone; this PRD stays as a record.

## 1. Goals

- Let two or more people write code together by walking up to a desk.
- Exercise CRDTs (Yjs), a Go relay and document persistence.

## 2. Non-goals

- Running, linting or saving code to files or repositories.
- Several files per desk, version history, or editing while away from the desk.
- Recording desks in space replay.

## 3. Behaviour

- The space owner puts a desk on the tile they stand on, and can remove it from the editor. A space holds up to 10 desks. Desks do not block movement.
- Anyone standing on or next to a desk is **at the desk** and can open its editor. Walking away closes it. A desk inside a private area only serves people inside that area. Between two desks, the closest one counts.
- Everyone at a desk edits one document and sees each other's cursors.
- While the connection is down the editor is read-only and says so. Anything the server had not received is sent when you come back to that desk.
- The language (JavaScript, Python or Go) is shared and only changes highlighting.
- The document stays with the desk after everyone leaves. Removing the desk deletes it.
- A document holds up to 20,000 characters.

## 4. Design

- No `y-websocket` sidecar: the existing realtime service relays Yjs updates over the space socket, so desks reuse its authentication, room routing and private areas. It never decodes them, so browsers skip any update that they cannot read.
- The room keeps each desk's update log in memory and writes it to PostgreSQL (`desks`) every 15 seconds, when the last person leaves and at shutdown, through the background queue. A save that fails is tried again until it works. A crash can lose up to 15 seconds of typing.
- Because the server cannot merge updates, it asks one editor for a snapshot when a log passes 100 entries or 64 KiB, and replaces the entries that snapshot covers. A log is capped at 256 KiB.
- Desks are placed from inside the world, not the layout editor, so the layout API does not change.

### Protocol

Updates and cursor states are base64.

| Direction | Type | Payload |
|-----------|------|---------|
| client → server | `desk` | `{action: "place"}` or `{action: "remove", id}` (owner only) |
| server → client | `desks` | `{desks: [{id, x, y}]}` — on join and on every change |
| server → client | `desk-open` | `{id, updates}` on arriving at a desk; `{id: ""}` on leaving |
| server → client | `desk-seats` | `{id, users}` — who is at your desk |
| both | `desk-update` | `{id, update}` |
| both | `desk-cursor` | `{id, state}` — Yjs awareness, never stored |
| server → client | `desk-compact` | `{id, seq}` |
| client → server | `desk-snapshot` | `{id, seq, state}` |

## 5. Requirements

| ID | Pri | Requirement |
|----|-----|-------------|
| DSK-01 | P0 | Owner places and removes desks; everyone sees them on the map. |
| DSK-02 | P0 | Only people at a desk receive its document or can change it. |
| DSK-03 | P0 | Concurrent edits converge for everyone at the desk. |
| DSK-04 | P0 | The document survives everyone leaving and a service restart. |
| DSK-05 | P1 | Remote cursors with names, and a shared highlighting language. |

## 6. Acceptance criteria

- Unit tests cover placing, reach, relaying only to the desk, compaction, the size cap, retried saves, a restart and removal.
- An integration test covers saving, loading and deleting desks.
- A browser test has two people type at one desk, walk away and come back to the same text.

## 7. Open questions

- Should the owner place desks in the layout editor instead?
- Should a desk be restricted to chosen members?
- Should the code be runnable in a sandbox?
