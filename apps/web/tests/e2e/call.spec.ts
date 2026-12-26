import { expect, type Page } from "@playwright/test";
import type * as LiveKit from "livekit-client";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import {
  createSpace,
  inviteLink,
  newPerson,
  person,
  tileOf,
  test,
} from "./helpers";

test.use({
  permissions: ["camera", "microphone"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

test.skip(!process.env.E2E_CALLS, "Needs LiveKit; set E2E_CALLS=1 with it on");

const tile = (page: Page, username: string) =>
  page.locator(`li[data-call="${username}"]`);
/** A video that has decoded frames is really arriving. */
const playing = (page: Page, username: string) =>
  expect
    .poll(() =>
      tile(page, username)
        .locator("video")
        .evaluate((v: HTMLVideoElement) => v.videoWidth)
        .catch(() => 0),
    )
    .toBeGreaterThan(0);

/** Remembers each connection the page opens, so that received sound can be measured. */
async function watchSound(page: Page) {
  await page.addInitScript(() => {
    const all: RTCPeerConnection[] = [];
    Object.assign(window, { connections: all });
    const Native = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Native {
      constructor(config?: RTCConfiguration) {
        super(config);
        all.push(this);
      }
    };
  });
}

/** Sound packets that arrive in the next two seconds. */
const soundArriving = (page: Page) =>
  page.evaluate(async () => {
    const { connections } = window as unknown as {
      connections: RTCPeerConnection[];
    };
    const received = async () => {
      let packets = 0;
      for (const connection of connections)
        for (const report of (await connection.getStats()).values())
          if (report.type === "inbound-rtp" && report.kind === "audio")
            packets += report.packetsReceived;
      return packets;
    };
    const before = await received();
    await new Promise((done) => setTimeout(done, 2000));
    return (await received()) - before;
  });

async function joinCall(page: Page) {
  await page.getByRole("button", { name: "Join call" }).click();
  await page.getByLabel("Use camera").check();
  await expect(page.getByLabel("Camera preview")).toBeVisible();
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mute" })).toBeVisible();
}

/** Walks as far as the room allows, away from or back towards a column. */
async function walk(page: Page, key: string, steps: number) {
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press(key);
    await page.waitForTimeout(200);
  }
}

/**
 * Connects with a valid token but takes everything it is offered, ignoring who
 * is nearby, and returns how many tracks it could receive.
 */
async function eavesdrop(page: Page, url: string, token: string) {
  const path = createRequire(import.meta.url).resolve("livekit-client");
  await page.addScriptTag({
    content: await readFile(path.replace(/esm\.mjs$/, "umd.js"), "utf8"),
  });
  return page.evaluate(
    async ({ url, token }) => {
      const { Room } = (window as unknown as { LivekitClient: typeof LiveKit })
        .LivekitClient;
      const room = new Room();
      await room.connect(location.origin.replace(/^http/, "ws") + url, token, {
        autoSubscribe: true,
      });
      for (const p of room.remoteParticipants.values())
        for (const t of p.trackPublications.values()) t.setSubscribed(true);
      await new Promise((done) => setTimeout(done, 3000));
      const found = [...room.remoteParticipants.values()].flatMap((p) => [
        ...p.trackPublications.values(),
      ]);
      const counts = {
        published: found.length,
        received: found.filter((t) => t.track).length,
      };
      await room.disconnect();
      return counts;
    },
    { url, token },
  );
}

test("people hear and see each other only while nearby", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const ada = await newPerson(browser, "ada");
  const url = await createSpace(ada.page, "Call room", "Blank");
  const link = await inviteLink(ada.page, "Call room");
  await watchSound(ada.page);
  await ada.page.goto(url);
  const bob = await newPerson(browser, "bob", new URL(link).pathname);
  await bob.page.getByRole("button", { name: "Join space" }).click();
  await expect(person(ada.page, bob.username)).toBeVisible();

  // Spawns are random, so put both against the same corner.
  await walk(ada.page, "ArrowLeft", 24);
  await walk(ada.page, "ArrowUp", 24);
  await walk(bob.page, "ArrowLeft", 24);
  await walk(bob.page, "ArrowUp", 24);
  await expect
    .poll(async () => String(await tileOf(ada.page, bob.username)))
    .toBe(String(await tileOf(ada.page, ada.username)));

  await joinCall(ada.page);
  await expect(tile(ada.page, bob.username)).toContainText("Not in the call");
  await joinCall(bob.page);
  await playing(ada.page, bob.username);
  await playing(bob.page, ada.username);
  expect(await soundArriving(ada.page)).toBeGreaterThan(0);
  await expect(
    ada.page.getByRole("button", { name: "Turn sound on" }),
  ).toHaveCount(0);

  await ada.page.screenshot({ path: "/tmp/call.png" });
  await ada.page.setViewportSize({ width: 390, height: 844 });
  await ada.page.screenshot({ path: "/tmp/call-phone.png" });
  await ada.page.setViewportSize({ width: 1280, height: 720 });
  await ada.page.getByRole("button", { name: "Mute" }).click();
  await expect(tile(bob.page, ada.username)).toContainText("Muted");
  await ada.page.getByRole("button", { name: "Unmute" }).click();
  await expect(tile(bob.page, ada.username)).not.toContainText("Muted");

  await walk(bob.page, "ArrowRight", 8);
  await expect(tile(ada.page, bob.username)).toHaveCount(0);
  await expect(tile(bob.page, ada.username)).toHaveCount(0);
  await expect.poll(() => soundArriving(ada.page)).toBeLessThanOrEqual(0);

  await walk(bob.page, "ArrowLeft", 8);
  await playing(ada.page, bob.username);
  await playing(bob.page, ada.username);

  // Someone else in the space takes a real token and ignores the client's rules.
  const eve = await newPerson(browser, "eve", new URL(link).pathname);
  await eve.page.getByRole("button", { name: "Join space" }).click();
  await expect(person(eve.page, ada.username)).toBeVisible();
  await walk(eve.page, "ArrowDown", 24);
  await walk(eve.page, "ArrowRight", 24);
  const issued = eve.page.waitForResponse(/av-token$/);
  await joinCall(eve.page);
  const { url: signal, token } = await (await issued).json();
  await eve.page.getByRole("button", { name: "Leave call" }).click();
  expect(await eavesdrop(eve.page, signal, token)).toEqual({
    published: 4,
    received: 0,
  });
  // The same script does receive once the others' groups include this user.
  await walk(eve.page, "ArrowLeft", 24);
  await walk(eve.page, "ArrowUp", 24);
  await expect(tile(ada.page, eve.username)).toBeVisible();
  expect(await eavesdrop(eve.page, signal, token)).toEqual({
    published: 4,
    received: 4,
  });
  // Walking away takes the permission back.
  await walk(eve.page, "ArrowRight", 24);
  await expect(tile(ada.page, eve.username)).toHaveCount(0);
  expect(await eavesdrop(eve.page, signal, token)).toEqual({
    published: 4,
    received: 0,
  });

  await ada.page.getByRole("button", { name: "Leave call" }).click();
  await expect(tile(bob.page, ada.username)).toContainText("Not in the call");
});
