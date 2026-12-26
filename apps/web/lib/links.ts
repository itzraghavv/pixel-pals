/** The AI room host. People have UUIDs, so nobody can take this ID. */
export const HOST_ID = "ai-host";

type Part = { text: string; href?: string };

/** The AI host can be talked into repeating an address, so its links stay plain text. */
export function messageParts(message: {
  userId: string;
  text: string;
}): Part[] {
  return message.userId === HOST_ID
    ? [{ text: message.text }]
    : splitLinks(message.text);
}

/** Splits text into plain parts and http(s) links, leaving trailing punctuation outside. */
export function splitLinks(text: string): Part[] {
  const parts: Part[] = [];
  let end = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    const url = match[0].replace(/[.,;:!?'")\]]+$/, "");
    if (!URL.canParse(url)) continue;
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    parts.push({ text: url, href: url });
    end = match.index + url.length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}
