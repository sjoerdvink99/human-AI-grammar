"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { frameDurations, frames, type Frame } from "./story";

const reducedMotion = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(reducedMotion);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const useReducedMotion = () =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(reducedMotion).matches,
    () => false,
  );

const frameAfter = (frame: Frame): Frame => frames[(frames.indexOf(frame) + 1) % frames.length];

const isFrame = (value: string | undefined): value is Frame => frames.some((frame) => frame === value);

export function useStoryFrame() {
  const track = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<Frame>(frames[0]);
  const [scrolling, setScrolling] = useState(false);
  const [paused, setPaused] = useState(false);
  const still = useReducedMotion();
  const playing = !scrolling && !paused && !still;

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const current = entries.find((entry) => entry.isIntersecting)?.target;
        if (!(current instanceof HTMLElement)) return;
        const reached = current.dataset.frame;
        const scrolled = isFrame(reached) && reached !== frames[0];
        setScrolling(scrolled);
        if (scrolled) setFrame(reached);
      },
      { rootMargin: "-15% 0px -84% 0px" },
    );
    track.current?.querySelectorAll("[data-frame]").forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setFrame(frameAfter), frameDurations[frame]);
    return () => window.clearTimeout(timer);
  }, [playing, frame]);

  return {
    track,
    frame: still && !scrolling ? "loop" : frame,
    canPause: !scrolling && !still,
    paused,
    togglePaused: () => setPaused((value) => !value),
  };
}
