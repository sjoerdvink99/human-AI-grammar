import type { ReactNode } from "react";
import { formatType, type NotationLine } from "@/domain/grammar/formatter";
import type { ActorKind } from "@/domain/grammar/types";
import { cx } from "@/lib/cx";
import { Landscape, landscapes } from "./landscape";
import {
  imageSize,
  isVisible,
  lineX,
  lineY,
  moodOf,
  palettes,
  placementOf,
  scenery,
  selectedTile,
  tileSize,
  tileX,
  viewBox,
  type Mood,
  type Placement,
  type SceneObject,
} from "./scene";
import { hasReached, storyLines, storyProcess, type Frame } from "./story";

const strokes: Record<ActorKind, string> = { human: "stroke-human", model: "stroke-model", tool: "stroke-tool" };
const fills: Record<ActorKind, string> = { human: "fill-human", model: "fill-model", tool: "fill-tool" };

const motion = "ease-[cubic-bezier(0.22,1,0.36,1)]";

const representations = Object.fromEntries(storyProcess.states.flatMap((state) => state.representations.map((item) => [item.id, item])));

interface Connection {
  transform: number;
  frame: Frame;
  path: string;
  tip: Placement & { angle: number };
  label: { x: number; y: number; angle?: number; anchor?: "start" | "middle" };
}

const connections: Connection[] = [
  { transform: 0, frame: "transformation", path: "M240 78V124", tip: { x: 240, y: 130, scale: 1, angle: 90 }, label: { x: 252, y: 105 } },
  { transform: 1, frame: "actors", path: "M285 240C285 276 138 256 138 292", tip: { x: 138, y: 298, scale: 1, angle: 90 }, label: { x: 262, y: 277 } },
  { transform: 2, frame: "state", path: "M206 404H286", tip: { x: 292, y: 404, scale: 1, angle: 0 }, label: { x: 249, y: 392, anchor: "middle" } },
  {
    transform: 3,
    frame: "loop",
    path: "M422 404H438A16 16 0 0 0 454 388V68A16 16 0 0 0 438 52H402",
    tip: { x: 396, y: 52, scale: 1, angle: 180 },
    label: { x: 470, y: 228, angle: -90, anchor: "middle" },
  },
];

const transformOf = ({ x, y, scale }: Placement) => `translate(${x}px, ${y}px) scale(${scale})`;

function Arrow({ connection: { transform, frame: start, path, tip, label }, frame }: { connection: Connection; frame: Frame }) {
  const { actor, operation } = storyProcess.transforms[transform];
  const drawn = hasReached(frame, start) && frame !== "expression";
  const settle = drawn ? "delay-500 duration-300" : "duration-200";
  return (
    <g>
      <path
        d={path}
        pathLength={1}
        fill="none"
        strokeWidth={1.75}
        strokeDasharray="1 1"
        strokeDashoffset={drawn ? 0 : 1}
        className={cx("transition-[stroke-dashoffset,opacity]", motion, strokes[actor], drawn ? "duration-900" : "opacity-0 duration-200")}
      />
      <g transform={`translate(${tip.x} ${tip.y}) rotate(${tip.angle})`}>
        <path d="M0 0L-9 -4.5V4.5z" className={cx("transition-opacity", settle, fills[actor], !drawn && "opacity-0")} />
      </g>
      <text
        transform={`translate(${label.x} ${label.y}) rotate(${label.angle ?? 0})`}
        textAnchor={label.anchor ?? "start"}
        className={cx("font-mono text-[12px] font-medium transition-opacity", settle, fills[actor], !drawn && "opacity-0")}
      >
        {actor} {operation}
      </text>
    </g>
  );
}

function Label({ id, x, y, stacked = false, visible }: { id: string; x: number; y: number; stacked?: boolean; visible: boolean }) {
  const type = formatType(representations[id]);
  return (
    <text x={x} y={y} textAnchor="middle" className={cx("font-mono text-[12px] transition-opacity duration-500", !visible && "opacity-0")}>
      <tspan className="fill-ink font-medium">{stacked ? id : `${id}: `}</tspan>
      <tspan {...(stacked && { x, dy: 14 })} className="fill-muted">
        {type}
      </tspan>
    </text>
  );
}

function Placed({ object, frame, children }: { object: SceneObject; frame: Frame; children: ReactNode }) {
  return (
    <g
      className={cx("transition-[transform,opacity] duration-1000", motion, !isVisible(object, frame) && "opacity-0")}
      style={{ transform: transformOf(placementOf(object, frame)) }}
    >
      {children}
    </g>
  );
}

function PromptCard({ mood }: { mood: Mood }) {
  const word = (value: Mood) => (
    <tspan className={cx("transition-[fill-opacity] duration-500", mood === value ? "[fill-opacity:1]" : "[fill-opacity:0]")}>{value}</tspan>
  );
  return (
    <>
      <rect x={-150} y={-24} width={300} height={48} rx={12} strokeWidth={1.25} className="fill-white stroke-line-strong" />
      <text x={-130} y={5} className="fill-ink text-[15px]">
        A quiet lake at {word("dawn")}
      </text>
      <text x={-130} y={5} className="fill-human text-[15px] font-medium">
        <tspan className="[fill-opacity:0]">A quiet lake at </tspan>
        {word("night")}
      </text>
      <circle cx={126} r={11} className="fill-ink" />
      <path d="M126 4.5V-4.5M122 -0.5L126 -4.5L130 -0.5" fill="none" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className="stroke-white" />
    </>
  );
}

function ImageTiles({ frame }: { frame: Frame }) {
  const shown = isVisible("images", frame);
  const chosen = hasReached(frame, "actors") && frame !== "expression";
  return landscapes.map((variant, index) => (
    <g key={index} transform={`translate(${tileX(index)} ${-tileSize / 2})`}>
      <g
        className={cx("origin-center transition-[transform,opacity] duration-700 [transform-box:fill-box]", motion)}
        style={{
          transform: shown ? "none" : "translateY(-16px) scale(0.8)",
          opacity: shown ? (chosen && index !== selectedTile ? 0.35 : 1) : 0,
          transitionDelay: frame === "transformation" ? `${500 + index * 110}ms` : "0ms",
        }}
      >
        <Landscape variant={variant} size={tileSize} radius={10} colors={palettes[moodOf(frame)]} delay={900 + index * 90} />
      </g>
      <rect
        x={-4}
        y={-4}
        width={tileSize + 8}
        height={tileSize + 8}
        rx={13}
        fill="none"
        strokeWidth={2}
        className={cx("stroke-human transition-opacity duration-300", !(chosen && index === selectedTile) && "opacity-0")}
      />
    </g>
  ));
}

function PaletteCard({ mood }: { mood: Mood }) {
  return (
    <>
      <rect x={-52} y={-60} width={104} height={120} rx={12} strokeWidth={1.25} className="fill-white stroke-line-strong" />
      {scenery.map((part, index) => (
        <g key={part} transform={`translate(-40 ${-44 + index * 22})`}>
          <rect y={-7} width={14} height={14} rx={4} className="transition-[fill] duration-1000" style={{ fill: palettes[mood][part], transitionDelay: "1700ms" }} />
          <text x={22} y={4} className="fill-muted font-mono text-[11px]">
            {part}
          </text>
        </g>
      ))}
    </>
  );
}

function Placeholders({ visible }: { visible: boolean }) {
  const images = placementOf("images", "transformation");
  const image = placementOf("image", "actors");
  const palette = placementOf("palette", "state");
  return (
    <g className={cx("fill-wash transition-opacity duration-500", !visible && "opacity-0")}>
      {landscapes.map((_, index) => (
        <rect key={index} x={images.x + tileX(index)} y={images.y - tileSize / 2} width={tileSize} height={tileSize} rx={10} />
      ))}
      <rect x={image.x - imageSize / 2} y={image.y - imageSize / 2} width={imageSize} height={imageSize} rx={12} />
      <rect x={palette.x - 52} y={palette.y - 60} width={104} height={120} rx={12} />
    </g>
  );
}

const cursorPositions: Record<Frame, Placement> = {
  representation: { x: 420, y: 300, scale: 1 },
  transformation: { x: 420, y: 300, scale: 1 },
  actors: { x: 304, y: 208, scale: 1 },
  state: { x: 304, y: 208, scale: 1 },
  loop: { x: 256, y: 58, scale: 1 },
  expression: { x: 256, y: 58, scale: 1 },
};

function Cursor({ frame }: { frame: Frame }) {
  const visible = frame === "actors" || frame === "loop";
  return (
    <g className={cx("transition-[transform,opacity] duration-700", motion, !visible && "opacity-0")} style={{ transform: transformOf(cursorPositions[frame]) }}>
      <path d="M0 0L5.5 17L9 9.5L16.5 6z" strokeWidth={1.75} strokeLinejoin="round" className="fill-human stroke-white" />
    </g>
  );
}

function Line({ line, index, visible }: { line: NotationLine; index: number; visible: boolean }) {
  return (
    <g
      className={cx("font-mono text-[13px] transition-[transform,opacity] duration-600", motion, !visible && "opacity-0")}
      style={{ transform: visible ? "none" : "translateX(14px)", transitionDelay: visible ? `${350 + index * 90}ms` : "0ms" }}
    >
      {index > 0 && (
        <text x={lineX - 20} y={lineY(index) + 4} className="fill-faint">
          →
        </text>
      )}
      <text x={lineX} y={lineY(index) + 4} className={line.actor ? cx(fills[line.actor], "font-medium") : "fill-ink"}>
        {line.text}
      </text>
    </g>
  );
}

export function Stage({ frame }: { frame: Frame }) {
  const mood = moodOf(frame);
  const pictured = frame !== "expression";
  const grouped = pictured && hasReached(frame, "state");
  return (
    <svg
      viewBox={`0 0 ${viewBox.width} ${viewBox.height}`}
      role="img"
      aria-label="A prompt becomes four generated images, a person selects one, a tool extracts its colors, and the person changes the prompt to start again. The pictures then turn into the matching grammar expression."
      className="size-full"
    >
      <rect x={60} y={304} width={360} height={178} rx={18} className={cx("fill-wash transition-opacity duration-700", !grouped && "opacity-0")} />
      <Placeholders visible={pictured && !grouped} />
      {connections.map((connection) => (
        <Arrow key={connection.transform} connection={connection} frame={frame} />
      ))}
      <Label id="prompt_1" x={240} y={16} visible={pictured} />
      <Label id="images_1" x={240} y={147} visible={pictured && isVisible("images", frame)} />
      <Label id="image_1" x={138} y={320} stacked visible={pictured && isVisible("image", frame)} />
      <Label id="palette_1" x={336} y={320} stacked visible={grouped} />
      <Placed object="prompt" frame={frame}>
        <PromptCard mood={mood} />
      </Placed>
      <Placed object="images" frame={frame}>
        <ImageTiles frame={frame} />
      </Placed>
      <Placed object="palette" frame={frame}>
        <PaletteCard mood={mood} />
      </Placed>
      <Placed object="image" frame={frame}>
        <g transform={`translate(${-imageSize / 2} ${-imageSize / 2})`}>
          <Landscape variant={landscapes[selectedTile]} size={imageSize} radius={12} colors={palettes[mood]} delay={1400} />
        </g>
      </Placed>
      {storyLines.map((line, index) => (
        <Line key={index} line={line} index={index} visible={!pictured} />
      ))}
      <Cursor frame={frame} />
    </svg>
  );
}
