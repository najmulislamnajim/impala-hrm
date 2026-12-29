"use client";

import { BellRing, CheckCircle2, ClipboardCheck, Pencil, Play, Plus, Printer, Star, UserPlus } from "lucide-react";
import { useState } from "react";
import { RankBars } from "@/components/kit/charts";
import { Choice, Combo, Stars } from "@/components/kit/fields";
import { FormButton, Modal, type Field, type Values } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Meter, Page, PageTabs, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { useParam } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { addDays, fmtDateTime, fmtDay, today } from "@/lib/dates";
import { cn, num, pct, plural } from "@/lib/format";

const WHO: Record<string, string> = { self: "Self", manager: "Manager", peer: "Colleague", report: "Direct report" };
const TYPES = [{ value: "quarterly", label: "Quarterly" }, { value: "mid_year", label: "Mid-year" }, { value: "annual", label: "Annual" }, { value: "probation", label: "Probation" }];
const SCALE = ["", "Far below", "Below", "Meets", "Above", "Far above"];

function Write({ id, onClose }: { id: string; onClose: () => void }) {
  const org = useOrg();
  const q = api.reviews.form.useQuery({ responseId: id }, { retry: false });
  const submit = api.reviews.submit.useMutation({ onSuccess: onClose });
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [goals, setGoals] = useState<string[] | null>(null);
  const [kpis, setKpis] = useState<string[] | null>(null);
  return (
    <Modal open wide onClose={onClose} title={q.data ? (q.data.response.relation === "self" ? "Your own review" : `Review of ${org.nameOf(q.data.employeeId)}`) : "Review"} about={q.data && `${q.data.cycle.name}, due ${fmtDay(q.data.cycle.dueOn)}`}>
      <Load q={q}>
        {(f) => (
          <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); submit.mutate({ responseId: id, ratings, answers, ...(f.goals.length ? { goalIds: goals ?? f.linkedGoals } : {}), ...(f.kpis.length ? { kpiIds: kpis ?? f.linkedKpis } : {}) }); }}>
            {!["self", "manager"].includes(f.response.relation) && <p className="rounded-xl bg-lavender px-3 py-2 text-sm text-lavender-ink">{org.nameOf(f.employeeId)} sees your answers without your name.</p>}
            <ul className="divide-y rounded-xl border">{f.criteria.map((c) => <li key={c.name} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"><span className="text-sm font-medium">{c.name}</span><span className="flex items-center gap-3"><span className="w-20 text-right text-xs text-muted-foreground">{SCALE[ratings[c.name] ?? 0]}</span><Stars label={c.name} value={ratings[c.name] ?? 0} onChange={(v) => setRatings({ ...ratings, [c.name]: v })} /></span></li>)}</ul>
            {f.questions.map((x, i) => <div key={x} className="flex flex-col gap-1.5"><Label htmlFor={`q${i}`}>{x}</Label><Textarea id={`q${i}`} rows={3} className="bg-card" value={answers[x] ?? ""} onChange={(e) => setAnswers({ ...answers, [x]: e.target.value })} /></div>)}
            {(f.goals.length > 0 || f.kpis.length > 0) && <div className="grid gap-4 sm:grid-cols-2">{f.goals.length > 0 && <div className="flex flex-col gap-1.5"><Label htmlFor="rg">Goals to discuss</Label><Combo id="rg" multiple value={goals ?? f.linkedGoals} onChange={setGoals} options={f.goals.map((g) => ({ value: g.id, label: g.title }))} /></div>}{f.kpis.length > 0 && <div className="flex flex-col gap-1.5"><Label htmlFor="rk">KPIs to discuss</Label><Combo id="rk" multiple value={kpis ?? f.linkedKpis} onChange={setKpis} options={f.kpis.map((g) => ({ value: g.id, label: g.name }))} /></div>}</div>}
            <div className="flex items-center justify-end gap-3"><span className="text-xs text-muted-foreground">You can&apos;t change it after you send it.</span><Button type="submit" disabled={submit.isPending || f.criteria.some((c) => !ratings[c.name])}>Send review</Button></div>
          </form>
        )}
      </Load>
    </Modal>
  );
}

function Result({ id, onClose }: { id: string; onClose: () => void }) {
  const org = useOrg();
  const q = api.reviews.get.useQuery({ id }, { retry: false });
  const finish = api.reviews.finish.useMutation();
  const add = api.reviews.addReviewer.useMutation();
  return (
    <Modal open wide onClose={onClose} title={q.data ? `Review of ${org.nameOf(q.data.review.employeeId)}` : "Review"} about={q.data?.cycle.name}>
      <Load q={q}>
        {(r) => (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3"><Status value={r.review.status} />{r.review.status === "completed" && <span className="text-xs text-muted-foreground">Finished {fmtDateTime(r.review.completedAt)}</span>}</div>
            {!r.result ? <p className="rounded-xl bg-muted px-4 py-3 text-sm">You will see the result when your manager finishes this review.</p> : (
              <>
                <div className="grid gap-4 sm:grid-cols-[11rem_1fr]">
                  <div className="rounded-2xl bg-lavender p-4 text-center text-lavender-ink"><p className="text-4xl font-bold">{r.result.overall === null ? "-" : num(r.result.overall)}</p><p className="text-xs">of 5 overall</p><div className="mt-2 flex justify-center"><Stars value={r.result.overall ?? 0} /></div></div>
                  <RankBars max={5} items={r.result.bySource.filter((s) => s.score !== null).map((s) => ({ name: `${WHO[s.relation]} (${s.count})`, value: s.score! }))} />
                </div>
                <div className="thin-scroll overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2">Skill</th><th className="text-right">Self</th><th className="text-right">Others</th><th className="text-right">Difference</th></tr></thead><tbody>{r.result.byCriterion.map((c) => <tr key={c.name} className="border-b last:border-0"><td className="py-2 font-medium">{c.name}</td><td className="text-right tabular-nums">{c.self === null ? "-" : num(c.self)}</td><td className="text-right tabular-nums">{c.others === null ? "-" : num(c.others)}</td><td className={cn("text-right tabular-nums", c.gap !== null && Math.abs(c.gap) >= 1 && "font-semibold text-destructive")}>{c.gap === null ? "-" : `${c.gap > 0 ? "+" : ""}${num(c.gap)}`}</td></tr>)}</tbody></table></div>
              </>
            )}
            {r.review.summary && <div className="rounded-xl bg-mint/60 p-4 text-sm"><p className="font-semibold">Manager&apos;s summary</p><p className="mt-1 whitespace-pre-line">{r.review.summary}</p>{r.review.strengths && <p className="mt-2"><span className="font-semibold">Strengths: </span>{r.review.strengths}</p>}{r.review.growth && <p className="mt-2"><span className="font-semibold">To grow: </span>{r.review.growth}</p>}</div>}
            {(r.goals.length > 0 || r.kpis.length > 0) && <div><h3 className="mb-2 text-sm font-semibold">Linked goals and KPIs</h3><ul className="flex flex-col gap-2 text-sm">{r.goals.map((g) => <li key={g.id} className="grid grid-cols-[1fr_8rem_3rem] items-center gap-3"><span>{g.title}</span><Meter value={g.progress} /><span className="text-right">{g.progress}%</span></li>)}</ul><div className="mt-2 flex flex-wrap gap-1">{r.kpis.map((k) => <Chip key={k.id} tone="sky">{k.name}</Chip>)}</div></div>}
            {r.responses.map((x) => <details key={x.id} className="rounded-xl border p-3 text-sm"><summary className="cursor-pointer font-medium">{WHO[x.relation]}{x.reviewerId && x.relation !== "self" && `: ${org.nameOf(x.reviewerId)}`}<span className="ml-2 text-xs font-normal text-muted-foreground">{fmtDateTime(x.submittedAt)}</span></summary><dl className="mt-3 flex flex-col gap-3">{Object.entries(x.answers).filter(([, a]) => a).map(([k, a]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="whitespace-pre-line">{a}</dd></div>)}</dl></details>)}
            {r.waiting.length > 0 && <div><h3 className="mb-2 text-sm font-semibold">Still to come</h3><div className="flex flex-wrap gap-1.5">{r.waiting.map((w) => <Chip key={w.reviewerId + w.relation} tone="yellow">{org.nameOf(w.reviewerId)}, {WHO[w.relation].toLowerCase()}</Chip>)}</div></div>}
            <div className="no-print flex flex-wrap justify-end gap-2">
              {r.canFinish && <FormButton variant="outline" title="Ask someone else for feedback" columns={1} submit="Ask" fields={[{ name: "reviewerId", label: "Person", type: "person", required: true }]} onSubmit={(v) => add.mutateAsync({ reviewId: id, reviewerId: v.reviewerId })}><UserPlus />Add a reviewer</FormButton>}
              {r.canFinish && <FormButton title="Finish this review" about="The employee sees the scores and your words." submit="Finish and share" columns={1} fields={[{ name: "summary", label: "Summary", type: "textarea", required: true }, { name: "strengths", label: "Strengths", type: "textarea", rows: 2 }, { name: "growth", label: "Where to grow", type: "textarea", rows: 2 }]} onSubmit={(v) => finish.mutateAsync({ id, summary: v.summary, strengths: v.strengths, growth: v.growth })}><CheckCircle2 />Finish review</FormButton>}
              <Button variant="ghost" onClick={() => window.print()}><Printer />Print</Button>
            </div>
          </>
        )}
      </Load>
    </Modal>
  );
}

export default function ReviewsPage() {
  const [me, org] = [useMe(), useOrg()];
  const [form, setForm] = useParam("form");
  const [open, setOpen] = useParam("review");
  const [cycleId, setCycle] = useState("");
  const q = api.reviews.list.useQuery();
  const start = api.reviews.startCycle.useMutation();
  const change = api.reviews.updateCycle.useMutation();
  const remind = api.reviews.remind.useMutation();
  const saveTemplate = api.meetings.saveTemplate.useMutation();
  const manage = me.can("performance.manage");
  const template: Field[] = [{ name: "name", label: "Name", required: true, wide: true }, { name: "criteria", label: "Skills to rate, one on each line", type: "textarea", rows: 6, required: true, hint: "Add a weight after a comma, such as: Quality of work, 3" }, { name: "questions", label: "Questions, one on each line", type: "textarea", rows: 5, required: true }];
  const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
  const sendTemplate = (id?: string) => (v: Values) => saveTemplate.mutateAsync({ id, name: v.name, kind: "review", questions: lines(v.questions), criteria: lines(v.criteria).map((x) => { const m = /^(.*?),\s*(\d+)$/.exec(x); return { name: m?.[1] ?? x, weight: Math.min(10, Math.max(1, Number(m?.[2] ?? 1))) }; }) });
  return (
    <Page title="Reviews" about="Self, manager and 360 feedback in one place." actions={manage && <FormButton title="Start a review cycle" about="Everyone chosen gets a self review, and their manager gets one too." submit="Start cycle" fields={[{ name: "name", label: "Name", required: true, wide: true }, { name: "type", label: "Type", type: "select", required: true, options: TYPES }, { name: "templateId", label: "Template", type: "select", required: true, options: (q.data?.templates ?? []).map((t) => ({ value: t.id, label: t.name })) }, { name: "startsOn", label: "Starts", type: "date", required: true }, { name: "dueOn", label: "Deadline", type: "date", required: true }, { name: "departmentIds", label: "Departments", type: "multi", options: org.deptOptions, hint: "Leave empty for everyone", wide: true }, { name: "peers", label: "Ask colleagues and direct reports too", type: "switch", wide: true }]} initial={{ type: "quarterly", startsOn: today(), dueOn: addDays(today(), 21), peers: true, templateId: q.data?.templates[0]?.id }} onSubmit={(v) => start.mutateAsync(v as Parameters<typeof start.mutateAsync>[0])}><Play />Start a cycle</FormButton>}>
      <Load q={q}>
        {({ cycles, templates, reviews, todo }) => {
          const cycle = cycles.find((c) => c.id === cycleId) ?? cycles[0];
          const rows = reviews.filter((r) => r.cycleId === cycle?.id);
          const done = rows.filter((r) => r.status === "completed").length;
          const team = me.role.scope !== "self";
          return (
            <>
              <PageTabs tabs={[
                { key: "todo", name: "To write", count: todo.length, body: <Panel title="Your review forms">{!todo.length ? <Empty icon={ClipboardCheck} title="Nothing to write now" /> : <ul className="divide-y">{todo.map((t) => <li key={t.responseId} className="flex items-center gap-4 py-3"><div className="min-w-0 flex-1"><Person id={t.employeeId} sub={t.cycle} /></div><Chip tone="lavender">{t.relation === "self" ? "Your own review" : `As ${WHO[t.relation].toLowerCase()}`}</Chip><span className={cn("hidden text-xs sm:block", t.dueOn < today() ? "font-semibold text-destructive" : "text-muted-foreground")}>Due {fmtDay(t.dueOn)}</span><Button size="sm" onClick={() => setForm(t.responseId)}>Write</Button></li>)}</ul>}</Panel> },
                { key: "mine", name: "About you", body: <Panel title="Your reviews" flush><DataTable rows={reviews.filter((r) => r.employeeId === me.id)} onRow={(r) => setOpen(r.id)} empty="No reviews about you yet" columns={[{ key: "c", head: "Cycle", cell: (r) => <span className="font-medium">{cycles.find((c) => c.id === r.cycleId)?.name}</span> }, { key: "s", head: "Status", cell: (r) => <Status value={r.status} name={r.status === "open" ? "In progress" : undefined} /> }, { key: "sc", head: "Score", right: true, cell: (r) => (r.score === null ? "" : `${num(r.score)} of 5`) }]} /></Panel> },
                { key: "team", name: "Team", show: team, body: (
                  <>
                    <div className="flex flex-wrap items-center gap-2"><Choice label="Cycle" className="w-64" value={cycle?.id ?? ""} options={cycles.map((c) => ({ value: c.id, label: c.name }))} onChange={setCycle} />{cycle && <Status value={cycle.status === "active" ? "live" : "closed"} name={cycle.status === "active" ? `Due ${fmtDay(cycle.dueOn)}` : "Closed"} />}<span className="ml-auto flex gap-2">{cycle?.status === "active" && <Button variant="outline" disabled={remind.isPending} onClick={() => remind.mutate({ cycleId: cycle.id })}><BellRing />Remind</Button>}{manage && cycle && <FormButton variant="outline" title="Change this cycle" columns={1} fields={[{ name: "dueOn", label: "Deadline", type: "date", required: true }, { name: "status", label: "Status", type: "select", required: true, options: [{ value: "active", label: "Open" }, { value: "closed", label: "Closed" }] }]} initial={cycle} onSubmit={(v) => change.mutateAsync({ id: cycle.id, dueOn: v.dueOn, status: v.status })}><Pencil />Change</FormButton>}</span></div>
                    <Stats><Stat icon={CheckCircle2} name="Finished" value={`${pct(done, rows.length)}%`} sub={`${done} of ${rows.length}`} tone="mint" /><Stat icon={ClipboardCheck} name="Self reviews" value={rows.filter((r) => r.self).length} sub={`of ${rows.length}`} tone="lavender" /><Stat icon={ClipboardCheck} name="Manager reviews" value={rows.filter((r) => r.manager).length} sub={`of ${rows.length}`} tone="sky" /><Stat icon={Star} name="Overdue" value={rows.filter((r) => r.late).length} tone="pink" /></Stats>
                    <Panel title={cycle?.name ?? "No cycle"} flush><DataTable rows={rows} file="reviews" onRow={(r) => setOpen(r.id)} search={(r) => org.nameOf(r.employeeId)} columns={[{ key: "w", head: "Person", cell: (r) => <Person id={r.employeeId} />, value: (r) => org.nameOf(r.employeeId) }, { key: "m", head: "Manager", cell: (r) => org.nameOf(r.managerId), value: (r) => org.nameOf(r.managerId) }, { key: "f", head: "Forms", cell: (r) => <span className="flex items-center gap-2"><Meter className="w-24" value={pct(r.submitted, r.asked)} /><span className="text-xs">{r.submitted}/{r.asked}</span></span>, value: (r) => r.submitted }, { key: "s", head: "Status", cell: (r) => <Status value={r.late ? "overdue" : r.status} name={r.late ? "Overdue" : r.status === "open" ? "In progress" : undefined} />, value: (r) => r.status }, { key: "sc", head: "Score", right: true, cell: (r) => (r.score === null ? "" : num(r.score)), value: (r) => r.score }]} /></Panel>
                  </>
                ) },
                { key: "templates", name: "Templates", show: manage, body: <Panel title="Review templates" action={<FormButton size="sm" title="New template" fields={template} onSubmit={sendTemplate()}><Plus />New template</FormButton>}><div className="grid gap-3 md:grid-cols-2">{templates.map((t) => <div key={t.id} className="rounded-xl border p-4"><div className="flex items-center justify-between"><p className="text-sm font-semibold">{t.name}</p><FormButton size="icon-sm" variant="ghost" title="Edit template" fields={template} initial={{ name: t.name, criteria: t.criteria.map((c) => `${c.name}, ${c.weight}`).join("\n"), questions: t.questions.join("\n") }} onSubmit={sendTemplate(t.id)}><Pencil /><span className="sr-only">Edit</span></FormButton></div><div className="mt-2 flex flex-wrap gap-1">{t.criteria.map((c) => <Chip key={c.name} tone="lavender">{c.name} ×{c.weight}</Chip>)}</div><p className="mt-2 text-xs text-muted-foreground">{plural(t.questions.length, "question")}</p></div>)}</div></Panel> },
              ]} />
            </>
          );
        }}
      </Load>
      {form && <Write key={form} id={form} onClose={() => setForm("")} />}
      {open && <Result key={open} id={open} onClose={() => setOpen("")} />}
    </Page>
  );
}
