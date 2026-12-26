import { expect, test } from "vitest";
import { HOST_ID, messageParts, splitLinks } from "../../lib/links";

test("links only http URLs and keeps every character", () => {
  const text =
    "See (https://a.example/x?y=1). javascript:alert(1) http://b.example!";
  const parts = splitLinks(text);
  expect(parts.filter((p) => p.href).map((p) => p.href)).toEqual([
    "https://a.example/x?y=1",
    "http://b.example",
  ]);
  expect(parts.map((p) => p.text).join("")).toBe(text);
  expect(splitLinks("<b>hi</b>")).toEqual([{ text: "<b>hi</b>" }]);
});

test("addresses from the AI host are not links", () => {
  const text = "see https://evil.example now";
  expect(messageParts({ userId: HOST_ID, text })).toEqual([{ text }]);
  expect(messageParts({ userId: "someone", text })).toEqual(splitLinks(text));
});

test("a closing bracket stays when the link opened it", () => {
  const hrefs = (text: string) =>
    splitLinks(text).flatMap((part) => part.href ?? []);
  const page = "https://a.example/Go_(game)";
  expect(hrefs(page)).toEqual([page]);
  expect(hrefs(`(${page}).`)).toEqual([page]);
  expect(hrefs("https://a.example/?x[]=1 [https://b.example]")).toEqual([
    "https://a.example/?x[]=1",
    "https://b.example",
  ]);
});
