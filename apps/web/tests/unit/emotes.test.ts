import { expect, test } from "vitest";
import { emoteForKey, emoteName } from "../../lib/world/emotes";

test("number keys 1 to 6 pick a reaction", () => {
  expect(emoteForKey("Digit1")).toBe("👋");
  expect(emoteForKey("Digit6")).toBe("🤔");
  for (const code of ["Digit0", "Digit7", "KeyW", "Numpad1"])
    expect(emoteForKey(code)).toBeUndefined();
  expect(emoteName("🎉")).toBe("Celebrate");
});
