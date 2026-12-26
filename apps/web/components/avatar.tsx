"use client";

import { useState } from "react";
import { isSheetSize } from "@/lib/sheet";

/** Shows the front-facing frame of a walk sheet, or the whole image when it is not a sheet. */
export function AvatarImage({
  url,
  size = 32,
  className = "",
}: {
  url: string;
  size?: number;
  className?: string;
}) {
  const [sheet, setSheet] = useState(false);
  const box = { width: size, height: size * 1.5 };
  if (!url)
    return (
      <span aria-hidden className={`block bg-pond ${className}`} style={box} />
    );
  return (
    <span
      aria-hidden
      className={`relative block shrink-0 overflow-hidden ${className}`}
      style={box}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- pixel art must not be resampled */}
      <img
        crossOrigin="anonymous" // The map asks for the same picture this way.
        src={url}
        alt=""
        ref={(image) => {
          if (image?.complete && image.naturalWidth)
            setSheet(isSheetSize(image.naturalWidth, image.naturalHeight));
        }}
        onLoad={(event) =>
          setSheet(
            isSheetSize(
              event.currentTarget.naturalWidth,
              event.currentTarget.naturalHeight,
            ),
          )
        }
        className={
          sheet ? "absolute top-0 max-w-none" : "size-full object-contain"
        }
        style={
          sheet ? { width: size * 3, height: size * 6, left: -size } : undefined
        }
      />
    </span>
  );
}
