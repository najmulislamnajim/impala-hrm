"use client";

import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { cn, num } from "@/lib/format";

/** Series colours, checked for colour-blind readers. They are always used in this order. */
export const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
export type Series = { key: string; name: string };
type Props = { data: Record<string, string | number | null>[]; x: string; series: Series[]; fmt?: (n: number) => string; height?: number; className?: string };
const setup = (series: Series[]) => Object.fromEntries(series.map((s, i) => [s.key, { label: s.name, color: COLORS[i] }]));
/** Counts get whole-number ticks. */
const whole = (data: Props["data"], series: Series[]) => data.some((d) => series.some((s) => typeof d[s.key] === "number" && !Number.isInteger(d[s.key])));
const axis = { tick: { fill: "var(--muted-foreground)" }, tickLine: false, axisLine: false, tickMargin: 8, fontSize: 11 } as const;
const tip = (series: Series[], fmt: (n: number) => string) => (
  <ChartTooltip cursor={{ fill: "var(--secondary)", stroke: "var(--border)" }} content={<ChartTooltipContent formatter={(v, key) => { const i = series.findIndex((s) => s.key === key || s.name === key); return <span className="flex w-full items-center gap-2"><span aria-hidden className="size-2 rounded-full" style={{ background: COLORS[Math.max(0, i)] }} /><span className="text-muted-foreground">{series[i]?.name}</span><span className="ml-auto pl-3 font-semibold text-foreground tabular-nums">{fmt(Number(v))}</span></span>; }} />} />
);

export function Lines({ data, x, series, fmt = num, height = 220, className, target, domain }: Props & { target?: { value: number; name: string }; domain?: [number | "auto", number | "auto"] }) {
  return (
    <ChartContainer config={setup(series)} className={cn("aspect-auto w-full", className)} style={{ height }}>
      <LineChart data={data} margin={{ top: 12, right: 16, left: 0, bottom: 0 }} accessibilityLayer>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey={x} {...axis} minTickGap={16} />
        <YAxis {...axis} width={58} tickFormatter={fmt} domain={domain ?? [0, "auto"]} />
        {tip(series, fmt)}
        {target && <ReferenceLine y={target.value} stroke="var(--muted-foreground)" strokeDasharray="4 4" label={{ value: target.name, position: "insideTopRight", fontSize: 11, fill: "var(--muted-foreground)" }} />}
        {series.map((s, i) => <Line key={s.key} dataKey={s.key} name={s.key} type="monotone" stroke={COLORS[i]} strokeWidth={2} dot={data.length < 9 ? { r: 3, fill: COLORS[i], strokeWidth: 0 } : false} activeDot={{ r: 5 }} connectNulls isAnimationActive={false} />)}
        {series.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
      </LineChart>
    </ChartContainer>
  );
}
export function Bars({ data, x, series, fmt = num, height = 220, className, stacked }: Props & { stacked?: boolean }) {
  return (
    <ChartContainer config={setup(series)} className={cn("aspect-auto w-full", className)} style={{ height }}>
      <BarChart data={data} margin={{ top: 12, right: 8, left: 0, bottom: 0 }} barGap={2} accessibilityLayer>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey={x} {...axis} minTickGap={8} />
        <YAxis {...axis} width={58} tickFormatter={fmt} allowDecimals={whole(data, series)} />
        {tip(series, fmt)}
        {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.key} fill={COLORS[i]} stackId={stacked ? "a" : undefined} stroke="var(--card)" strokeWidth={stacked ? 2 : 0} radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0} maxBarSize={24} isAnimationActive={false} />)}
        {series.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
      </BarChart>
    </ChartContainer>
  );
}
/** Named amounts as plain bars, longest first. Every value is written out. */
export function RankBars({ items, fmt = num, color = COLORS[0], max }: { items: { name: string; value: number; note?: string }[]; fmt?: (n: number) => string; color?: string; max?: number }) {
  const top = max ?? Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((i) => (
        <li key={i.name} className="text-sm" title={`${i.name}: ${fmt(i.value)}`}>
          <div className="mb-1 flex justify-between gap-3"><span className="truncate">{i.name}</span><span className="shrink-0 font-semibold tabular-nums">{fmt(i.value)}{i.note && <span className="ml-1 text-xs font-normal text-muted-foreground">{i.note}</span>}</span></div>
          <div className="h-2 rounded bg-muted"><div className="h-full rounded" style={{ width: `${(i.value / top) * 100}%`, background: color }} /></div>
        </li>
      ))}
    </ul>
  );
}
