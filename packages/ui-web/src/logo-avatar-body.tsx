import { BUNNY_BODY_PATH, BUNNY_EAR_PATHS, logoAvatarPaint } from "@rakazo/core";
import { memo } from "react";

/**
 * FeeJ's bunny. Replaces the upstream mascot's body with a rabbit: two tall ears, a round
 * head, a plump body and small feet, in the same palette colour the identity resolves to,
 * with the same lighting so blink, gaze and task cues (which are drawn by LogoAvatar outside
 * this component at the original eye positions) keep working untouched.
 */
export const LogoAvatarBody = memo(function LogoAvatarBody({
  id,
  color,
  originalOrange,
}: {
  id: string;
  color: string;
  originalOrange: boolean;
}) {
  const paint = logoAvatarPaint(color, originalOrange);
  return (
    <g className="logo-avatar-art">
      <defs>
        <radialGradient id={`body-fill-${id}`} cx="0.5" cy="0.3" r="0.75">
          <stop stopColor={paint.base} />
          <stop offset="0.55" stopColor={paint.base} />
          <stop offset="1" stopColor={paint.edge} />
        </radialGradient>
        <radialGradient id={`head-fill-${id}`} cx="0.5" cy="0.35" r="0.7">
          <stop stopColor={paint.base} />
          <stop offset="0.6" stopColor={paint.base} />
          <stop offset="1" stopColor={paint.edge} />
        </radialGradient>
        <linearGradient id={`ear-fill-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={paint.edge} />
          <stop offset="0.35" stopColor={paint.base} />
          <stop offset="1" stopColor={paint.base} />
        </linearGradient>
        <radialGradient id={`crown-light-${id}`} cx="0.5" cy="0.5" r="0.5">
          <stop stopColor="white" stopOpacity="0.38" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`contact-shadow-${id}`} cx="0.5" cy="0.5" r="0.5">
          <stop stopColor={paint.contact} stopOpacity="0.55" />
          <stop offset="1" stopColor={paint.contact} stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Ears: tall, rounded, slightly splayed. */}
      <g>
        <path
          d={BUNNY_EAR_PATHS[0]}
          fill={`url(#ear-fill-${id})`}
          stroke={paint.shadow}
          strokeOpacity="0.35"
          strokeWidth="0.8"
        />
        <path
          d={BUNNY_EAR_PATHS[1]}
          fill={`url(#ear-fill-${id})`}
          stroke={paint.shadow}
          strokeOpacity="0.35"
          strokeWidth="0.8"
        />
        {/* Inner ears */}
        <path
          d="M31.5 40C25.5 28 25.5 12 30.5 11C35 10.5 36 25 36 40Z"
          fill={paint.light}
          opacity="0.9"
        />
        <path
          d="M68.5 40C74.5 28 74.5 12 69.5 11C65 10.5 64 25 64 40Z"
          fill={paint.light}
          opacity="0.9"
        />
      </g>

      {/* Body */}
      <path d={BUNNY_BODY_PATH} fill={`url(#body-fill-${id})`} />
      {/* Belly highlight */}
      <ellipse cx="50" cy="92" rx="16" ry="12" fill={paint.light} opacity="0.7" />
      {/* Feet */}
      <ellipse cx="34" cy="99" rx="9" ry="4.5" fill={paint.shadow} opacity="0.9" />
      <ellipse cx="66" cy="99" rx="9" ry="4.5" fill={paint.shadow} opacity="0.9" />

      {/* Head: wide circle that contains the eyes at (40.5,49) and (59.5,49) in this layer. */}
      <circle cx="50" cy="49" r="30" fill={`url(#head-fill-${id})`} />
      <ellipse cx="50" cy="36" rx="18" ry="9" fill={`url(#crown-light-${id})`} />

      {/* Cheeks */}
      <ellipse cx="29" cy="58" rx="6.5" ry="4" fill={paint.rim} opacity="0.85" />
      <ellipse cx="71" cy="58" rx="6.5" ry="4" fill={paint.rim} opacity="0.85" />

      {/* Nose + mouth */}
      <path d="M47 54H53L50 58Z" fill={paint.shadow} opacity="0.9" />
      <path
        d="M50 58V61M50 61C47 64 44 62 43 60M50 61C53 64 56 62 57 60"
        fill="none"
        stroke={paint.shadow}
        strokeOpacity="0.8"
        strokeWidth="1.2"
        strokeLinecap="round"
      />

      {/* Whiskers */}
      <g stroke={paint.shadow} strokeOpacity="0.5" strokeWidth="0.9" strokeLinecap="round">
        <path d="M22 52L9 49M22 56L10 57" />
        <path d="M78 52L91 49M78 56L90 57" />
      </g>

      {/* Ground shadow */}
      <ellipse cx="50" cy="100" rx="30" ry="3" fill={`url(#contact-shadow-${id})`} />
    </g>
  );
});
