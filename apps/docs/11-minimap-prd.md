# 11 — Minimap PRD

**Status:** Implemented locally · **Owner:** @itzraghavv · **Last updated:** 2026-12-26 · **Idea:** [06 Later / polish](./06-roadmap.md), FE-WORLD-11 in [03](./03-frontend-prd.md)

## 1. Goals

- See the whole space at once: where the furniture is, where people are and which part is on screen.
- Cross a large space with one click.

## 2. Non-goals

- Dragging the camera from the minimap, zooming the minimap or placing markers on it.
- Any server, protocol or database change. The client already has everything it draws.

## 3. Behaviour

- A **Map** button in the top right corner shows and hides the minimap; so does the **M** key, except while typing. The browser remembers the choice.
- It starts shown.
- It draws the floor, solid and decorative elements, private areas, everyone in the space and a frame around the part on screen.
- You are red, people nearby are yellow and everyone else is white.
- Clicking a tile walks there, with the same pathfinding as clicking the world. A blocked or unreachable tile does nothing.
- It follows layout edits without rejoining.
- It fades while it covers your avatar or name, which happens near the edges of the map on a small screen. It still takes clicks.

## 4. Design

- A plain 2D canvas in React, separate from the Phaser game. The room is drawn once per layout; the picture is repainted only when people, the nearby list or the camera change.
- The scene reports the visible area through `WorldScene.view()`. Sizing and click mapping are pure functions in `lib/world/minimap.ts`.

## 5. Requirements

| ID | Pri | Requirement |
|----|-----|-------------|
| MAP-01 | P0 | Whole map at its own shape, with elements, people and yourself told apart. |
| MAP-02 | P0 | Show and hide by button or key, remembered per browser. |
| MAP-03 | P1 | Click to walk. |
| MAP-04 | P1 | Frame of the visible area and nearby highlighting. |

## 6. Acceptance criteria

- Unit tests cover sizing and click-to-tile mapping, including very long maps.
- A browser test walks across a space by clicking the minimap, hides it, reloads and types in chat.

## 7. Open questions

- Should it start hidden on phones, where it covers part of a small view?
- Keyboard users can show it but not pick a tile on it; they walk with the arrow keys. Is that enough?
