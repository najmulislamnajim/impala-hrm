"use client";

import { CalendarIcon, Check, ChevronsUpDown, Loader2, Paperclip, Star, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/format";
import { fmtClock, fmtDay, fmtMonth, lastMonths } from "@/lib/dates";
import { Chip } from "./page";
import { useOrg } from "./org";

export type Option = { value: string; label: string; hint?: string };
export const toOptions = (xs: readonly string[]): Option[] => xs.map((x) => ({ value: x, label: x }));
type Common = { id?: string; className?: string; disabled?: boolean; invalid?: boolean; label?: string };

/** shadcn Select. An empty value is allowed when `none` names it. */
export function Choice({ value, onChange, options, placeholder = "Choose", none, id, className, disabled, invalid, label }: Common & { value: string; onChange: (v: string) => void; options: Option[]; placeholder?: string; none?: string }) {
  return (
    <Select value={value || (none ? "__none" : "")} onValueChange={(v) => onChange(v === "__none" ? "" : v)} disabled={disabled}>
      <SelectTrigger id={id} aria-label={label} aria-invalid={invalid} className={cn("h-9! w-full bg-card", className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="max-h-72">
        {none && <SelectItem value="__none">{none}</SelectItem>}
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** A searchable list for long choices, with one or many answers. */
export function Combo({ value, onChange, options, multiple, placeholder = "Choose", id, className, disabled, invalid, label }: Common & { value: string[]; onChange: (v: string[]) => void; options: Option[]; multiple?: boolean; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const chosen = options.filter((o) => value.includes(o.value));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={open} aria-label={label} aria-invalid={invalid} disabled={disabled} className={cn("h-auto min-h-9 w-full justify-between bg-card px-2.5 py-1 font-normal", !chosen.length && "text-muted-foreground", className)}>
          <span className="flex min-w-0 flex-wrap gap-1">{!chosen.length ? placeholder : multiple ? chosen.slice(0, 6).map((o) => <Chip key={o.value} tone="lavender">{o.label}</Chip>) : <span className="truncate">{chosen[0].label}</span>}{chosen.length > 6 && <span className="text-xs">+{chosen.length - 6}</span>}</span>
          <ChevronsUpDown className="size-4 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-64 p-0">
        <Command>
          <CommandInput placeholder="Search" />
          <CommandList className="max-h-64">
            <CommandEmpty>Nothing matches.</CommandEmpty>
            <CommandGroup>
              {options.map((o) => {
                const on = value.includes(o.value);
                return (
                  <CommandItem key={o.value} value={`${o.label} ${o.hint ?? ""} ${o.value}`} onSelect={() => { onChange(multiple ? (on ? value.filter((x) => x !== o.value) : [...value, o.value]) : on ? [] : [o.value]); if (!multiple) setOpen(false); }}>
                    <span className="min-w-0 flex-1"><span className="block truncate">{o.label}</span>{o.hint && <span className="block truncate text-xs text-muted-foreground">{o.hint}</span>}</span>
                    {on && <Check className="size-4 text-primary" />}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
export function PeoplePick({ value, onChange, multiple, only, ...rest }: Common & { value: string[]; onChange: (v: string[]) => void; multiple?: boolean; placeholder?: string; only?: (p: ReturnType<typeof useOrg>["people"][number]) => boolean }) {
  const { people } = useOrg();
  return <Combo {...rest} value={value} onChange={onChange} multiple={multiple} options={people.filter((p) => (p.status !== "exited" || value.includes(p.id)) && (!only || only(p))).map((p) => ({ value: p.id, label: p.name, hint: `${p.code}, ${p.title}` }))} />;
}

const toDate = (d: string) => new Date(`${d}T00:00:00`);
const toDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function DatePick({ value, onChange, min, max, clear, placeholder = "Pick a date", id, className, disabled, invalid, label }: Common & { value: string; onChange: (v: string) => void; min?: string; max?: string; clear?: boolean; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" disabled={disabled} aria-label={label} aria-invalid={invalid} className={cn("h-9 w-full justify-start bg-card px-2.5 font-normal", !value && "text-muted-foreground", className)}>
          <CalendarIcon className="size-4 text-muted-foreground" />
          {value ? fmtDay(value) : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-1">
        <Calendar mode="single" captionLayout="dropdown" startMonth={new Date(1950, 0)} endMonth={new Date(2045, 11)} selected={value ? toDate(value) : undefined} defaultMonth={value ? toDate(value) : min ? toDate(min) : undefined} disabled={[...(min ? [{ before: toDate(min) }] : []), ...(max ? [{ after: toDate(max) }] : [])]} onSelect={(d) => { if (d) onChange(toDay(d)); setOpen(false); }} />
        {clear && value && <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => { onChange(""); setOpen(false); }}>Clear date</Button>}
      </PopoverContent>
    </Popover>
  );
}
const TIMES: Option[] = Array.from({ length: 96 }, (_, i) => { const v = `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`; return { value: v, label: fmtClock(v) }; });
export const TimePick = ({ value, ...p }: Common & { value: string; onChange: (v: string) => void; placeholder?: string; none?: string }) => <Choice {...p} value={value} options={value && !TIMES.some((t) => t.value === value) ? [{ value, label: fmtClock(value) }, ...TIMES] : TIMES} />;
export const MonthPick = ({ value, onChange, back = 12, className }: { value: string; onChange: (v: string) => void; back?: number; className?: string }) => <Choice label="Month" className={cn("w-44", className)} value={value} onChange={onChange} options={lastMonths(back).reverse().map((m) => ({ value: m, label: fmtMonth(m) }))} />;

export function Tags({ value, onChange, id, placeholder = "Type and press Enter", suggestions = [] }: Common & { value: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: string[] }) {
  const [text, setText] = useState("");
  const add = (s: string) => { const next = s.split(",").map((x) => x.trim()).filter((x) => x && !value.includes(x)); if (next.length) onChange([...value, ...next]); setText(""); };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-card px-2 py-1 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        {value.map((t) => <Chip key={t} tone="lavender">{t}<button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}><X className="size-3" /></button></Chip>)}
        <input id={id} className="min-w-28 flex-1 bg-transparent text-sm outline-none" value={text} placeholder={value.length ? "" : placeholder} onChange={(e) => setText(e.target.value)} onBlur={() => add(text)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(text); } else if (e.key === "Backspace" && !text) onChange(value.slice(0, -1)); }} />
      </div>
      {suggestions.filter((s) => !value.includes(s)).length > 0 && <div className="flex flex-wrap gap-1">{suggestions.filter((s) => !value.includes(s)).map((s) => <button key={s} type="button" className="rounded-full border px-2 py-0.5 text-xs hover:border-ring hover:bg-secondary" onClick={() => add(s)}>+ {s}</button>)}</div>}
    </div>
  );
}

export type Uploaded = { id: string; name: string; text: string };
export async function upload(file: File, scope: string): Promise<Uploaded> {
  const body = new FormData();
  body.set("file", file);
  body.set("scope", scope);
  const r = await fetch("/api/files", { method: "POST", body });
  const out = (await r.json()) as Uploaded & { error?: string };
  if (!r.ok) throw new Error(out.error ?? "Upload failed.");
  return out;
}
export function FilePick({ value, onChange, scope = "general", accept, id, invalid }: Common & { value: Uploaded | null; onChange: (v: Uploaded | null) => void; scope?: string; accept?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <Button id={id} type="button" variant="outline" disabled={busy} aria-invalid={invalid} onClick={() => ref.current?.click()} className="min-w-0 flex-1 justify-start bg-card font-normal">
        {busy ? <Loader2 className="animate-spin" /> : <Paperclip />}
        <span className="truncate">{busy ? "Uploading" : (value?.name ?? "Choose a file")}</span>
      </Button>
      {value && <Button type="button" variant="ghost" size="icon" aria-label="Remove the file" onClick={() => onChange(null)}><X /></Button>}
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; setBusy(true); try { onChange(await upload(f, scope)); } catch (err) { toast.error(err instanceof Error ? err.message : "Upload failed."); } setBusy(false); }} />
    </div>
  );
}
export const Stars = ({ value, onChange, max = 5, label = "Rating" }: { value: number; onChange?: (v: number) => void; max?: number; label?: string }) => (
  <span className="inline-flex" role={onChange ? "radiogroup" : "img"} aria-label={onChange ? label : `${value} of ${max}`}>
    {Array.from({ length: max }, (_, i) => i + 1).map((n) => onChange
      ? <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of ${max}`} className="p-0.5" onClick={() => onChange(n)}><Star className={cn("size-5", n <= value ? "fill-primary text-primary" : "text-input")} /></button>
      : <Star key={n} className={cn("size-3.5", n <= Math.round(value) ? "fill-primary text-primary" : "text-input")} />)}
  </span>
);
export const SearchBox = ({ value, onChange, placeholder = "Search", className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) => <Input type="search" aria-label={placeholder} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className={cn("h-9 w-56 bg-card", className)} />;
