type Size = { width: number; height: number };

/** The largest picture of the map that fits the box, keeping its shape. */
export function fitMinimap(map: Size, box: Size) {
  const scale = Math.min(box.width / map.width, box.height / map.height);
  // A very long, thin map still needs something to see.
  return {
    width: Math.max(8, Math.round(map.width * scale)),
    height: Math.max(8, Math.round(map.height * scale)),
  };
}
