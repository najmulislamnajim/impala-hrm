"use client";

import { ArrowDown, ArrowUp, BellRing, Copy, Download, Eye, EyeOff, GripVertical, ListChecks, MessageSquareText, Pencil, Plus, Send, Smile, Star, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Lines, RankBars } from "@/components/kit/charts";
import { Choice, Combo, DatePick } from "@/components/kit/fields";
import { Modal } from "@/components/kit/form";
import { useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Meter, Page, PageTabs, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { csv, download } from "@/components/kit/table";
import { useParam } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, type Out } from "@/lib/api";
import { fmtDay, fmtShort, dayOf, today } from "@/lib/dates";
import { cn, num, pct, plural } from "@/lib/format";

type Survey = Out["surveys"]["list"]["surveys"][number];
type Question = Survey["questions"][number];
type Draft = Pick<Survey, "title" | "description" | "kind" | "series" | "questions" | "anonymous" | "audience" | "dueOn"> & { id?: string; template?: boolean };
type Answers = Record<string, string | number>;
const KINDS = { rating: { name: "Rating, 1 to 5", icon: Star }, choice: { name: "Multiple choice", icon: ListChecks }, text: { name: "Written answer", icon: MessageSquareText } } as const;
const key = () => Math.random().toString(36).slice(2, 10);
const make = (type: Question["type"]): Question => ({ id: key(), type, text: "", ...(type === "choice" ? { options: ["", ""] } : {}) });
const blank = (kind: Draft["kind"]): Draft => ({ title: "", description: "", kind, series: null, questions: kind === "pulse" ? [{ id: key(), type: "rating", text: "How was your week at work?" }] : [make("rating")], anonymous: true, audience: { type: "all", ids: [] }, dueOn: null });

function Questions({ questions, answers, onChange }: { questions: Question[]; answers: Answers; onChange: (a: Answers) => void }) {
  return (
    <ol className="flex flex-col gap-5">
      {questions.map((q, i) => (
        <li key={q.id} className="flex flex-col gap-2">
          <p className="text-sm font-semibold" id={`q-${q.id}`}>{i + 1}. {q.text || "Untitled question"}</p>
          {q.type === "rating" && <div role="radiogroup" aria-labelledby={`q-${q.id}`}><div className="flex gap-2">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={answers[q.id] === n} onClick={() => onChange({ ...answers, [q.id]: n })} className={cn("size-11 rounded-xl border bg-card text-sm font-semibold transition hover:border-ring", answers[q.id] === n && "border-primary bg-primary text-primary-foreground")}>{n}</button>)}</div><div className="mt-1 flex w-63 justify-between text-xs text-muted-foreground"><span>Not at all</span><span>Very much</span></div></div>}
          {q.type === "choice" && <div role="radiogroup" aria-labelledby={`q-${q.id}`} className="flex flex-col gap-1.5">{(q.options ?? []).filter(Boolean).map((o) => <button key={o} type="button" role="radio" aria-checked={answers[q.id] === o} onClick={() => onChange({ ...answers, [q.id]: o })} className={cn("rounded-xl border bg-card px-3 py-2 text-left text-sm hover:border-ring", answers[q.id] === o && "border-primary bg-lavender font-medium text-lavender-ink")}>{o}</button>)}</div>}
          {q.type === "text" && <Textarea aria-labelledby={`q-${q.id}`} rows={3} className="bg-card" value={String(answers[q.id] ?? "")} onChange={(e) => onChange({ ...answers, [q.id]: e.target.value })} placeholder="You can leave this empty" />}
        </li>
      ))}
    </ol>
  );
}

function Answer({ s, onClose }: { s: Out["surveys"]["list"]["todo"][number]; onClose: () => void }) {
  const [answers, setAnswers] = useState<Answers>({});
  const send = api.surveys.answer.useMutation({ onSuccess: onClose });
  const left = s.questions.filter((q) => q.type !== "text" && answers[q.id] === undefined).length;
  return (
    <Modal open wide onClose={onClose} title={s.title} about={s.description || undefined}>
      <p className="flex items-center gap-2 rounded-xl bg-mint px-3 py-2 text-sm text-mint-ink"><EyeOff className="size-4 shrink-0" />{s.anonymous ? "Your answers are anonymous. Your name is not saved with them." : "Your name is saved with your answers."}</p>
      <Questions questions={s.questions} answers={answers} onChange={setAnswers} />
      <div className="flex items-center justify-end gap-3"><span className="text-xs text-muted-foreground">{left ? `${plural(left, "question")} left` : "Ready to send"}</span><Button disabled={left > 0 || send.isPending} onClick={() => send.mutate({ id: s.id, answers })}><Send />Send answers</Button></div>
    </Modal>
  );
}

function Builder({ start, onClose }: { start: Draft; onClose: () => void }) {
  const org = useOrg();
  const [d, setD] = useState(start);
  const [preview, setPreview] = useState(false);
  const [answers, setAnswers] = useState<Answers>({});
  const [drag, setDrag] = useState<string>("");
  const [over, setOver] = useState(-1);
  const save = api.surveys.save.useMutation();
  const launch = api.surveys.launch.useMutation();
  const setQ = (i: number, p: Partial<Question>) => setD({ ...d, questions: d.questions.map((q, n) => (n === i ? { ...q, ...p } : q)) });
  const move = (from: number, to: number) => { if (to < 0 || to >= d.questions.length) return; const x = [...d.questions]; const [m] = x.splice(from, 1); x.splice(to, 0, m); setD({ ...d, questions: x }); };
  const drop = (to: number) => {
    setOver(-1);
    if (drag.startsWith("new:")) { const x = [...d.questions]; x.splice(to, 0, make(drag.slice(4) as Question["type"])); setD({ ...d, questions: x }); }
    else if (drag) { const from = Number(drag); move(from, from < to ? to - 1 : to); }
    setDrag("");
  };
  const ready = d.title.trim().length >= 3 && d.questions.length > 0 && d.questions.every((q) => q.text.trim().length >= 3 && (q.type !== "choice" || (q.options ?? []).filter((o) => o.trim()).length >= 2)) && (d.audience.type === "all" || d.audience.ids.length > 0);
  const body = () => ({ id: d.id, title: d.title, description: d.description, kind: d.kind, series: d.series || null, anonymous: d.anonymous, audience: d.audience, dueOn: d.dueOn, template: Boolean(d.template), questions: d.questions.map((q) => ({ ...q, options: q.type === "choice" ? (q.options ?? []).filter((o) => o.trim()) : undefined })) });
  const gap = (i: number) => <div key={`g${i}`} onDragOver={(e) => { e.preventDefault(); setOver(i); }} onDragLeave={() => setOver(-1)} onDrop={() => drop(i)} className={cn("rounded-lg transition-all", drag ? "h-5" : "h-2", over === i && "h-10 border-2 border-dashed border-ring bg-lavender")} />;
  const busy = save.isPending || launch.isPending;
  return (
    <Modal open wide onClose={onClose} title={d.id ? "Edit survey" : d.template ? "New template" : d.kind === "pulse" ? "New pulse survey" : "New survey"}>
      <div className="flex justify-end"><Button size="sm" variant="outline" onClick={() => setPreview(!preview)}>{preview ? <Pencil /> : <Eye />}{preview ? "Back to editing" : "Preview"}</Button></div>
      {preview ? <div className="rounded-2xl bg-aurora p-5"><div className="rounded-2xl bg-card p-5 shadow-card"><h3 className="text-lg font-bold">{d.title || "Untitled survey"}</h3><p className="mb-5 text-sm text-muted-foreground">{d.description}</p><Questions questions={d.questions} answers={answers} onChange={setAnswers} /></div></div> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="s-t">Title</Label><Input id="s-t" className="h-9 bg-card" value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} /></div>
            <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="s-d">Short introduction</Label><Textarea id="s-d" rows={2} className="bg-card" value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="s-a">Send to</Label><Choice id="s-a" value={d.audience.type} options={[{ value: "all", label: "Everyone" }, { value: "departments", label: "Some departments" }, { value: "team", label: "A manager's team" }]} onChange={(type) => setD({ ...d, audience: { type: type as Draft["audience"]["type"], ids: [] } })} /></div>
            {d.audience.type === "all" ? <div className="flex flex-col gap-1.5"><Label htmlFor="s-due">Closes on</Label><DatePick id="s-due" clear min={today()} value={d.dueOn ?? ""} onChange={(v) => setD({ ...d, dueOn: v || null })} /></div> : <div className="flex flex-col gap-1.5"><Label htmlFor="s-ids">{d.audience.type === "team" ? "Managers" : "Departments"}</Label><Combo id="s-ids" multiple value={d.audience.ids} options={d.audience.type === "departments" ? org.deptOptions : org.people.filter((p) => org.people.some((x) => x.managerId === p.id)).map((p) => ({ value: p.id, label: p.name, hint: p.title }))} onChange={(ids) => setD({ ...d, audience: { ...d.audience, ids } })} /></div>}
            <label className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm sm:col-span-2"><span><span className="font-medium">Anonymous</span><span className="block text-xs text-muted-foreground">Names are not saved, and results stay hidden until 5 people answer.</span></span><Switch checked={d.anonymous} onCheckedChange={(anonymous) => setD({ ...d, anonymous })} /></label>
          </div>
          <div className="grid gap-4 sm:grid-cols-[11rem_1fr]">
            <div><p className="mb-2 text-xs text-muted-foreground">Drag a question in, or click it</p><div className="flex flex-col gap-2">{Object.entries(KINDS).map(([t, k]) => <button key={t} type="button" draggable onDragStart={() => setDrag(`new:${t}`)} onDragEnd={() => setDrag("")} onClick={() => setD({ ...d, questions: [...d.questions, make(t as Question["type"])] })} className="flex cursor-grab items-center gap-2 rounded-xl border bg-card px-3 py-2.5 text-left text-sm font-medium shadow-sm hover:border-ring"><k.icon className="size-4 text-primary" />{k.name}</button>)}</div></div>
            <div>
              {gap(0)}
              {d.questions.map((q, i) => {
                const K = KINDS[q.type];
                return (
                  <div key={q.id}>
                    <div draggable onDragStart={(e) => { if ((e.target as HTMLElement).tagName === "INPUT") return; setDrag(String(i)); }} onDragEnd={() => setDrag("")} className="rounded-xl border bg-card p-3 shadow-sm">
                      <div className="flex items-center gap-2"><GripVertical className="size-4 shrink-0 cursor-grab text-muted-foreground" /><K.icon className="size-4 shrink-0 text-primary" /><Input aria-label={`Question ${i + 1}`} placeholder="Write the question" className="h-9" value={q.text} onChange={(e) => setQ(i, { text: e.target.value })} /><Button size="icon-xs" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp /></Button><Button size="icon-xs" variant="ghost" aria-label="Move down" disabled={i === d.questions.length - 1} onClick={() => move(i, i + 1)}><ArrowDown /></Button><Button size="icon-xs" variant="ghost" aria-label="Remove question" onClick={() => setD({ ...d, questions: d.questions.filter((_, n) => n !== i) })}><X /></Button></div>
                      {q.type === "choice" && <div className="mt-2 flex flex-col gap-1.5 pl-12">{(q.options ?? []).map((o, n) => <div key={n} className="flex gap-1"><Input aria-label={`Option ${n + 1}`} placeholder={`Option ${n + 1}`} value={o} onChange={(e) => setQ(i, { options: q.options!.map((x, m) => (m === n ? e.target.value : x)) })} /><Button size="icon-sm" variant="ghost" aria-label="Remove option" disabled={(q.options?.length ?? 0) <= 2} onClick={() => setQ(i, { options: q.options!.filter((_, m) => m !== n) })}><X /></Button></div>)}<Button size="xs" variant="ghost" className="self-start" onClick={() => setQ(i, { options: [...(q.options ?? []), ""] })}><Plus />Option</Button></div>}
                    </div>
                    {gap(i + 1)}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
      <div className="flex justify-end gap-2 border-t pt-4"><Button variant="outline" disabled={!ready || busy} onClick={() => save.mutate(body(), { onSuccess: onClose })}>{d.template ? "Save template" : "Save draft"}</Button>{!d.template && <Button disabled={!ready || busy} onClick={() => save.mutate(body(), { onSuccess: (r) => launch.mutate({ id: r.id }, { onSuccess: onClose }) })}><Send />Send now</Button>}</div>
    </Modal>
  );
}

function Results({ id, onClose }: { id: string; onClose: () => void }) {
  const org = useOrg();
  const [dept, setDept] = useState("");
  const q = api.surveys.results.useQuery({ id, departmentId: dept }, { placeholderData: (o) => o });
  const remind = api.surveys.remind.useMutation();
  const close = api.surveys.close.useMutation();
  return (
    <Modal open wide onClose={onClose} title={q.data?.survey.title ?? "Results"} about={q.data && `${q.data.survey.anonymous ? "Anonymous" : "With names"}${q.data.survey.dueOn ? `, ${q.data.survey.status === "live" ? "closes" : "closed"} ${fmtDay(q.data.survey.dueOn)}` : ""}`}>
      <Load q={q}>
        {(r) => (
          <>
            <div className="flex flex-wrap items-center gap-2"><Choice label="Department" className="w-48" none="All departments" value={dept} options={org.deptOptions} onChange={setDept} /><span className="ml-auto flex gap-2">{r.survey.status === "live" && <><Button size="sm" variant="outline" disabled={remind.isPending} onClick={() => remind.mutate({ id })}><BellRing />Remind</Button><Confirm size="sm" title="Close this survey?" body="Nobody can answer after this." yes="Close survey" onYes={() => close.mutate({ id })}>Close survey</Confirm></>}<Button size="sm" variant="outline" disabled={r.hidden} onClick={() => download(`survey-${id.slice(0, 8)}.csv`, csv([["Question", "Answer", "Count", "Average"], ...r.questions.flatMap((x) => (x.type === "text" ? x.texts.map((t) => [x.text, t, 1, ""]) : x.spread.map((s) => [x.text, s.option, s.count, x.average])))]))}><Download />CSV</Button></span></div>
            <div><div className="mb-1 flex justify-between text-sm"><span>{r.answered} of {r.invited} answered</span><span className="font-semibold">{r.rate}%</span></div><Meter value={r.rate} /></div>
            {r.hidden ? <Empty icon={EyeOff} title="Results are hidden for now" body="At least 5 answers are needed, so nobody can be picked out." /> : r.questions.map((x, i) => (
              <section key={x.id} className="rounded-xl border p-4">
                <h3 className="mb-3 flex justify-between gap-3 text-sm font-semibold"><span>{i + 1}. {x.text}</span>{x.average !== null && <span className="shrink-0">{num(x.average)} of 5</span>}</h3>
                {x.type === "text" ? <ul className="flex max-h-52 flex-col gap-2 overflow-y-auto text-sm">{!x.texts.length && <li className="text-muted-foreground">No written answers.</li>}{x.texts.map((t, n) => <li key={n} className="rounded-lg bg-muted px-3 py-2">{t}</li>)}</ul> : <RankBars items={x.spread.map((s) => ({ name: x.type === "rating" ? plural(Number(s.option), "point") : s.option, value: s.count, note: `${pct(s.count, x.answers)}%` }))} />}
              </section>
            ))}
            {r.cycles.length > 1 && <section><h3 className="mb-2 text-sm font-semibold">Compared with earlier rounds</h3><Lines height={200} domain={[1, 5]} x="on" data={r.cycles.filter((c) => c.average !== null).map((c) => ({ on: c.on ? fmtShort(dayOf(c.on)) : "", average: c.average }))} series={[{ key: "average", name: "Average rating" }]} /><div className="thin-scroll mt-3 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2">Question</th>{r.cycles.map((c) => <th key={c.id} className="px-2 text-right">{c.on ? fmtShort(dayOf(c.on)) : ""}</th>)}</tr></thead><tbody>{r.questions.filter((x) => x.type === "rating").map((x) => <tr key={x.id} className="border-b last:border-0"><td className="py-2">{x.text}</td>{r.cycles.map((c) => { const v = c.questions.find((y) => y.text === x.text)?.average; return <td key={c.id} className="px-2 text-right tabular-nums">{v == null ? "-" : num(v)}</td>; })}</tr>)}</tbody></table></div></section>}
            {!r.survey.anonymous && r.waiting.length > 0 && <p className="text-xs text-muted-foreground">Still waiting for {r.waiting.map(org.nameOf).join(", ")}.</p>}
          </>
        )}
      </Load>
    </Modal>
  );
}

export default function SurveysPage() {
  const me = useMe();
  const manage = me.can("surveys.manage");
  const [answer, setAnswer] = useParam("answer");
  const [open, setOpen] = useParam("survey");
  const [edit, setEdit] = useState<Draft | null>(null);
  const q = api.surveys.list.useQuery();
  const launch = api.surveys.launch.useMutation();
  const copy = api.surveys.copy.useMutation();
  const remove = api.surveys.remove.useMutation();
  return (
    <Page title="Surveys" about="Ask, listen and compare over time." actions={manage && <><Button variant="outline" onClick={() => setEdit(blank("pulse"))}><Smile />Pulse survey</Button><Button onClick={() => setEdit(blank("survey"))}><Plus />New survey</Button></>}>
      <Load q={q}>
        {({ surveys, todo }) => {
          const s = todo.find((x) => x.id === answer);
          const sent = surveys.filter((x) => x.status === "live" || x.status === "closed");
          const drafts = surveys.filter((x) => x.status === "draft");
          const templates = surveys.filter((x) => x.status === "template");
          const invited = sent.reduce((a, x) => a + x.invited, 0);
          const drop = (x: Survey) => <Confirm size="icon-sm" title="Delete this?" body={x.title} onYes={() => remove.mutate({ id: x.id })}><Trash2 /><span className="sr-only">Delete</span></Confirm>;
          return (
            <>
              {manage && <Stats><Stat icon={Send} name="Open now" value={sent.filter((x) => x.status === "live").length} tone="mint" /><Stat icon={ListChecks} name="Answer rate" value={`${pct(sent.reduce((a, x) => a + x.answered, 0), invited)}%`} sub="All surveys" tone="lavender" /><Stat icon={Pencil} name="Drafts" value={drafts.length} tone="yellow" /><Stat icon={Copy} name="Templates" value={templates.length} tone="sky" /></Stats>}
              <PageTabs tabs={[
                { key: "todo", name: "For you", count: todo.length, body: <Panel title="Waiting for your answers">{!todo.length ? <Empty icon={Smile} title="You have answered everything" /> : <ul className="divide-y">{todo.map((x) => <li key={x.id} className="flex items-center gap-4 py-3"><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{x.title}</p><p className="text-xs text-muted-foreground">{plural(x.questions.length, "question")}{x.dueOn && `, open until ${fmtDay(x.dueOn)}`}{x.anonymous && ", anonymous"}</p></div><Button size="sm" onClick={() => setAnswer(x.id)}>Answer</Button></li>)}</ul>}</Panel> },
                { key: "sent", name: "Sent", show: manage, body: !sent.length ? <Panel><Empty title="Nothing sent yet" /></Panel> : <div className="grid gap-4 md:grid-cols-2">{sent.map((x) => <Panel key={x.id} title={x.title} hint={`${x.kind === "pulse" ? "Pulse, " : ""}${plural(x.questions.length, "question")}, sent ${x.launchedAt ? fmtDay(dayOf(x.launchedAt)) : ""}`} action={<Status value={x.status} name={x.status === "live" ? "Open" : undefined} />}><div className="mb-1 flex justify-between text-xs"><span>{x.answered} of {x.invited} answered</span><span className="font-semibold">{pct(x.answered, x.invited)}%</span></div><Meter value={pct(x.answered, x.invited)} /><div className="mt-4 flex gap-2"><Button size="sm" onClick={() => setOpen(x.id)}>See results</Button><Button size="sm" variant="ghost" disabled={copy.isPending} onClick={() => copy.mutate({ id: x.id })}><Copy />Run again</Button></div></Panel>)}</div> },
                { key: "drafts", name: "Drafts", count: drafts.length, show: manage, body: <Panel title="Drafts">{!drafts.length ? <Empty title="No drafts" /> : <ul className="divide-y">{drafts.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-3 py-3"><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{x.title}</p><p className="text-xs text-muted-foreground">{plural(x.questions.length, "question")}</p></div>{x.anonymous && <Chip>Anonymous</Chip>}<Button size="sm" variant="outline" onClick={() => setEdit(x)}><Pencil />Edit</Button><Confirm size="sm" variant="default" title="Send this survey?" body={`${x.title} goes to everyone in its audience. It can't be changed after that.`} yes="Send" onYes={() => launch.mutate({ id: x.id })}><Send />Send</Confirm>{drop(x)}</li>)}</ul>}</Panel> },
                { key: "templates", name: "Templates", show: manage, body: <><div className="flex justify-end"><Button size="sm" onClick={() => setEdit({ ...blank("survey"), template: true })}><Plus />New template</Button></div><div className="grid gap-4 md:grid-cols-3">{templates.map((x) => <Panel key={x.id} title={x.title} hint={plural(x.questions.length, "question")} action={drop(x)}><p className="line-clamp-3 min-h-10 text-sm text-muted-foreground">{x.description}</p><div className="mt-4 flex gap-2"><Button size="sm" onClick={() => setEdit({ ...x, id: undefined, template: false })}>Use this</Button><Button size="sm" variant="ghost" onClick={() => setEdit({ ...x, template: true })}><Pencil />Edit</Button></div></Panel>)}</div></> },
              ]} />
              {s && <Answer key={s.id} s={s} onClose={() => setAnswer("")} />}
            </>
          );
        }}
      </Load>
      {edit && <Builder start={edit} onClose={() => setEdit(null)} />}
      {open && manage && <Results key={open} id={open} onClose={() => setOpen("")} />}
    </Page>
  );
}
