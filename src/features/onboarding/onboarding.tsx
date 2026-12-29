"use client";

import { CalendarCheck, GripVertical, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Choice } from "@/components/kit/fields";
import { FormButton, Modal } from "@/components/kit/form";
import { Person, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Meter, Page, PageTabs, Panel, Status } from "@/components/kit/page";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type Out } from "@/lib/api";
import { fmtDay, fmtShort, today } from "@/lib/dates";
import { cn, plural } from "@/lib/format";
import { LEVELS } from "../people/fields";

type Template = Out["onboarding"]["templates"][number];
type Draft = Omit<Template, "id"> & { id?: string };
const OWNERS = [{ value: "hr", label: "HR" }, { value: "manager", label: "Manager" }, { value: "it", label: "IT" }, { value: "finance", label: "Finance" }, { value: "employee", label: "The employee" }];
const KINDS = [{ value: "onboarding", label: "Joining" }, { value: "offboarding", label: "Leaving" }];
export const when = (n: number, kind: string) => (n === 0 ? (kind === "onboarding" ? "First day" : "Last day") : n < 0 ? `${plural(-n, "day")} before` : `${plural(n, "day")} after`);

function Editor({ start, onClose }: { start: Draft; onClose: () => void }) {
  const [t, setT] = useState(start);
  const [from, setFrom] = useState(-1);
  const save = api.onboarding.saveTemplate.useMutation({ onSuccess: onClose });
  const step = (i: number, p: Partial<Draft["steps"][number]>) => setT({ ...t, steps: t.steps.map((s, n) => (n === i ? { ...s, ...p } : s)) });
  return (
    <Modal open wide onClose={onClose} title={start.id ? "Edit checklist" : "New checklist"}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5"><Label htmlFor="n">Name</Label><Input id="n" className="h-9 bg-card" value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="k">For people</Label><Choice id="k" value={t.kind} options={KINDS} onChange={(kind) => setT({ ...t, kind: kind as Draft["kind"] })} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="l">Level</Label><Choice id="l" none="Every level" value={t.seniority ?? ""} options={LEVELS} onChange={(s) => setT({ ...t, seniority: (s || null) as Draft["seniority"] })} /></div>
      </div>
      <ol className="flex flex-col gap-2">
        {t.steps.map((s, i) => (
          <li key={i} draggable onDragStart={() => setFrom(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (from < 0) return; const x = [...t.steps]; const [m] = x.splice(from, 1); x.splice(i, 0, m); setT({ ...t, steps: x }); setFrom(-1); }} className="grid items-center gap-2 rounded-xl border bg-card p-2 sm:grid-cols-[auto_1fr_9rem_6rem_auto]">
            <GripVertical className="hidden size-4 cursor-grab text-muted-foreground sm:block" />
            <Input aria-label={`Step ${i + 1}`} className="h-9" value={s.title} onChange={(e) => step(i, { title: e.target.value })} />
            <Choice label="Who does it" value={s.owner} options={OWNERS} onChange={(owner) => step(i, { owner: owner as typeof s.owner })} />
            <Input aria-label="Days from the start date" title="Days from the first or last day" type="number" className="h-9" value={s.offsetDays} onChange={(e) => step(i, { offsetDays: Math.round(Number(e.target.value)) })} />
            <Button size="icon-sm" variant="ghost" aria-label="Remove step" onClick={() => setT({ ...t, steps: t.steps.filter((_, n) => n !== i) })}><X /></Button>
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">The number is days from the first day, or from the last day for people who leave. Use a minus number for earlier.</p>
      <div className="flex justify-between"><Button variant="outline" onClick={() => setT({ ...t, steps: [...t.steps, { title: "", owner: "hr", offsetDays: 0 }] })}><Plus />Add a step</Button><Button disabled={save.isPending || t.name.trim().length < 2 || !t.steps.length || t.steps.some((s) => s.title.trim().length < 2)} onClick={() => save.mutate(t)}>Save checklist</Button></div>
    </Modal>
  );
}

export default function OnboardingPage() {
  const org = useOrg();
  const runs = api.onboarding.runs.useQuery();
  const templates = api.onboarding.templates.useQuery();
  const start = api.onboarding.start.useMutation();
  const remove = api.onboarding.deleteTemplate.useMutation();
  const update = api.tasks.update.useMutation();
  const [edit, setEdit] = useState<Draft | null>(null);
  const [open, setOpen] = useState<string[]>([]);
  const list = (kind: string) => (
    <Load q={runs}>
      {(all) => {
        const rows = all.filter((r) => r.kind === kind);
        return !rows.length ? <Panel><Empty title="No checklists are running" body="Start one, or let an automation start it." /></Panel> : (
          <div className="flex flex-col gap-4">
            {rows.map((r) => {
              const on = open.includes(r.id) || (r.progress < 100 && open.length === 0 && r === rows.find((x) => x.progress < 100));
              const late = r.tasks.filter((t) => t.late).length;
              return (
                <Panel key={r.id}>
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="w-60"><Person id={r.employeeId} link /></div>
                    <div className="min-w-40 flex-1"><div className="mb-1 flex justify-between text-xs"><span>{r.name}</span><span className="font-semibold">{r.progress}%</span></div><Meter value={r.progress} /></div>
                    <Chip tone={r.progress === 100 ? "mint" : late ? "pink" : "sky"}>{r.progress === 100 ? "Finished" : late ? `${late} late` : "On time"}</Chip>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground"><CalendarCheck className="size-3.5" />{kind === "onboarding" ? "Starts" : "Leaves"} {fmtDay(r.startOn)}</span>
                    <Button size="sm" variant="ghost" aria-expanded={on} onClick={() => setOpen(on ? [...open.filter((x) => x !== r.id), "none"] : [...open, r.id])}>{on ? "Hide" : "Show"} steps</Button>
                  </div>
                  {on && <ul className="mt-4 grid gap-x-6 border-t pt-2 md:grid-cols-2">{r.tasks.map((t) => <li key={t.id} className="flex items-center gap-3 border-b py-2 text-sm"><Checkbox aria-label={t.title} checked={t.status === "done"} disabled={update.isPending} onCheckedChange={(v) => update.mutate({ id: t.id, status: v === true ? "done" : "todo" })} /><Link href={`/tasks?task=${t.id}`} className={cn("min-w-0 flex-1 hover:underline", t.status === "done" && "text-muted-foreground line-through")}>{t.title}<span className="block text-xs text-muted-foreground">{org.nameOf(t.assigneeId)}</span></Link><span className={cn("text-xs", t.late ? "font-semibold text-destructive" : "text-muted-foreground")}>{fmtShort(t.dueOn)}</span></li>)}</ul>}
                </Panel>
              );
            })}
          </div>
        );
      }}
    </Load>
  );
  return (
    <Page title="Onboarding" about="Checklists for people who join and people who leave." actions={<FormButton title="Start a checklist" fields={[{ name: "employeeId", label: "Person", type: "person", required: true, wide: true }, { name: "kind", label: "For", type: "select", required: true, options: KINDS }, { name: "startOn", label: "First or last day", type: "date", required: true }, { name: "templateId", label: "Checklist", type: "select", none: "Choose by level", options: (templates.data ?? []).map((t) => ({ value: t.id, label: t.name })), wide: true }]} initial={{ kind: "onboarding", startOn: today() }} submit="Start" onSubmit={(v) => start.mutateAsync({ employeeId: v.employeeId, kind: v.kind, startOn: v.startOn, templateId: v.templateId || undefined })}><Play />Start a checklist</FormButton>}>
      <PageTabs tabs={[
        { key: "joining", name: "Joining", body: list("onboarding") }, { key: "leaving", name: "Leaving", body: list("offboarding") },
        { key: "templates", name: "Checklists", body: (
          <>
            <div className="flex justify-end"><Button size="sm" onClick={() => setEdit({ name: "", kind: "onboarding", seniority: null, steps: [{ title: "", owner: "hr", offsetDays: 0 }] })}><Plus />New checklist</Button></div>
            <Load q={templates}>{(rows) => <div className="grid gap-4 md:grid-cols-2">{rows.map((t) => <Panel key={t.id} title={t.name} hint={`${KINDS.find((k) => k.value === t.kind)?.label}, ${t.seniority ? LEVELS.find((l) => l.value === t.seniority)?.label : "every level"}`} action={<><Button size="icon-sm" variant="ghost" aria-label="Edit" onClick={() => setEdit(t)}><Pencil /></Button><Confirm size="icon-sm" title="Delete this checklist?" body={`${t.name}. Checklists that already started keep their tasks.`} onYes={() => remove.mutate({ id: t.id })}><Trash2 /><span className="sr-only">Delete</span></Confirm></>}><ol className="flex flex-col gap-2 text-sm">{t.steps.map((s, i) => <li key={i} className="flex items-center gap-2"><Status value="planned" name={when(s.offsetDays, t.kind)} /><span className="flex-1">{s.title}</span><span className="text-xs text-muted-foreground">{OWNERS.find((o) => o.value === s.owner)?.label}</span></li>)}</ol></Panel>)}</div>}</Load>
          </>
        ) },
      ]} />
      {edit && <Editor start={edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}
