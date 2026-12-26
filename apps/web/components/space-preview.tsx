"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api, type Space } from "@/lib/api/client";
import { floorColors } from "@/lib/floor";
import { parseDimensions } from "@/lib/world/grid";

const images = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(url: string) {
  const cached = images.get(url);
  if (cached) return cached;
  const loading = new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.crossOrigin = "anonymous"; // As in the world, or the cached copy is unusable there.
    image.src = url;
  });
  images.set(url, loading);
  return loading;
}

/** A small picture of the current layout, drawn from the same data as the world. */
export function SpacePreview({ id }: { id: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { data: space } = useQuery({
    queryKey: ["space", id],
    queryFn: () => api.space(id),
  });
  useEffect(() => {
    let current = true;
    if (space) void draw(space, canvas.current, () => current);
    return () => {
      current = false;
    };
  }, [space]);
  return (
    <canvas
      ref={canvas}
      aria-hidden
      className="block aspect-3/2 w-full bg-floor object-cover [image-rendering:pixelated]"
    />
  );
}

async function draw(
  space: Space,
  canvas: HTMLCanvasElement | null,
  isCurrent: () => boolean,
) {
  const { width, height } = parseDimensions(space.dimensions);
  const items = [...space.elements].sort(
    (a, b) =>
      Number(a.element.static) - Number(b.element.static) ||
      a.y + a.element.height - (b.y + b.element.height),
  );
  const urls = [...new Set(items.map((item) => item.element.imageUrl))];
  const loaded = new Map(
    await Promise.all(
      urls.map(async (url) => [url, await loadImage(url)] as const),
    ),
  );
  const context = canvas?.getContext("2d");
  if (!canvas || !context || !isCurrent()) return;
  const tile = Math.max(
    1,
    Math.min(16, Math.floor(1000 / Math.max(width, height))),
  );
  canvas.width = width * tile;
  canvas.height = height * tile;
  context.imageSmoothingEnabled = false;
  const colors = floorColors(space.elements.map((item) => item.element)).map(
    (n) => `#${n.toString(16)}`,
  );
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      context.fillStyle = colors[(x + y) % 2]!;
      context.fillRect(x * tile, y * tile, tile, tile);
    }
  }
  for (const { x, y, element } of items) {
    const image = loaded.get(element.imageUrl);
    if (image)
      context.drawImage(
        image,
        x * tile,
        y * tile,
        element.width * tile,
        element.height * tile,
      );
  }
}
