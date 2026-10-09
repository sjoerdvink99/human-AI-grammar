"use client";

import { Pause, Play } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { Stage } from "./stage";
import { frames } from "./story";
import { useStoryFrame } from "./use-story-frame";

export function StoryScroll({ children }: { children: ReactNode }) {
  const { track, frame, canPause, paused, togglePaused } = useStoryFrame();
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,32rem)_minmax(0,1fr)] lg:gap-x-16">
      <div className="top-23 flex flex-col justify-center py-10 lg:col-start-1 lg:row-start-1 lg:min-h-[calc(100svh-7.75rem)] lg:self-start lg:py-0 lg:[@media(min-height:40rem)]:sticky">
        {children}
      </div>

      <div ref={track} className="relative h-[calc(350svh-7.75rem)] lg:col-start-2 lg:row-start-1">
        <div aria-hidden className="absolute inset-0 flex flex-col">
          {frames.map((step) => (
            <div key={step} data-frame={step} className="h-[45svh] shrink-0 first:h-[25svh] last:h-auto last:grow" />
          ))}
        </div>

        <div className="sticky top-23 isolate flex h-[calc(100svh-7.75rem)] flex-col items-center py-4 will-change-transform">
          <div className="min-h-0 w-full max-w-[600px] flex-1">
            <Stage frame={frame} />
          </div>
          <div className="flex h-8 shrink-0 items-center gap-1.5">
            {frames.map((step) => (
              <span
                key={step}
                className={cx("h-1 rounded-full transition-[width,background-color] duration-300", step === frame ? "w-6 bg-ink" : "w-2 bg-line-strong")}
              />
            ))}
            <button
              type="button"
              onClick={togglePaused}
              aria-label={paused ? "Play animation" : "Pause animation"}
              className={cx("ml-1 inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-wash hover:text-ink", !canPause && "invisible")}
            >
              {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
