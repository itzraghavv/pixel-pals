# 12 — Emotes PRD

**Status:** Implemented locally · **Owner:** @itzraghavv · **Last updated:** 2026-12-26 · **Idea:** [06, Later / polish](./06-roadmap.md) (FE-WORLD-11, `emote` in [02](./02-realtime-prd.md))

## 1. Goals

- Let people react to each other without typing or covering the map with chat.

## 2. Non-goals

- Custom or uploaded emoji, a full emoji picker, animated avatar poses.
- Keeping a history of emotes, or showing them in replay.

## 3. Behaviour

- A bar on the map offers six reactions: 👋 👍 ❤️ 😂 🎉 🤔. Keys 1–6 send the same ones.
- The reaction pops up above the sender's avatar for three seconds, and beside their name in the people list. A new one replaces the old one.
- Everyone in the space sees it, the sender included. Someone who joins afterwards does not.

## 4. Design

- The server only accepts the six emoji, so the message cannot be used to send text past chat moderation.
- Nothing is stored: there is no migration and no API change.
- Emotes have their own limit of 2 a second (burst 4), separate from chat, focus and pals. Excess is dropped.

### Protocol

| Direction | Type | Payload |
|-----------|------|---------|
| client → server | `emote` | `{emoji}` |
| server → client | `emote` | `{userId, emoji}` to everyone in the space |

## 5. Requirements

| ID | Pri | Requirement |
|----|-----|-------------|
| EMO-01 | P0 | Send one of a fixed set of reactions by button or number key. |
| EMO-02 | P0 | Show it above the avatar for everyone in the space, then clear it. |
| EMO-03 | P0 | The server rejects anything outside the set and limits the rate. |
| EMO-04 | P1 | The reaction is also readable without seeing the canvas. |

## 6. Acceptance criteria

- Unit tests cover the allowed set, the broadcast and how long a reaction stays.
- A browser test has one person react and another see it, then see it clear.

## 7. Open questions

- Should emotes reach only nearby people in large spaces?
- Should replay include them?
