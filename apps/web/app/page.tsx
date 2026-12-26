import { DemoRoom } from "@/components/demo-room";
import { ButtonLink } from "@/components/ui";

export default function Home() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl content-center gap-6 px-5 py-8">
      <div>
        <p className="font-display text-2xl font-semibold">Pixel Pals</p>
        <h1 className="mt-4 text-5xl sm:text-7xl">Walk up and say hello</h1>
      </div>
      <div className="grid items-end gap-6 md:grid-cols-[1fr_auto]">
        <p className="max-w-[52ch] text-lg">
          Pixel Pals is a small shared world for your team or your friends.
          Everyone has an avatar, and you talk to whoever is standing near you.
        </p>
        <div className="flex flex-wrap gap-2">
          <ButtonLink tone="primary" href="/signup">
            Create an account
          </ButtonLink>
          <ButtonLink href="/signin">Sign in</ButtonLink>
        </div>
      </div>
      <div className="grid gap-4">
        <DemoRoom />
        <p>
          Click or tap a tile to walk there, or click the room and use the arrow
          keys.
        </p>
      </div>
    </main>
  );
}
