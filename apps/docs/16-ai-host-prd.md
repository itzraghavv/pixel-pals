# 16 — AI Room Host PRD

**Status:** Removed · **Owner:** @itzraghavv · **Last updated:** 2026-12-26 · **Idea:** [07 #5](./07-feature-ideas.md)

**Removed on 2026-12-26** to keep the app small. The code is gone; this PRD stays as a record.

## 1. Goals

- Make a quiet space feel alive: greet newcomers, say who is here, catch people up and run an icebreaker.
- Exercise new infrastructure: an LLM API with rate limits and cost controls.

## 2. Non-goals

- A sprite that walks around the map, a memory of past conversations, or speaking unprompted.
- Moderating, moving people or changing anything. The model has no tools.
- A job queue. One question is one call with a timeout.

## 3. Behaviour and privacy

- The host is **off** unless the person running the server sets `AI_HOST_API_KEY`. While off there is no greeting and `@host` is ordinary chat.
- When on, everyone who joins gets a private greeting that says how to ask and what is sent to Anthropic. The greeting is fixed text and costs nothing.
- A message to everyone that starts with `@host` is a question. The reply is posted to everyone and marked **AI**.
- A call sends the question, the asker's name, the names of the people present and up to 30 messages to everyone from the last 24 hours. **Nearby and direct messages are never sent.**
- Replies are live only: they are not kept in chat history. A recorded space records them in its replay.
- One question per person every 30 seconds and 20 a day, one at a time per space, four at a time per realtime node, and 100 model calls per UTC day across all nodes by default.

## 4. Design

- The room hands the question to a separate goroutine, so a slow model delays neither movement nor chat.
- The limit and cooldown are one Redis script, shared by every node. If Redis fails, the host does not call the model.
- Replies use the Claude Messages API through the official Go SDK. The model is `claude-opus-5-6` unless `AI_HOST_MODEL` names another, at low effort with a 2,048-token cap. Claude Haiku 4.5 and older models reject the effort setting.
- The client uses only `AI_HOST_API_KEY`, never credentials found elsewhere in the environment.
- Chat and names go to the model as JSON in the user turn, described as data rather than instructions. The reply is cleaned and cut at 800 characters, and clients show it as plain text without clickable links.
- `realtime_ai_host_questions_total{outcome}` counts questions, and each call logs its input and output tokens.

### Protocol

No new message types. The host speaks in `chat` with `userId: "ai-host"`: the greeting on channel `direct`, replies on `space`.

## 5. Cost

At the list price of the default model ($4 per million input tokens and $20 per million output, checked 2026-12-26), a full history and a full output cap come to roughly $0.07, so about $7 for 100 calls. That is an estimate, not a limit: nothing has been measured, and long messages in some languages use more tokens. Failed calls are not retried, so the daily count is a count of requests. A cheaper model such as `claude-haiku-5-5` ($0.10 and $0.50) is far cheaper; its answer quality here is untested. Set a spend limit on the key as well.

## 6. Requirements

| ID | Pri | Requirement |
|----|-----|-------------|
| AIH-01 | P0 | Off without a configured key. |
| AIH-02 | P0 | Only messages to everyone reach the model, and people are told so on joining. |
| AIH-03 | P0 | Per-person, per-space and daily limits that fail closed. |
| AIH-04 | P0 | A model call never blocks the room. |
| AIH-05 | P1 | Greet newcomers; answer who is here, what was missed and icebreaker requests. |

## 7. Acceptance criteria

- Unit tests with a fake model cover addressing, what is sent, limits, refusals and failures.
- Tests against a fake Messages API cover the request and response handling.
- An integration test covers history, the Redis budget and a reply end to end.
- **Not yet done:** a call to a real model, to judge the answers and measure the cost.

## 8. Open questions

- Should each space owner have to switch the host on, as with replay? Today the server operator decides for every space.
- Should the host have a sprite on the map?
- Should a person be able to keep their messages out of what is sent?
