import { BOT_COLOR_LIST } from "@rakazo/contracts";
import { useState } from "react";
import { LogoAvatar } from "./logo-avatar.js";

export function BrandMark({ size = 74, src }: { size?: number; src?: string }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className="object-contain"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <LogoAvatar
      identity="FeeJ"
      avatarValue={BOT_COLOR_LIST.find(({ id }) => id === "blue")?.hex}
      size={size}
      motion={false}
    />
  );
}
