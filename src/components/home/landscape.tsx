import { useId } from "react";
import type { Scenery } from "./scene";

interface Variant {
  sun: { x: number; y: number; radius: number };
  hills: string;
  ridge: string;
  shore: number;
}

export const landscapes: Variant[] = [
  {
    sun: { x: 28, y: 30, radius: 9 },
    hills: "M0 56C16 40 26 38 40 50S66 34 78 38S94 48 100 44V100H0z",
    ridge: "M0 68C22 56 36 64 52 66S84 58 100 62V100H0z",
    shore: 72,
  },
  {
    sun: { x: 50, y: 48, radius: 16 },
    hills: "M0 48L20 34L36 50L52 40L70 56L86 38L100 48V100H0z",
    ridge: "M0 64L24 56L48 68L76 58L100 66V100H0z",
    shore: 74,
  },
  {
    sun: { x: 66, y: 32, radius: 12 },
    hills: "M0 60L30 26L46 44L58 34L84 58L100 50V100H0z",
    ridge: "M0 56C14 54 24 66 44 66S78 60 100 68V100H0z",
    shore: 70,
  },
  {
    sun: { x: 74, y: 22, radius: 7 },
    hills: "M0 44C24 40 30 58 52 58S82 44 100 40V100H0z",
    ridge: "M0 72C30 70 48 58 70 56S92 54 100 52V100H0z",
    shore: 78,
  },
];

export function Landscape({ variant, size, radius, colors, delay }: { variant: Variant; size: number; radius: number; colors: Record<Scenery, string>; delay: number }) {
  const clipId = useId();
  const { sun, hills, ridge, shore } = variant;
  const paint = (part: Scenery) => ({ fill: colors[part], transitionDelay: `${delay}ms` });
  const layer = "transition-[fill] duration-1000";
  return (
    <g transform={`scale(${size / 100})`}>
      <clipPath id={clipId}>
        <rect width={100} height={100} rx={(radius * 100) / size} />
      </clipPath>
      <g clipPath={`url(#${clipId})`}>
        <rect width={100} height={100} className={layer} style={paint("sky")} />
        <circle cx={sun.x} cy={sun.y} r={sun.radius} className={layer} style={paint("sun")} />
        <path d={hills} className={layer} style={paint("hills")} />
        <path d={ridge} className={layer} style={paint("ridge")} />
        <rect y={shore} width={100} height={100 - shore} className={layer} style={paint("water")} />
        {[0, 1, 2].map((ripple) => (
          <rect
            key={ripple}
            x={sun.x - sun.radius + ripple * 3}
            y={shore + 5 + ripple * 6}
            width={(sun.radius - ripple * 3) * 2}
            height={2}
            rx={1}
            className={layer}
            style={paint("sun")}
          />
        ))}
      </g>
    </g>
  );
}
