# How Pixel Pals works

People share small 2D spaces. Where you stand decides who you can talk to: walk up to someone and you can chat or call them.

## The parts

```mermaid
flowchart LR
  B[Browser] --> C[Caddy]
  C -->|pages| W[Web client]
  C -->|/api| A[API]
  C -->|/ws| R[Realtime]
  C -->|/livekit| L[LiveKit, optional]
  B -->|uploads and images| S[Object storage]
  B <-->|voice and video| L
  A --> P[(PostgreSQL)]
  A --> D[(Redis)]
  R --> P
  R --> D
```

| Part                       | Does                                                                                  | Code                                        |
| -------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------- |
| Web client                 | Pages and controls in Next.js, the world in Phaser                                    | [apps/web](../web/README.md)                |
| API                        | Accounts, avatars, spaces, invites, the layout editor's saves and chat history        | [backend](../../backend/README.md)          |
| Realtime                   | Who is in a space, movement, chat, focus timers, games, pals and desks                | [backend](../../backend/README.md#realtime) |
| PostgreSQL                 | Everything that must last                                                             | `backend/migrations`                        |
| Redis                      | Messages from the API to realtime, sign-in limits, focus timers and replay recordings |                                             |
| Caddy, LiveKit, monitoring | Routing, voice and video, dashboards                                                  | [infra](../../infra/README.md)              |

The API keeps no state of its own. Realtime holds each open space in memory as one _room_, and a single goroutine handles everything that happens in it, one thing at a time.

## What happens when you…

**Enter a space.** The web client gets the space from the API and opens a WebSocket to realtime. Its first message carries the access token. Realtime checks that you own the space or are a member, picks a free tile and sends you everyone who is there.

**Move.** The client moves you at once and tells realtime. Realtime checks the step, then either tells everyone else or sends you back. After each move it works out who is near whom. People within three tiles form a group, and groups join up through people in between. Everyone in the same private area is one group, cut off from the people outside it.

**Chat.** A message goes to the whole space, the people near you or one person. Only messages to the whole space are saved.

**Call.** The API gives you a LiveKit token for the space. Your client sends your camera and microphone only to the people realtime says are near you.

**Edit a space.** The API saves the layout and a "space changed" event in one database transaction. A worker sends the event through Redis, and realtime reloads the space for everyone inside.

## Making a change

1. Start everything as described in the [README](../../README.md), or use `make dev` for [live reload](../../infra/README.md#local).
2. To change the API, edit `backend/api/openapi.yaml`. To change the database, add a migration in `backend/migrations` and edit the SQL in `backend/queries`. Then run `make generate`. Never edit generated code by hand.
3. Run the [backend checks](../../backend/README.md#checks-and-observability) and the [web tests](../web/README.md#test). GitHub Actions run only when started by hand.
4. Open a pull request against `main`. To release, follow the [deployment steps](../../infra/README.md#production).

## Why it is built this way

- [One Go module, two services](adr/0001-go-monorepo-two-binaries.md)
- [Plain SQL instead of an ORM](adr/0002-sqlc-and-pgx.md)
- [Each space stays on one realtime node](adr/0003-sticky-routing.md)
- [LiveKit for voice and video](adr/0004-livekit.md)
- [One server for hosting](adr/0005-single-server-hosting.md)
- [SeaweedFS for local storage](adr/0006-seaweedfs-local-storage.md)
