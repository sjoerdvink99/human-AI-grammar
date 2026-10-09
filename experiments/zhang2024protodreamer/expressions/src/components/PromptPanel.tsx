// Shows the outputs of tool_3 extract + tool_3 compose next to each other:
// color_masks*, local_prompts*, global_prompt → styled_prompt, control_weights.
import { useEffect, useRef } from "react";
import { CATEGORY_COLORS, CATEGORY_LABELS, rgbCss } from "../domain/materials";
import type { ColorMask, ControlWeights, LocalPrompt } from "../domain/types";
import { MASK_COLS, MASK_ROWS } from "../domain/types";

function MaskThumb({ mask }: { mask: ColorMask }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#1c1f26";
    ctx.fillRect(0, 0, MASK_COLS * 4, MASK_ROWS * 4);
    ctx.fillStyle = rgbCss(CATEGORY_COLORS[mask.category]);
    mask.grid.forEach((row, r) => [...row].forEach((v, c) => v === "1" && ctx.fillRect(c * 4, r * 4, 4, 4)));
  }, [mask]);
  return <canvas ref={ref} width={MASK_COLS * 4} height={MASK_ROWS * 4} className="mask-thumb" />;
}

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="bar-row">
      <span>{label}</span>
      <div className="bar"><div style={{ width: `${value * 100}%` }} /></div>
      <span className="num">{value.toFixed(2)}</span>
    </div>
  );
}

interface Props {
  globalPrompt: string;
  styledPrompt: string | null;
  localPrompts: LocalPrompt[];
  colorMasks: ColorMask[];
  controlWeights: ControlWeights | null;
}

export function PromptPanel({ globalPrompt, styledPrompt, localPrompts, colorMasks, controlWeights }: Props) {
  return (
    <div className="panel-body">
      <div className="prompt-box"><span className="tag">global_prompt</span>{globalPrompt}</div>
      {styledPrompt && <div className="prompt-box styled"><span className="tag">styled_prompt</span>{styledPrompt}</div>}
      <div className="region-list">
        {colorMasks.map((m) => {
          const lp = localPrompts.find((l) => l.category === m.category);
          return (
            <div key={m.category} className="region">
              <MaskThumb mask={m} />
              <div>
                <div className="region-title" style={{ color: rgbCss(CATEGORY_COLORS[m.category]) }}>
                  {CATEGORY_LABELS[m.category]} <span className="muted small">{(m.areaFraction * 100).toFixed(0)}% of site</span>
                </div>
                <div className="small">{lp?.text}</div>
                {controlWeights && <Bar label="weight" value={controlWeights.regions[m.category]} />}
              </div>
            </div>
          );
        })}
      </div>
      {controlWeights && (
        <div className="weights">
          <Bar label="layout control" value={controlWeights.layout} />
          <Bar label="style strength" value={controlWeights.style} />
        </div>
      )}
    </div>
  );
}
