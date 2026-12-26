/** Splits text into plain parts and http(s) links, leaving trailing punctuation outside. */
export function splitLinks(text: string): { text: string; href?: string }[] {
  const parts: { text: string; href?: string }[] = [];
  let end = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    const url = trimUrl(match[0]);
    if (!URL.canParse(url)) continue;
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    parts.push({ text: url, href: url });
    end = match.index + url.length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}

/** Drops trailing punctuation, and a closing bracket only when the link did not open one. */
function trimUrl(url: string): string {
  for (;;) {
    const last = url.at(-1)!;
    const open = { ")": "(", "]": "[" }[last];
    const loose = open
      ? url.split(last).length > url.split(open).length
      : ".,;:!?'\"".includes(last);
    if (!loose) return url;
    url = url.slice(0, -1);
  }
}
