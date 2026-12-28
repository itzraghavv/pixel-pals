/** The server accepts exactly these (apps/backend/internal/realtime/emote.go). Keys 1–6 send them. */
export const EMOTES = [
  { emoji: "👋", name: "Wave" },
  { emoji: "👍", name: "Thumbs up" },
  { emoji: "❤️", name: "Love" },
  { emoji: "😂", name: "Laugh" },
  { emoji: "🎉", name: "Celebrate" },
  { emoji: "🤔", name: "Thinking" },
] as const;

export type Emote = (typeof EMOTES)[number]["emoji"];

/** How long a reaction stays above its sender. */
export const EMOTE_MS = 3000;

export const emoteName = (emoji: string) =>
  EMOTES.find((emote) => emote.emoji === emoji)?.name ?? emoji;

export const emoteForKey = (code: string): Emote | undefined =>
  code.startsWith("Digit")
    ? EMOTES[Number(code.slice(5)) - 1]?.emoji
    : undefined;
