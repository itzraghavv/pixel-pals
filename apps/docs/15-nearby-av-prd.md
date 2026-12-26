# 15 — Nearby voice and video PRD

**Status:** Built · **Components:** `api`, LiveKit, `web`, infra

This turns the audio/video stretch goal of [PRD 04](./04-av-chat-prd.md) into what is built now. Requirement IDs `AV-*` are PRD 04's.

## 1. Goal

Walk up to someone and you can see and hear them. Walk away and you cannot.

## 2. Non-goals

- Screen share (AV-09), recording, transcription, stage or broadcast mode.
- Video in space replay.
- Capping the call's size. Very large spaces have not been sized or load tested.

## 3. How it works

1. The realtime service already decides proximity groups (RT-11, RT-12) and sends each user their peers. It does not change.
2. `POST /api/v1/space/{id}/av-token` gives a member a LiveKit token for the room `space:{id}`, valid for 1 hour.
3. The browser connects to a self-hosted LiveKit server once, with automatic subscription off.
4. On every group change the browser:
   - tells LiveKit that **only these people may subscribe to my tracks**, before publishing anything;
   - subscribes to their tracks and drops everyone else's.
5. While the space connection is down the group is treated as empty.

## 4. Requirements

| ID | Built | Notes |
|----|-------|-------|
| AV-01 token endpoint | Yes | The token can publish camera and microphone only, with no data messages. `503 AV_DISABLED` when LiveKit is not configured. |
| AV-02 device check | Yes | Choose devices and preview the camera. Camera is off by default. Listen-only works. |
| AV-03 nearby only | Yes | A tile for each person in your group, including those not in the call. |
| AV-04 mute | Yes | Others see "Muted" on your tile. |
| AV-05 volume by distance | Yes | Full beside you, a quarter less per tile, never below a quarter. |
| AV-06 enforced | Yes, see §5 | |
| AV-07 private areas | Yes | They are proximity groups already. |
| AV-08 simulcast | Partly | Simulcast, adaptive stream and dynacast are on. Video is captured at 360p in every group size. |
| AV-09 screen share | No | |
| AV-10 TURN | Configured, untested | See [infra](../../infra/README.md#voice-and-video). |

## 5. Choices made without the user

- **LiveKit, self-hosted**, as PRD 04 proposes. It is free and needs no account. Peer-to-peer mesh would need no extra service but stops working well past about five people, which PRD 04 rules out.
- **The speaker's browser enforces distance, through LiveKit.** LiveKit refuses a subscription the publisher has not allowed, so a modified client cannot listen to someone who has not put it in their group. PRD 04 suggested the server calling `UpdateSubscriptions`, which alone does not stop a client from subscribing itself. What this does not cover: a modified client can send its *own* audio to anyone (honest browsers ignore it, since they only subscribe to their group), and anyone who can open the space can see who is in the call.
- **One room per space** (PRD 04 §6), so walking between groups never reconnects.
- **Joining is a button.** Nobody's microphone opens just by entering a space.
- **Off unless configured** in production, so an existing deployment does not change. The page then shows no Join call button.

## 6. Acceptance criteria

- Two people in the call and next to each other receive each other's audio and video; after walking apart they stop receiving it.
- A client that subscribes to everything receives nothing from people who do not have it in their group.
- Across two different networks, through TURN. **Not tested**: it needs a real server.

## 7. Open questions

- Should the call reconnect by itself after you reload the page?
- Should the server also remove someone from the call when they leave the space? Today their token works until it expires, but they can receive nothing.
