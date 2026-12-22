import { expect, test } from "vitest";
import { splitLinks } from "../../lib/links";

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
