"use client";

import { Gavel, HeartPulse, Mail, Pencil, Phone, Plus, Scale, Send, Wallet } from "lucide-react";
import { toOptions } from "@/components/kit/fields";
import { FormButton, type Field, type Values } from "@/components/kit/form";
import { Face, Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Page, PageTabs, Panel, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { api, type Out } from "@/lib/api";
import { fmtDateTime, fmtDay } from "@/lib/dates";
import { cn, num } from "@/lib/format";

type Data = Out["services"]["overview"];
const SERVICE = { wellbeing: { name: "Wellbeing", icon: HeartPulse, about: "Workshops, training and stress checks", kinds: ["Workshop", "Training", "Advice"] }, payroll: { name: "Payroll", icon: Wallet, about: "Experts who check tax, funds and bank files", kinds: ["Review", "Advice", "Filing"] }, hr: { name: "HR partner", icon: Scale, about: "Part-time HR and labour law help", kinds: ["Advice", "Contract", "Hearing", "Policy"] } } as const;
type Key = keyof typeof SERVICE;
const FACTORS = ["Demands", "Control", "Support", "Relationships", "Role", "Change"];
const ITEM = [{ value: "planned", label: "Planned" }, { value: "in_progress", label: "In progress" }, { value: "done", label: "Done" }];
const STAGE = [{ value: "show_cause", label: "Show-cause notice" }, { value: "reply", label: "Reply received" }, { value: "hearing", label: "Hearing" }, { value: "decision", label: "Decision" }, { value: "closed", label: "Closed" }];
const PARTNER: Field[] = [{ name: "name", label: "Name", required: true }, { name: "title", label: "Title", required: true }, { name: "email", label: "Email", type: "email" }, { name: "phone", label: "Phone" }, { name: "bio", label: "About", type: "textarea", rows: 2 }];

function Service({ k, d }: { k: Key; d: Data }) {
  const manage = useMe().can("services.manage");
  const org = useOrg();
  const s = SERVICE[k];
  const save = api.services.savePartner.useMutation();
  const request = api.services.request.useMutation();
  const update = api.services.updateItem.useMutation();
  const send = (id?: string) => (v: Values) => save.mutateAsync({ id, service: k, name: v.name, title: v.title, email: v.email, phone: v.phone, bio: v.bio });
  const items = d.items.filter((i) => i.service === k);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_2fr]">
      <Panel title="Your contacts" action={manage && <FormButton size="sm" variant="ghost" title="Add a partner" fields={PARTNER} onSubmit={send()}><Plus />Add</FormButton>}><ul className="flex flex-col gap-4">{d.partners.filter((p) => p.service === k).map((p) => <li key={p.id} className="flex gap-3"><Face name={p.name} /><div className="min-w-0 flex-1 text-sm"><p className="font-semibold">{p.name}</p><p className="text-xs text-muted-foreground">{p.title}</p><p className="mt-1.5">{p.bio}</p><div className="mt-2 flex flex-col gap-1 text-xs">{p.email && <a href={`mailto:${p.email}`} className="flex items-center gap-1.5 hover:underline"><Mail className="size-3.5" />{p.email}</a>}{p.phone && <span className="flex items-center gap-1.5"><Phone className="size-3.5" />{p.phone}</span>}</div></div>{manage && <FormButton size="icon-sm" variant="ghost" title="Edit partner" fields={PARTNER} initial={p} onSubmit={send(p.id)}><Pencil /><span className="sr-only">Edit</span></FormButton>}</li>)}</ul></Panel>
      <Panel title="Requests and plans" action={<FormButton size="sm" title={`Ask ${s.name.toLowerCase()}`} submit="Send request" fields={[{ name: "kind", label: "Type", type: "select", required: true, options: toOptions(s.kinds) }, { name: "dueOn", label: "Needed by", type: "date" }, { name: "title", label: "What do you need", required: true, wide: true }, { name: "detail", label: "Details", type: "textarea" }]} initial={{ kind: s.kinds[0] }} onSubmit={(v) => request.mutateAsync({ service: k, kind: v.kind, title: v.title, detail: v.detail, dueOn: v.dueOn || null })}><Send />New request</FormButton>}>
        {!items.length ? <Empty icon={s.icon} title="Nothing here yet" /> : <ul className="divide-y">{items.map((i) => <li key={i.id} className="flex flex-wrap items-start gap-3 py-3"><div className="min-w-56 flex-1 text-sm"><p className="font-semibold">{i.title}</p><p className="text-muted-foreground">{i.detail}</p>{i.reply && <p className="mt-1.5 rounded-lg bg-mint px-3 py-1.5 text-mint-ink">{i.reply}</p>}<p className="mt-1 text-xs text-muted-foreground">{org.nameOf(i.requestedById)}{i.dueOn && `, ${fmtDay(i.dueOn)}`}</p></div><Chip>{i.kind}</Chip><Status value={i.status} />{manage && <FormButton size="sm" variant="outline" title="Update this request" columns={1} fields={[{ name: "status", label: "Status", type: "select", required: true, options: ITEM }, { name: "reply", label: "Answer", type: "textarea" }, { name: "dueOn", label: "Date", type: "date" }]} initial={i} onSubmit={(v) => update.mutateAsync({ id: i.id, status: v.status, reply: v.reply, dueOn: v.dueOn || null })}>Update</FormButton>}</li>)}</ul>}
      </Panel>
    </div>
  );
}

function Stress({ d }: { d: Data }) {
  const org = useOrg();
  const save = api.services.saveStress.useMutation();
  return (
    <Panel title="Stress risk by department" hint="1 is a high risk and 5 is healthy" flush action={<FormButton size="sm" variant="outline" title="Stress risk check" fields={[{ name: "departmentId", label: "Department", type: "select", required: true, options: org.deptOptions, wide: true }, ...FACTORS.map((f): Field => ({ name: f, label: f, type: "rating", required: true })), { name: "actions", label: "What we will do", type: "textarea", rows: 2 }]} onSubmit={(v) => save.mutateAsync({ departmentId: v.departmentId, scores: Object.fromEntries(FACTORS.map((f) => [f, v[f]])), actions: v.actions })}><Plus />New check</FormButton>}>
      <DataTable rows={d.stress} empty="No checks yet" columns={[{ key: "d", head: "Department", cell: (s) => <span className="font-medium">{org.deptOf(s.departmentId)}</span>, value: (s) => org.deptOf(s.departmentId) }, { key: "t", head: "Date", cell: (s) => fmtDay(s.date), value: (s) => s.date }, ...FACTORS.map((f) => ({ key: f, head: f, cell: (s: Data["stress"][number]) => { const v = s.scores[f]; return v === undefined ? "" : <Chip tone={v < 3 ? "pink" : v < 3.5 ? "yellow" : "mint"}>{num(v)}</Chip>; }, value: (s: Data["stress"][number]) => s.scores[f] })), { key: "a", head: "Plan", cell: (s) => <span className="block max-w-56 text-xs whitespace-normal">{s.actions}</span> }]} />
    </Panel>
  );
}

function Cases({ d }: { d: Data }) {
  const me = useMe();
  const manage = me.can("services.manage");
  const open = api.services.openCase.useMutation();
  const move = api.services.moveCase.useMutation();
  const reply = api.services.replyCase.useMutation();
  return (
    <Panel title={manage ? "Disciplinary cases" : "Notices to you"} hint="Show-cause, reply, hearing, decision" action={manage && <FormButton size="sm" variant="outline" title="Send a show-cause notice" about="The employee is told at once and has seven days to reply." submit="Send notice" columns={1} fields={[{ name: "employeeId", label: "Employee", type: "person", required: true }, { name: "subject", label: "Subject", required: true }, { name: "detail", label: "What happened", type: "textarea", required: true }]} onSubmit={(v) => open.mutateAsync({ employeeId: v.employeeId, subject: v.subject, detail: v.detail })}><Gavel />New case</FormButton>}>
      {!d.cases.length ? <Empty icon={Gavel} title="No cases" /> : <ul className="flex flex-col gap-4">{d.cases.map((c) => { const at = STAGE.findIndex((s) => s.value === c.stage); return (
        <li key={c.id} className="rounded-2xl border p-4">
          <div className="flex flex-wrap items-center gap-3"><div className="w-52"><Person id={c.employeeId} link={manage} /></div><div className="min-w-48 flex-1 text-sm"><p className="font-semibold">{c.subject}</p><p className="text-muted-foreground">{c.detail}</p></div>{c.stage !== "closed" && manage && <FormButton size="sm" title="Move this case" columns={1} fields={[{ name: "stage", label: "Step", type: "select", required: true, options: STAGE }, { name: "note", label: "What happened", type: "textarea", required: true }, { name: "outcome", label: "Outcome", type: "textarea", show: (v) => v.stage === "decision" || v.stage === "closed" }]} initial={{ stage: STAGE[Math.min(at + 1, 4)].value, outcome: c.outcome }} onSubmit={(v) => move.mutateAsync({ id: c.id, stage: v.stage, note: v.note, outcome: v.outcome })}>Next step</FormButton>}{c.employeeId === me.id && c.stage === "show_cause" && <FormButton size="sm" title="Your reply" about={`Reply by ${fmtDay(c.replyDueOn)}.`} submit="Send reply" columns={1} fields={[{ name: "body", label: "Your side", type: "textarea", rows: 7, required: true }]} onSubmit={(v) => reply.mutateAsync({ id: c.id, body: v.body })}>Reply</FormButton>}</div>
          <ol className="mt-4 grid grid-cols-5 gap-1.5">{STAGE.map((s, i) => <li key={s.value}><div className={cn("h-1.5 rounded-full", i <= at ? "bg-primary" : "bg-muted")} /><span className={cn("text-xs", i === at ? "font-semibold" : "text-muted-foreground")}>{s.label}</span></li>)}</ol>
          {c.outcome && <p className="mt-3 text-sm"><span className="font-semibold">Outcome: </span>{c.outcome}</p>}
          <details className="mt-3 text-sm"><summary className="cursor-pointer text-xs text-muted-foreground">History</summary><ul className="mt-2 flex flex-col gap-2 border-l pl-3">{c.history.map((h, i) => <li key={i}><p className="whitespace-pre-line">{h.text}</p><p className="text-xs text-muted-foreground">{h.by}, {fmtDateTime(new Date(h.at))}</p></li>)}</ul></details>
        </li>
      ); })}</ul>}
    </Panel>
  );
}

export default function ServicesPage() {
  const manage = useMe().can("services.manage");
  const q = api.services.overview.useQuery();
  return (
    <Page title="Service partners" about="Outside experts who work with you.">
      <Load q={q}>{(d) => <PageTabs tabs={[...(Object.keys(SERVICE) as Key[]).map((k) => ({ key: k, name: SERVICE[k].name, body: <><p className="text-sm text-muted-foreground">{SERVICE[k].about}</p><Service k={k} d={d} />{k === "wellbeing" && manage && <Stress d={d} />}{k === "hr" && (manage || d.cases.length > 0) && <Cases d={d} />}</> }))]} />}</Load>
    </Page>
  );
}
