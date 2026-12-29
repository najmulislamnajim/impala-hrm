"use client";

import { ChevronDown, ChevronRight, CornerDownRight, Download, Link2, Pencil, Plus, Printer, Target, Trash2, TrendingUp } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Choice, SearchBox } from "@/components/kit/fields";
import { FormButton, FormModal, Modal, type Field, type Values } from "@/components/kit/form";
import { Face, Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Facts, Load, Meter, Page, PageTabs, Panel, Status } from "@/components/kit/page";
import { csv, DataTable, download } from "@/components/kit/table";
import { useNew, useParam } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { api, type Out } from "@/lib/api";
import { ago, fmtDay, today } from "@/lib/dates";
import { cn, label, num, plural } from "@/lib/format";

type Goal = Out["goals"]["list"][number];
const LEVELS = [{ value: "company", label: "Company" }, { value: "department", label: "Department" }, { value: "team", label: "Team" }, { value: "individual", label: "Person" }];
const TONE: Record<string, string> = { company: "lavender", department: "sky", team: "peach", individual: "mint" };
const FRAMES = ["Q1", "Q2", "Q3", "Q4", "Annual"].map((v) => ({ value: v, label: v === "Annual" ? "Whole year" : v }));
const goalValues = (v: Values) => ({ title: v.title, description: v.description, level: v.level, parentId: v.parentId || null, ownerId: v.ownerId || null, departmentId: v.departmentId || null, metric: v.metric || "Progress", unit: v.unit, startValue: v.startValue ?? 0, target: v.target, weight: v.weight ?? 1, timeframe: v.timeframe, year: v.year, dueOn: v.dueOn || null });

function useGoalFields(goals: Goal[]): Field[] {
  const [me, org] = [useMe(), useOrg()];
  const levels = me.can("performance.manage") ? LEVELS : me.can("performance.team") ? LEVELS.slice(2) : LEVELS.slice(3);
  return [
    { name: "title", label: "Goal", required: true, wide: true }, { name: "level", label: "For", type: "select", required: true, options: levels }, { name: "parentId", label: "Supports", type: "select", none: "No bigger goal", options: goals.filter((g) => g.level !== "individual").map((g) => ({ value: g.id, label: g.title })) },
    { name: "ownerId", label: "Owner", type: "person", placeholder: "Yourself", show: () => me.role.scope !== "self" }, { name: "departmentId", label: "Department", type: "select", none: "None", options: org.deptOptions, show: (v) => v.level === "department" || v.level === "team" },
    { name: "metric", label: "Measured by", placeholder: "Units sold" }, { name: "unit", label: "Unit", placeholder: "%" }, { name: "startValue", label: "Starts at", type: "number", required: true }, { name: "target", label: "Target", type: "number", required: true },
    { name: "timeframe", label: "Period", type: "select", required: true, options: FRAMES }, { name: "year", label: "Year", type: "number", required: true }, { name: "dueOn", label: "Due", type: "date" }, { name: "weight", label: "Weight, 1 to 10", type: "number", hint: "Its share of the bigger goal" }, { name: "description", label: "Details", type: "textarea" },
  ];
}
const share = (g: Goal) => navigator.clipboard.writeText(`${window.location.origin}/goals?goal=${g.id}`).then(() => toast.success("Link copied"), () => toast.error("Could not copy the link"));

function Detail({ g, goals, fields, onClose, onOpen }: { g: Goal; goals: Goal[]; fields: Field[]; onClose: () => void; onOpen: (id: string) => void }) {
  const [me, org] = [useMe(), useOrg()];
  const updates = api.goals.updates.useQuery({ id: g.id });
  const update = api.goals.update.useMutation();
  const save = api.goals.save.useMutation();
  const remove = api.goals.remove.useMutation({ onSuccess: onClose });
  const kids = goals.filter((x) => x.parentId === g.id);
  const parent = goals.find((x) => x.id === g.parentId);
  const mine = me.can("performance.manage") || (["team", "individual"].includes(g.level) && (g.ownerId === me.id || me.can("performance.team")));
  return (
    <Modal open wide onClose={onClose} title={g.title} about={g.description || undefined}>
      <div className="flex flex-wrap items-center gap-2"><Chip tone={TONE[g.level]}>{LEVELS.find((l) => l.value === g.level)?.label}</Chip><Status value={g.status} />{parent && <button type="button" className="flex items-center gap-1 text-xs text-muted-foreground hover:underline" onClick={() => onOpen(parent.id)}><CornerDownRight className="size-3" />Supports {parent.title}</button>}</div>
      <div><div className="mb-1.5 flex justify-between text-sm"><span>{g.metric}: {num(g.current)} of {num(g.target)} {g.unit}</span><span className="font-bold">{g.progress}%</span></div><Meter value={g.progress} className="h-3" />{kids.length > 0 && <p className="mt-1.5 text-xs text-muted-foreground">Worked out from {plural(kids.length, "goal")} below it, by weight.</p>}</div>
      <Facts columns={3} items={[["Owner", <Person key="o" id={g.ownerId} size="sm" />], ["Period", `${FRAMES.find((f) => f.value === g.timeframe)?.label} ${g.year}`], ["Due", fmtDay(g.dueOn)]]} />
      {kids.length > 0 && <div><h3 className="mb-2 text-sm font-semibold">Goals that support this one</h3><ul className="divide-y rounded-xl border">{kids.map((k) => <li key={k.id}><button type="button" onClick={() => onOpen(k.id)} className="grid w-full grid-cols-[1fr_8rem_3rem] items-center gap-3 px-3 py-2 text-left text-sm hover:bg-secondary"><span className="truncate font-medium">{k.title}</span><Meter value={k.progress} /><span className="text-right font-semibold tabular-nums">{k.progress}%</span></button></li>)}</ul></div>}
      <div><h3 className="mb-2 text-sm font-semibold">Updates</h3>{!updates.data?.length ? <p className="text-sm text-muted-foreground">No updates yet.</p> : <ul className="flex max-h-56 flex-col gap-3 overflow-y-auto border-l pl-4 text-sm">{updates.data.map((u) => <li key={u.id}><p><span className="font-semibold">{num(u.value)} {g.unit}</span>{u.note && `. ${u.note}`}</p><p className="text-xs text-muted-foreground">{org.nameOf(u.byId)}, {ago(u.at)}</p></li>)}</ul>}</div>
      <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
        <span className="flex gap-1">{mine && <Confirm title="Delete this goal?" body={`${g.title}. Goals under it move up one level.`} onYes={() => remove.mutate({ id: g.id })}><Trash2 />Delete</Confirm>}<Button size="sm" variant="ghost" onClick={() => share(g)}><Link2 />Copy link</Button></span>
        {mine && <span className="flex gap-2"><FormButton variant="outline" title="Edit goal" fields={fields} initial={g} onSubmit={(v) => save.mutateAsync({ id: g.id, ...goalValues(v) })}><Pencil />Edit</FormButton>{!kids.length && <FormButton title="Update progress" columns={1} fields={[{ name: "value", label: `${g.metric} now (${g.unit})`, type: "number", required: true }, { name: "status", label: "How is it going", type: "select", required: true, options: [{ value: "on_track", label: "On track" }, { value: "at_risk", label: "At risk" }] }, { name: "note", label: "Note", type: "textarea" }]} initial={{ value: g.current, status: g.status === "at_risk" ? "at_risk" : "on_track" }} onSubmit={(v) => update.mutateAsync({ id: g.id, value: v.value, status: v.status, note: v.note })}><TrendingUp />Update</FormButton>}</span>}
      </div>
    </Modal>
  );
}

function Tree({ goals, onOpen }: { goals: Goal[]; onOpen: (id: string) => void }) {
  const org = useOrg();
  const [shut, setShut] = useState<string[]>([]);
  const has = new Set(goals.map((g) => g.id));
  const row = (g: Goal, depth: number): React.ReactNode => {
    const kids = goals.filter((k) => k.parentId === g.id);
    const open = !shut.includes(g.id);
    return (
      <li key={g.id}>
        <div className="flex items-center gap-2 border-b py-2.5" style={{ paddingLeft: depth * 28 }}>
          {kids.length ? <Button size="icon-xs" variant="ghost" aria-label={open ? "Hide goals below" : "Show goals below"} aria-expanded={open} onClick={() => setShut(open ? [...shut, g.id] : shut.filter((x) => x !== g.id))}>{open ? <ChevronDown /> : <ChevronRight />}</Button> : <span className="w-6 shrink-0" />}
          <button type="button" onClick={() => onOpen(g.id)} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-semibold hover:underline">{g.title}</span><span className="text-xs text-muted-foreground">{num(g.current)} of {num(g.target)} {g.unit}{g.dueOn && `, due ${fmtDay(g.dueOn)}`}</span></button>
          <Chip tone={TONE[g.level]} className="hidden md:inline-flex">{LEVELS.find((l) => l.value === g.level)?.label}</Chip>
          <span className="hidden sm:block"><Status value={g.status} /></span>
          <span className="w-24 shrink-0 sm:w-36"><Meter value={g.progress} /></span><span className="w-10 text-right text-sm font-semibold tabular-nums">{g.progress}%</span>
          <span title={org.nameOf(g.ownerId)}><Face size="sm" name={org.nameOf(g.ownerId) || "?"} /></span>
        </div>
        {open && kids.length > 0 && <ul>{kids.map((k) => row(k, depth + 1))}</ul>}
      </li>
    );
  };
  return <ul>{goals.filter((g) => !g.parentId || !has.has(g.parentId)).map((g) => row(g, 0))}</ul>;
}

export default function GoalsPage() {
  const [me, org] = [useMe(), useOrg()];
  const [adding, setAdding] = useNew();
  const [open, setOpen] = useParam("goal");
  const [year, setYear] = useState(today().slice(0, 4));
  const [dept, setDept] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const list = api.goals.list.useQuery();
  const save = api.goals.save.useMutation();
  const fields = useGoalFields(list.data ?? []);
  const manage = me.can("performance.manage");
  return (
    <Page title="Goals" about="Company goals flow down to teams and people. Progress adds up on its own." actions={<><Button variant="outline" onClick={() => window.print()}><Printer />PDF</Button><Button onClick={() => setAdding(true)}><Plus />New goal</Button></>}>
      <Load q={list}>
        {(all) => {
          const years = [...new Set([...all.map((g) => String(g.year)), today().slice(0, 4)])].sort().reverse();
          const goals = all.filter((g) => String(g.year) === year && (!status || g.status === status) && (!dept || g.departmentId === dept || org.person(g.ownerId)?.departmentId === dept) && g.title.toLowerCase().includes(q.toLowerCase()));
          const g = all.find((x) => x.id === open);
          const file = () => download(`goals-${year}.csv`, csv([["Goal", "Level", "Owner", "Supports", "Measure", "Now", "Target", "Unit", "Progress %", "Status", "Period", "Due"], ...goals.map((x) => [x.title, x.level, org.nameOf(x.ownerId), all.find((p) => p.id === x.parentId)?.title, x.metric, x.current, x.target, x.unit, x.progress, label(x.status), x.timeframe, x.dueOn])]));
          return (
            <>
              <div className="no-print flex flex-wrap gap-2"><SearchBox value={q} onChange={setQ} /><Choice label="Year" className="w-28" value={year} options={years.map((y) => ({ value: y, label: y }))} onChange={setYear} /><Choice label="Department" className="w-48" none="All departments" value={dept} options={org.deptOptions} onChange={setDept} /><Choice label="Status" className="w-36" none="Any status" value={status} options={[{ value: "on_track", label: "On track" }, { value: "at_risk", label: "At risk" }, { value: "achieved", label: "Achieved" }]} onChange={setStatus} /><Button variant="outline" className="ml-auto" disabled={!goals.length} onClick={file}><Download />CSV</Button></div>
              <PageTabs tabs={[
                { key: "tree", name: "Goal tree", body: <Panel title={`Goals for ${year}`} hint={plural(goals.length, "goal")}>{!goals.length ? <Empty icon={Target} title="No goals here" /> : <Tree goals={goals} onOpen={setOpen} />}</Panel> },
                { key: "mine", name: "Yours", body: <Panel title="Goals you own">{!goals.some((x) => x.ownerId === me.id) ? <Empty icon={Target} title="You have no goals yet" action={<Button size="sm" onClick={() => setAdding(true)}>Set a goal</Button>} /> : <div className="grid gap-4 md:grid-cols-2">{goals.filter((x) => x.ownerId === me.id).map((x) => <button key={x.id} type="button" onClick={() => setOpen(x.id)} className="rounded-xl border p-4 text-left hover:border-ring"><span className="flex items-start justify-between gap-2"><span className="text-sm font-semibold">{x.title}</span><Status value={x.status} /></span><Meter className="mt-3" value={x.progress} /><span className="mt-1.5 flex justify-between text-xs text-muted-foreground"><span>{num(x.current)} of {num(x.target)} {x.unit}</span><span>{x.progress}%</span></span></button>)}</div>}</Panel> },
                { key: "teams", name: "By department", show: me.role.scope !== "self", body: <Panel title="Average progress" flush><DataTable rows={org.departments.map((d) => { const mine = all.filter((x) => String(x.year) === year && (x.departmentId === d.id || org.person(x.ownerId)?.departmentId === d.id)); return { id: d.id, name: d.name, count: mine.length, risk: mine.filter((x) => x.status === "at_risk").length, done: mine.filter((x) => x.status === "achieved").length, progress: mine.length ? Math.round(mine.reduce((a, x) => a + x.progress, 0) / mine.length) : 0 }; }).filter((d) => d.count)} columns={[{ key: "n", head: "Department", cell: (d) => <span className="font-medium">{d.name}</span>, value: (d) => d.name }, { key: "c", head: "Goals", right: true, cell: (d) => d.count, value: (d) => d.count }, { key: "d", head: "Reached", right: true, cell: (d) => d.done, value: (d) => d.done }, { key: "r", head: "At risk", right: true, cell: (d) => <span className={cn(d.risk > 0 && "font-semibold text-destructive")}>{d.risk}</span>, value: (d) => d.risk }, { key: "p", head: "Progress", cell: (d) => <span className="flex w-48 items-center gap-3"><Meter value={d.progress} /><span className="text-xs font-semibold">{d.progress}%</span></span>, value: (d) => d.progress }]} /></Panel> },
              ]} />
              {g && <Detail key={g.id} g={g} goals={all} fields={fields} onClose={() => setOpen("")} onOpen={setOpen} />}
            </>
          );
        }}
      </Load>
      <FormModal open={adding} onClose={() => setAdding(false)} title="New goal" submit="Create goal" fields={fields} initial={{ level: manage ? "company" : "individual", metric: "Progress", unit: "%", startValue: 0, target: 100, weight: 1, timeframe: "Annual", year: Number(today().slice(0, 4)), dueOn: `${today().slice(0, 4)}-12-31` }} onSubmit={(v) => save.mutateAsync(goalValues(v))} />
    </Page>
  );
}
