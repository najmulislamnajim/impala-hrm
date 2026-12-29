"use client";

import { ArrowDown, FlaskConical, Pencil, Plus, Trash2, X, Zap } from "lucide-react";
import { useState } from "react";
import { Choice } from "@/components/kit/fields";
import { FormButton, Modal } from "@/components/kit/form";
import { useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Page, PageTabs, Panel } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api, type Out } from "@/lib/api";
import { ACTION_NAMES, TRIGGER_NAMES, type Trigger } from "@/lib/automation-options";
import { ago, fmtDateTime } from "@/lib/dates";
import { cn, plural } from "@/lib/format";
import { PERMISSIONS } from "@/lib/permissions";
import { LEVELS } from "../people/fields";

type Rule = Out["automations"]["list"]["rules"][number];
type Draft = Pick<Rule, "name" | "trigger" | "conditions" | "actions" | "active"> & { id?: string };
type Action = keyof typeof ACTION_NAMES;
const triggers = Object.entries(TRIGGER_NAMES).map(([value, label]) => ({ value, label }));
const actions = Object.entries(ACTION_NAMES).map(([value, label]) => ({ value, label }));
const NEEDS: Partial<Record<Action, string[]>> = { notify_employee: ["title", "body"], notify_manager: ["title", "body"], notify_department: ["department", "title", "body"], notify_permission: ["permission", "title", "body"], send_letter: ["template"], create_task: ["title", "owner", "days"], queue_email: ["title", "body"], announce: ["title", "body"] };
const EVENT_FIELDS = "Use {{subject}} for the person or thing the event is about.";

function Editor({ start, letters, onClose }: { start: Draft; letters: string[]; onClose: () => void }) {
  const org = useOrg();
  const [r, setR] = useState(start);
  const save = api.automations.save.useMutation({ onSuccess: onClose });
  const setAction = (i: number, a: Draft["actions"][number]) => setR({ ...r, actions: r.actions.map((x, n) => (n === i ? a : x)) });
  const input = (i: number, key: string) => {
    const a = r.actions[i];
    const value = a.params[key] ?? "";
    const set = (v: string) => setAction(i, { ...a, params: { ...a.params, [key]: v } });
    const pick = { department: ["Department", org.departments.map((d) => ({ value: d.name, label: d.name }))], permission: ["Permission", PERMISSIONS.flatMap((g) => g.items.map(([value, label]) => ({ value, label })))], template: ["Letter", letters.map((l) => ({ value: l, label: l }))], owner: ["Who does it", [{ value: "manager", label: "The manager" }, { value: "employee", label: "The employee" }, ...org.departments.map((d) => ({ value: d.name, label: `Head of ${d.name}` }))]] } as Record<string, [string, { value: string; label: string }[]]>;
    const name = pick[key]?.[0] ?? { title: "Title", body: "Message", days: "Due in days" }[key] ?? key;
    return <div key={key} className={cn("flex flex-col gap-1", key === "body" && "sm:col-span-2")}><Label className="text-xs">{name}</Label>{pick[key] ? <Choice label={name} value={value} options={pick[key][1]} onChange={set} /> : <Input aria-label={name} type={key === "days" ? "number" : "text"} className="h-9 bg-card" value={value} onChange={(e) => set(e.target.value)} />}</div>;
  };
  return (
    <Modal open wide onClose={onClose} title={start.id ? "Edit automation" : "New automation"}>
      <div className="flex flex-col gap-1.5"><Label htmlFor="r-name">Name</Label><Input id="r-name" className="h-9 bg-card" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} /></div>
      <div className="rounded-2xl bg-lavender/60 p-4">
        <p className="mb-2 text-sm font-semibold text-lavender-ink">When this happens</p>
        <Choice label="Trigger" value={r.trigger} options={triggers} onChange={(trigger) => setR({ ...r, trigger })} />
        <p className="mt-3 mb-2 text-sm font-semibold text-lavender-ink">Only for</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Choice label="Level" none="Every level" value={r.conditions.seniority ?? ""} options={LEVELS} onChange={(seniority) => setR({ ...r, conditions: { ...r.conditions, seniority } })} />
          <Choice label="Group" none="Office and plant" value={r.conditions.grade ?? ""} options={[{ value: "staff", label: "Office staff" }, { value: "worker", label: "Plant workers" }]} onChange={(grade) => setR({ ...r, conditions: { ...r.conditions, grade } })} />
        </div>
      </div>
      <ArrowDown className="mx-auto size-5 text-muted-foreground" />
      <div className="flex flex-col gap-3">
        <p className="text-sm font-semibold">Do this</p>
        {r.actions.map((a, i) => (
          <div key={i} className="rounded-2xl border p-4">
            <div className="flex gap-2"><Choice label="Action" value={a.type} options={actions} onChange={(type) => setAction(i, { type, params: a.params } as Draft["actions"][number])} /><Button size="icon" variant="ghost" aria-label="Remove action" onClick={() => setR({ ...r, actions: r.actions.filter((_, n) => n !== i) })}><X /></Button></div>
            {(NEEDS[a.type as Action]?.length ?? 0) > 0 && <div className="mt-3 grid gap-2 sm:grid-cols-2">{NEEDS[a.type as Action]!.map((k) => input(i, k))}</div>}
          </div>
        ))}
        <Button variant="outline" className="self-start" onClick={() => setR({ ...r, actions: [...r.actions, { type: "notify_manager", params: {} } as Draft["actions"][number]] })}><Plus />Add an action</Button>
        <p className="text-xs text-muted-foreground">{EVENT_FIELDS}</p>
      </div>
      <div className="flex justify-end"><Button disabled={save.isPending || r.name.trim().length < 3 || !r.trigger || !r.actions.length} onClick={() => save.mutate({ ...r, trigger: r.trigger as Trigger, conditions: Object.fromEntries(Object.entries(r.conditions).filter(([, v]) => v)) })}>Save automation</Button></div>
    </Modal>
  );
}

export default function AutomationsPage() {
  const q = api.automations.list.useQuery();
  const toggle = api.automations.toggle.useMutation();
  const remove = api.automations.remove.useMutation();
  const test = api.automations.test.useMutation();
  const [edit, setEdit] = useState<Draft | null>(null);
  return (
    <Page title="Automations" about="Let the routine steps run themselves." actions={<><FormButton variant="outline" title="Test a trigger" about="This really runs every automation with this trigger, so it can send notifications and make tasks." submit="Run now" columns={1} fields={[{ name: "trigger", label: "When", type: "select", required: true, options: triggers }, { name: "employeeId", label: "For", type: "person", required: true }]} onSubmit={(v) => test.mutateAsync({ trigger: v.trigger, employeeId: v.employeeId })}><FlaskConical />Test</FormButton><Button onClick={() => setEdit({ name: "", trigger: "employee.joined", conditions: {}, actions: [{ type: "notify_manager", params: {} } as Draft["actions"][number]], active: true })}><Plus />New automation</Button></>}>
      <Load q={q}>
        {({ rules, runs, letters }) => (
          <>
            <PageTabs tabs={[
              { key: "rules", name: "Automations", body: !rules.length ? <Panel><Empty icon={Zap} title="No automations yet" /></Panel> : (
                <div className="grid gap-4 md:grid-cols-2">
                  {rules.map((r) => (
                    <Panel key={r.id} title={r.name} hint={r.runs ? `Ran ${plural(r.runs, "time")}${r.lastRunAt ? `, last ${ago(r.lastRunAt)}` : ""}` : "Has not run yet"} action={<Switch aria-label={`${r.name} is ${r.active ? "on" : "off"}`} checked={r.active} onCheckedChange={(active) => toggle.mutate({ id: r.id, active })} />}>
                      <div className={cn("flex flex-col gap-2 text-sm", !r.active && "opacity-60")}>
                        <p className="flex items-center gap-2 rounded-xl bg-lavender px-3 py-2 font-medium text-lavender-ink"><Zap className="size-4 shrink-0" />{TRIGGER_NAMES[r.trigger as Trigger]}</p>
                        {Object.entries(r.conditions).some(([, v]) => v) && <div className="flex gap-1">{Object.entries(r.conditions).filter(([, v]) => v).map(([k, v]) => <Chip key={k}>Only {v}</Chip>)}</div>}
                        <ul className="flex flex-col gap-1.5 border-l-2 border-lavender pl-4">{r.actions.map((a, i) => <li key={i}>{ACTION_NAMES[a.type as Action]}<span className="text-muted-foreground">{[a.params.template, a.params.department, a.params.title].filter(Boolean).map((x) => `: ${x}`).join("")}</span></li>)}</ul>
                      </div>
                      <div className="mt-4 flex gap-1"><Button size="sm" variant="outline" onClick={() => setEdit(r)}><Pencil />Edit</Button><Confirm title="Delete this automation?" body={r.name} onYes={() => remove.mutate({ id: r.id })}><Trash2 />Delete</Confirm></div>
                    </Panel>
                  ))}
                </div>
              ) },
              { key: "history", name: "History", body: <Panel title="Last 100 runs" flush><DataTable rows={runs} search={(r) => `${r.rule} ${r.subject}`} empty="Nothing has run yet" columns={[{ key: "at", head: "Time", cell: (r) => fmtDateTime(r.at), value: (r) => r.at.toISOString() }, { key: "rule", head: "Automation", cell: (r) => <span className="font-medium">{r.rule || "Deleted"}</span>, value: (r) => r.rule }, { key: "subject", head: "About", cell: (r) => r.subject, value: (r) => r.subject }, { key: "log", head: "What it did", cell: (r) => <span className="block max-w-md text-xs whitespace-normal text-muted-foreground">{r.log.join(". ")}</span> }, { key: "s", head: "", cell: (r) => <Chip tone={r.status === "ok" ? "mint" : "pink"}>{r.status === "ok" ? "Worked" : "Failed"}</Chip> }]} /></Panel> },
            ]} />
            {edit && <Editor start={edit} letters={letters} onClose={() => setEdit(null)} />}
          </>
        )}
      </Load>
    </Page>
  );
}
