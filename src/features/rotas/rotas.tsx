"use client";

import { AlertTriangle, ChevronLeft, ChevronRight, Copy, Pencil, Plus, Send, Users } from "lucide-react";
import { useState } from "react";
import { Choice } from "@/components/kit/fields";
import { FormButton, type Field } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Page, Panel } from "@/components/kit/page";
import { tone } from "@/components/kit/tone";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { api, type Out } from "@/lib/api";
import { addDays, fmtClock, fmtShort, fmtWeekday, today, weekStart } from "@/lib/dates";
import { cn, plural } from "@/lib/format";

type Week = Out["rota"]["week"];
const SHIFT: Field[] = [{ name: "name", label: "Name", required: true }, { name: "code", label: "Short code", required: true, hint: "1 to 3 letters" }, { name: "start", label: "Starts", type: "time", required: true }, { name: "end", label: "Ends", type: "time", required: true }, { name: "color", label: "Colour", type: "color" }, { name: "night", label: "Night shift", type: "switch" }];
const OFF = "off";

function Cover({ w, set }: { w: Week; set: (v: { departmentId: string; shiftId: string; need: number }) => void }) {
  const org = useOrg();
  const depts = [...new Set(w.people.map((p) => p.departmentId))];
  return (
    <div className="thin-scroll overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-2 pr-4 font-semibold">Department</th>{w.shifts.map((s) => <th key={s.id} className="px-2 font-semibold">{s.name}</th>)}</tr></thead>
        <tbody>{depts.map((d) => <tr key={d} className="border-t"><td className="py-2 pr-4 font-medium">{org.deptOf(d)}</td>{w.shifts.map((s) => { const need = w.needs.find((n) => n.departmentId === d && n.shiftId === s.id)?.need ?? 0; return <td key={s.id} className="px-2"><Input type="number" min={0} aria-label={`${org.deptOf(d)}, ${s.name}`} className="h-8 w-20 bg-card" defaultValue={need} key={need} onBlur={(e) => { const v = Math.max(0, Math.round(Number(e.target.value))); if (v !== need) set({ departmentId: d, shiftId: s.id, need: v }); }} /></td>; })}</tr>)}</tbody>
      </table>
    </div>
  );
}

export default function RotaPage() {
  const [me, org] = [useMe(), useOrg()];
  const manage = me.can("rota.manage");
  const [week, setWeek] = useState(weekStart(today()));
  const [siteId, setSite] = useState("");
  const [departmentId, setDept] = useState("");
  const [over, setOver] = useState("");
  const input = { week, siteId, departmentId };
  const q = api.rota.week.useQuery(input, { placeholderData: (old) => old });
  const cache = api.useUtils();
  // The cell changes at once. The server's answer then brings fresh conflicts and gaps.
  const put = api.rota.set.useMutation({
    meta: { quiet: true },
    onMutate: async (v) => {
      await cache.rota.week.cancel();
      const before = cache.rota.week.getData(input);
      cache.rota.week.setData(input, (old) => old && { ...old, entries: [...old.entries.filter((e) => !(e.employeeId === v.employeeId && e.date === v.date)), ...(v.clear ? [] : [{ id: `${v.employeeId}${v.date}`, employeeId: v.employeeId, date: v.date, shiftId: v.shiftId, siteId: "", published: false } as Week["entries"][number]])] });
      return { before };
    },
    onError: (_e, _v, c) => cache.rota.week.setData(input, c?.before),
  });
  const copy = api.rota.copyWeek.useMutation();
  const publish = api.rota.publish.useMutation();
  const saveShift = api.rota.saveShift.useMutation();
  const setNeed = api.rota.setNeed.useMutation();
  const drop = (e: React.DragEvent, employeeId: string, date: string) => {
    e.preventDefault();
    setOver("");
    const shift = e.dataTransfer.getData("shift");
    const from = e.dataTransfer.getData("from");
    if (!shift || from === `${employeeId}|${date}`) return;
    put.mutate({ employeeId, date, shiftId: shift === OFF ? null : shift });
    // Dragging a planned shift moves it. Hold Ctrl to copy it.
    if (from && !e.ctrlKey) { const [p, d] = from.split("|"); put.mutate({ employeeId: p, date: d, shiftId: null, clear: true }); }
  };
  return (
    <Page title="Rota" about={manage ? "Drag a shift onto a day. Hold Ctrl while you drag to copy it." : "Your published shifts."} actions={
      <>
        <Button variant="outline" size="icon" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft /></Button>
        <span className="min-w-36 text-center text-sm font-semibold">{fmtShort(week)} to {fmtShort(addDays(week, 6))}</span>
        <Button variant="outline" size="icon" aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}><ChevronRight /></Button>
        {manage && <Button variant="outline" disabled={copy.isPending} onClick={() => copy.mutate({ week })}><Copy />Copy last week</Button>}
        {manage && <Button disabled={!q.data?.draft || publish.isPending} onClick={() => publish.mutate({ week })}><Send />Publish</Button>}
      </>
    }>
      <Load q={q}>
        {(w) => {
          const shift = new Map(w.shifts.map((s) => [s.id, s]));
          const conflicts = w.issues.filter((i) => i.level === "conflict");
          const gaps = w.issues.filter((i) => i.level === "gap");
          return (
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center gap-2">
                {w.shifts.map((s) => (
                  <span key={s.id} draggable={manage} onDragStart={(e) => { e.dataTransfer.setData("shift", s.id); }} className={cn("flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold", tone(s.color), manage && "cursor-grab active:cursor-grabbing")}>
                    {s.name}<span className="font-normal">{fmtClock(s.start)} to {fmtClock(s.end)}</span>
                    {manage && <FormButton size="icon-xs" variant="ghost" title="Edit shift" fields={SHIFT} initial={s} onSubmit={(v) => saveShift.mutateAsync({ ...(v as Parameters<typeof saveShift.mutateAsync>[0]), id: s.id })}><Pencil /><span className="sr-only">Edit {s.name}</span></FormButton>}
                  </span>
                ))}
                {manage && <span draggable onDragStart={(e) => e.dataTransfer.setData("shift", OFF)} className="cursor-grab rounded-xl bg-muted px-3 py-2 text-xs font-semibold text-muted-foreground">Day off</span>}
                {manage && <FormButton size="sm" variant="ghost" title="New shift" fields={SHIFT} initial={{ color: "mint" }} onSubmit={(v) => saveShift.mutateAsync(v as Parameters<typeof saveShift.mutateAsync>[0])}><Plus />Shift</FormButton>}
                <div className="ml-auto flex gap-2">
                  <Choice label="Site" className="w-40" none="All sites" value={siteId} onChange={setSite} options={org.siteOptions} />
                  <Choice label="Department" className="w-44" none="All departments" value={departmentId} onChange={setDept} options={org.deptOptions} />
                </div>
              </div>
              <Panel flush>
                {!w.people.length ? <Empty icon={Users} title="No people here" /> : (
                  <div className="thin-scroll max-h-[34rem] overflow-auto">
                    <table className="w-full min-w-[60rem] border-separate border-spacing-0 text-sm">
                      <thead>
                        <tr>
                          <th className="sticky top-0 left-0 z-20 w-56 border-b bg-card px-5 py-3 text-left text-xs font-semibold text-muted-foreground">Person</th>
                          {w.days.map((d) => <th key={d} className="sticky top-0 z-10 border-b border-l bg-card px-2 py-2 text-center text-xs font-semibold"><span className={cn("block", d === today() ? "text-primary" : "text-muted-foreground")}>{fmtWeekday(d)}</span>{fmtShort(d)}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {w.people.map((p) => (
                          <tr key={p.id}>
                            <td className="sticky left-0 z-10 border-b bg-card px-5 py-1.5"><Person id={p.id} sub={org.deptOf(p.departmentId)} size="sm" /></td>
                            {w.days.map((d) => {
                              const key = `${p.id}|${d}`;
                              const e = w.entries.find((x) => x.employeeId === p.id && x.date === d);
                              const s = e?.shiftId ? shift.get(e.shiftId) : null;
                              const away = w.leave.some((l) => l.employeeId === p.id && l.from <= d && l.to >= d);
                              const bad = conflicts.filter((i) => i.employeeId === p.id && i.date === d);
                              const chip = e ? (
                                <span draggable={manage} onDragStart={(ev) => { ev.dataTransfer.setData("shift", e.shiftId ?? OFF); ev.dataTransfer.setData("from", key); }} title={bad.map((b) => b.text).join(". ") || undefined} className={cn("flex h-9 w-full items-center justify-center gap-1 rounded-lg text-xs font-semibold", s ? tone(s.color) : "bg-muted text-muted-foreground", !e.published && manage && "outline-1 outline-dashed outline-ring", bad.length > 0 && "ring-2 ring-destructive")}>
                                  {bad.length > 0 && <AlertTriangle className="size-3 text-destructive" />}{s ? s.name : "Off"}
                                </span>
                              ) : <span className="flex h-9 w-full items-center justify-center rounded-lg text-xs text-muted-foreground">{away ? "Leave" : manage ? <Plus className="size-3.5 opacity-30" /> : ""}</span>;
                              return (
                                <td key={d} onDragOver={manage ? (ev) => { ev.preventDefault(); if (over !== key) setOver(key); } : undefined} onDragLeave={() => setOver("")} onDrop={(ev) => drop(ev, p.id, d)} className={cn("border-b border-l p-1", away && "bg-lavender/50", over === key && "bg-lavender")}>
                                  {!manage ? chip : (
                                    <DropdownMenu>
                                      <DropdownMenuTrigger asChild><button type="button" className="w-full rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50" aria-label={`${org.nameOf(p.id)}, ${fmtShort(d)}: ${s?.name ?? (e ? "day off" : "nothing planned")}`}>{chip}</button></DropdownMenuTrigger>
                                      <DropdownMenuContent>
                                        {w.shifts.map((x) => <DropdownMenuItem key={x.id} onSelect={() => put.mutate({ employeeId: p.id, date: d, shiftId: x.id })}>{x.name}, {fmtClock(x.start)}</DropdownMenuItem>)}
                                        <DropdownMenuItem onSelect={() => put.mutate({ employeeId: p.id, date: d, shiftId: null })}>Day off</DropdownMenuItem>
                                        {e && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => put.mutate({ employeeId: p.id, date: d, shiftId: null, clear: true })}>Clear</DropdownMenuItem></>}
                                      </DropdownMenuContent>
                                    </DropdownMenu>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
              {manage && (
                <div className="grid items-start gap-5 lg:grid-cols-3">
                  <Panel title="Conflicts" action={<Chip tone={conflicts.length ? "pink" : "mint"}>{plural(conflicts.length, "conflict")}</Chip>}>{!conflicts.length ? <Empty small title="No conflicts" /> : <ul className="thin-scroll flex max-h-64 flex-col gap-2 overflow-y-auto text-sm">{conflicts.map((i, n) => <li key={n} className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" /><span>{i.text}{i.date && <span className="text-muted-foreground"> ({fmtWeekday(i.date)} {fmtShort(i.date)})</span>}</span></li>)}</ul>}</Panel>
                  <Panel title="Open gaps" action={<Chip tone={gaps.length ? "yellow" : "mint"}>{plural(gaps.length, "gap")}</Chip>}>{!gaps.length ? <Empty small title="Every shift is covered" /> : <ul className="thin-scroll flex max-h-64 flex-col gap-2 overflow-y-auto text-sm">{gaps.map((i, n) => { const [t, dept] = i.text.split("|"); return <li key={n}><span className="font-medium">{org.deptOf(dept)}</span>, {fmtWeekday(i.date!)}: {t}</li>; })}</ul>}</Panel>
                  <Panel title="People needed" hint="How many each shift needs, for every working day"><Cover w={w} set={(v) => setNeed.mutate(v)} /></Panel>
                </div>
              )}
            </div>
          );
        }}
      </Load>
    </Page>
  );
}
