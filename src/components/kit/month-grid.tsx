"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addMonths, eachDay, fmtMonth, monthEnd, monthOf, monthStart, today, weekday } from "@/lib/dates";
import { cn } from "@/lib/format";

export const MonthNav = ({ month, onChange }: { month: string; onChange: (m: string) => void }) => {
  const go = (n: number) => onChange(monthOf(addMonths(monthStart(month), n)));
  return (
    <span className="flex items-center gap-1">
      <Button variant="outline" size="icon-sm" aria-label="Previous month" onClick={() => go(-1)}><ChevronLeft /></Button>
      <span className="min-w-32 text-center text-sm font-semibold">{fmtMonth(month)}</span>
      <Button variant="outline" size="icon-sm" aria-label="Next month" onClick={() => go(1)}><ChevronRight /></Button>
    </span>
  );
};
/** A month laid out in weeks that start on Saturday. */
export function MonthGrid({ month, cell, onDay }: { month: string; cell: (day: string) => React.ReactNode; onDay?: (day: string) => void }) {
  const first = monthStart(month);
  return (
    <div className="thin-scroll overflow-x-auto">
      <div className="grid min-w-[40rem] grid-cols-7 overflow-hidden rounded-xl border">
        {["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"].map((d) => <div key={d} className="border-b bg-muted/60 px-2 py-1.5 text-xs font-semibold text-muted-foreground">{d}</div>)}
        {Array.from({ length: (weekday(first) + 1) % 7 }, (_, i) => <div key={i} className="border-r border-b bg-muted/30" />)}
        {eachDay(first, monthEnd(month)).map((d) => (
          <div key={d} onClick={onDay && (() => onDay(d))} className={cn("min-h-24 min-w-0 border-r border-b p-1.5 text-xs", onDay && "cursor-pointer hover:bg-secondary")}>
            <span className={cn("mb-1 inline-grid size-6 place-items-center rounded-full font-semibold", d === today() && "bg-primary text-primary-foreground")}>{Number(d.slice(8))}</span>
            <div className="flex flex-col gap-1">{cell(d)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
