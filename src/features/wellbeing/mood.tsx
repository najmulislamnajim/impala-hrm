"use client";

import { useState } from "react";
import { Panel } from "@/components/kit/page";
import { api } from "@/lib/api";
import { cn } from "@/lib/format";

export const MOODS = ["Rough", "Low", "Okay", "Good", "Great"];
const Fill = ["#ffdfe2", "#ffe6d3", "#fff3ba", "#d3fbf2", "#d9f2ff"];
const MOUTH = ["M8 17q4-4 8 0", "M8.5 16.2q3.5-2 7 0", "M8.5 15.5h7", "M8.5 15q3.5 2.6 7 0", "M7.5 14q4.500 5.500 9 0"];
export const MoodFace = ({ mood, className }: { mood: number; className?: string }) => (
  <svg viewBox="0 0 24 24" className={cn("size-9", className)} aria-hidden>
    <circle cx="12" cy="12" r="11" fill={Fill[mood - 1]} />
    <circle cx="8.600" cy="10" r="1.200" fill="#09090b" />
    <circle cx="15.400" cy="10" r="1.200" fill="#09090b" />
    <path d={MOUTH[mood - 1]} fill="none" stroke="#09090b" strokeWidth="1.500" strokeLinecap="round" />
  </svg>
);
type Day = { mood: number; productivity: number; note?: string } | null;
const FOCUS = ["Stuck", "Slow", "Steady", "Focused", "On fire"];
/** Saves once both questions have an answer. Later changes save at once. */
export function MoodPick({ value }: { value: Day }) {
  const save = api.wellbeing.checkIn.useMutation({ meta: { quiet: true } });
  const [pick, setPick] = useState({ mood: value?.mood ?? 0, productivity: value?.productivity ?? 0 });
  const set = (p: Partial<typeof pick>) => {
    const next = { ...pick, ...p };
    setPick(next);
    if (next.mood && next.productivity) save.mutate({ ...next, note: value?.note ?? "" });
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-between gap-1" role="radiogroup" aria-label="Your mood today">
        {MOODS.map((name, i) => (
          <button key={name} type="button" role="radio" aria-checked={pick.mood === i + 1} onClick={() => set({ mood: i + 1 })} className={cn("flex flex-1 flex-col items-center gap-1 rounded-xl py-2 text-xs transition hover:bg-secondary", pick.mood === i + 1 && "bg-lavender font-semibold text-lavender-ink")}>
            <MoodFace mood={i + 1} />
            {name}
          </button>
        ))}
      </div>
      <div className="flex gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label="Your work today">
        {FOCUS.map((name, i) => <button key={name} type="button" role="radio" aria-checked={pick.productivity === i + 1} onClick={() => set({ productivity: i + 1 })} className={cn("flex-1 rounded-lg py-1 text-[11px] text-muted-foreground transition hover:text-foreground", pick.productivity === i + 1 && "bg-card font-semibold text-foreground shadow-sm")}>{name}</button>)}
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">{save.isError ? "Not saved. Please try again." : value || save.isSuccess ? "Saved for today." : pick.mood || pick.productivity ? "Now answer the other line." : "Choose a face, then how work is going."}</p>
    </div>
  );
}
export const MoodCard = ({ today }: { today: Day }) => (
  <Panel title="How are you today?" hint="Private. Your company only sees group averages.">
    <MoodPick value={today} />
  </Panel>
);
