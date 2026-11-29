"use client";

import { useLayoutEffect, useRef } from "react";

import { cn } from "@/lib/utils";

export interface SegmentOption<T extends string> {
  value: T;
  label: React.ReactNode;
  count?: number;
}

/**
 * Segmented control on an inset track; the active segment's surface slides between options.
 * Used for tabs (role="tab") and single-choice switches (role="radio"). The slide is plain CSS on a
 * measured indicator, so no animation library ships with it.
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  kind = "radio",
  mono = false,
  scrollable = false,
  className,
}: {
  value: T;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
  label: string;
  kind?: "radio" | "tab";
  mono?: boolean;
  /** Keep all options on one horizontally scrollable row on narrow screens instead of clipping. */
  scrollable?: boolean;
  className?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  useLayoutEffect(() => {
    const root = track.current;
    const pill = indicator.current;
    if (!root || !pill) return;
    const place = () => {
      const active = root.querySelector<HTMLElement>('[data-active="true"]');
      if (!active) return;
      // The first placement jumps into position; later ones slide.
      pill.style.transitionDuration = placed.current ? "" : "0ms";
      pill.style.transform = `translateX(${active.offsetLeft}px)`;
      pill.style.width = `${active.offsetWidth}px`;
      pill.style.opacity = "1";
      placed.current = true;
    };
    place();
    if (scrollable && placed.current) {
      const active = root.querySelector<HTMLElement>('[data-active="true"]');
      if (active && root.scrollWidth > root.clientWidth) {
        active.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }
    const observer = new ResizeObserver(place);
    observer.observe(root);
    return () => observer.disconnect();
  }, [value, options.length, scrollable]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!options.length) return;
    const idx = options.findIndex((o) => o.value === value);
    let nextIdx = -1;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % options.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + options.length) % options.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = options.length - 1;
    if (nextIdx >= 0) {
      event.preventDefault();
      const next = options[nextIdx];
      onChange(next.value);
      const buttons = track.current?.querySelectorAll<HTMLButtonElement>("button");
      buttons?.[nextIdx]?.focus();
    }
  };

  return (
    <div
      ref={track}
      role={kind === "tab" ? "tablist" : "radiogroup"}
      aria-label={label}
      onKeyDown={handleKeyDown}
      className={cn(
        "relative flex rounded-full bg-space p-[3px]",
        scrollable && "tablist-scroll-fade max-w-full overflow-x-auto scrollbar-none [scroll-snap-type:inline_proximity]",
        className,
      )}
    >
      <span
        ref={indicator}
        aria-hidden
        className="pointer-events-none absolute bottom-[3px] left-0 top-[3px] rounded-full bg-surface-3 opacity-0 transition-[transform,width] duration-300 ease-out-expo motion-reduce:transition-none"
      />
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role={kind}
            tabIndex={active ? 0 : -1}
            data-active={active}
            aria-selected={kind === "tab" ? active : undefined}
            aria-checked={kind === "radio" ? active : undefined}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative flex items-baseline justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-[5px] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-cyan-400",
              scrollable ? "shrink-0 [scroll-snap-align:start]" : "flex-1",
              mono ? "font-mono text-[11px] tabular" : "text-[12.5px]",
              active ? "text-ink" : "text-ink-3 hover:text-ink-2",
            )}
          >
            {option.label}
            {option.count !== undefined ? (
              <span className={cn("font-mono text-[10.5px] tabular", active ? "text-ink-3" : "text-ink-4")}>{option.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
