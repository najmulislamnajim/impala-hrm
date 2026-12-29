"use client";

import { ArrowDown, ArrowUp, Award, BellRing, BookOpen, Clock, FileText, ListChecks, Pencil, PlayCircle, Plus, Route, Sparkles, Trash2, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Choice, Combo, SearchBox, toOptions } from "@/components/kit/fields";
import { blank, Fields, FormButton, Modal, type Field, typed, type Values } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Meter, Page, PageTabs, Panel, Stat, Stats } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { tone } from "@/components/kit/tone";
import { useParam } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, type Out } from "@/lib/api";
import { addDays, dayOf, fmtDay, today } from "@/lib/dates";
import { cn, pct, plural } from "@/lib/format";

type Course = Out["learning"]["list"]["courses"][number];
type Full = Out["learning"]["course"];
type Lesson = Pick<Full["lessons"][number], "title" | "kind" | "body" | "videoUrl" | "quiz"> & { id?: string };
const ICON = { text: FileText, video: PlayCircle, quiz: ListChecks };
const KINDS = [{ value: "text", label: "Reading" }, { value: "video", label: "Video" }, { value: "quiz", label: "Quiz" }];

function Card({ c, reasons, onEdit }: { c: Course; reasons?: string[]; onEdit?: () => void }) {
  const state = c.mine?.completedAt ? "Finished" : c.mine ? `${c.mine.progress}%` : "";
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border bg-card shadow-card">
      <div className={cn("flex h-24 items-end justify-between p-4", tone(c.color))}><BookOpen className="size-8" />{state && <Chip tone={c.mine?.completedAt ? "mint" : "gray"} className="bg-card">{state}</Chip>}</div>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex flex-wrap gap-1"><Chip>{c.category}</Chip>{c.required && <Chip tone="pink">Required</Chip>}{!c.published && <Chip tone="yellow">Draft</Chip>}</div>
        <h3 className="mt-2 text-sm font-semibold">{c.title}</h3>
        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{c.description}</p>
        {reasons && <ul className="mt-2 flex flex-col gap-0.5 text-xs text-primary">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
        <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground"><Clock className="size-3" />{c.minutes} min, {plural(c.lessons, "lesson")}, {c.language}</p>
        {c.mine && !c.mine.completedAt && <Meter className="mt-3" value={c.mine.progress} />}
        <div className="mt-auto flex gap-2 pt-4"><Button size="sm" variant={c.mine && !c.mine.completedAt ? "default" : "secondary"} className="flex-1" asChild><Link href={`/learning?course=${c.id}`}>{c.mine?.completedAt ? "Read again" : c.mine ? "Continue" : "Start"}</Link></Button>{onEdit && <Button size="icon-sm" variant="ghost" aria-label={`Edit ${c.title}`} onClick={onEdit}><Pencil /></Button>}</div>
      </div>
    </article>
  );
}

/** YouTube and Vimeo links play inside the lesson. Other links open in a new tab. */
const embed = (url: string) => {
  const yt = /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/))([\w-]{6,})/.exec(url)?.[1];
  const vm = /vimeo\.com\/(\d+)/.exec(url)?.[1];
  return yt ? `https://www.youtube-nocookie.com/embed/${yt}` : vm ? `https://player.vimeo.com/video/${vm}` : null;
};

function Player({ id, onClose }: { id: string; onClose: () => void }) {
  const q = api.learning.course.useQuery({ id }, { retry: false });
  const start = api.learning.start.useMutation();
  const done = api.learning.completeLesson.useMutation({ meta: { quiet: true } });
  const [at, setAt] = useState<number | null>(null);
  const [answers, setAnswers] = useState<number[]>([]);
  const [result, setResult] = useState<{ passed: boolean; score: number | null; wrong: number[]; finished: boolean } | null>(null);
  const go = (n: number) => { setAt(n); setAnswers([]); setResult(null); };
  return (
    <Modal open wide onClose={onClose} title={q.data?.title ?? "Course"} about={q.data?.description || undefined}>
      <Load q={q}>
        {(c) => {
          const ready = c.mine?.doneLessonIds ?? [];
          const n = at ?? Math.max(0, c.lessons.findIndex((l) => !ready.includes(l.id)));
          const l = c.lessons[n];
          if (!l) return <Empty title="This course has no lessons yet" />;
          const src = l.videoUrl ? embed(l.videoUrl) : null;
          if (!c.mine) return <><ol className="flex flex-col gap-2">{c.lessons.map((x, i) => { const I = ICON[x.kind]; return <li key={x.id} className="flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm"><I className="size-4 text-primary" />{i + 1}. {x.title}</li>; })}</ol><Button size="lg" disabled={start.isPending || !c.published} onClick={() => start.mutate({ id })}>Start this course</Button></>;
          return (
            <div className="grid gap-5 sm:grid-cols-[12rem_1fr]">
              <nav aria-label="Lessons"><Meter value={c.mine.progress} /><p className="mt-1 mb-3 text-xs text-muted-foreground">{c.mine.progress}% finished</p><ol className="flex flex-col gap-1">{c.lessons.map((x, i) => { const I = ready.includes(x.id) ? Award : ICON[x.kind]; return <li key={x.id}><button type="button" onClick={() => go(i)} aria-current={i === n} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-secondary", i === n && "bg-lavender font-semibold text-lavender-ink")}><I className={cn("size-3.5 shrink-0", ready.includes(x.id) && "text-success")} />{x.title}</button></li>; })}</ol></nav>
              <div className="flex min-w-0 flex-col gap-4">
                <h3 className="font-semibold">{l.title}</h3>
                {l.videoUrl && (src ? <iframe title={l.title} src={src} className="aspect-video w-full rounded-xl border" allow="fullscreen; picture-in-picture" sandbox="allow-scripts allow-same-origin allow-presentation" /> : <Button variant="outline" asChild><a href={l.videoUrl} target="_blank" rel="noreferrer"><PlayCircle />Open the video</a></Button>)}
                {l.body && <div className="max-w-prose text-sm leading-relaxed whitespace-pre-line">{l.body}</div>}
                {l.quiz.map((x, i) => <fieldset key={i} className={cn("rounded-xl border p-3", result?.wrong.includes(i) && "border-destructive")}><legend className="px-1 text-sm font-semibold">{i + 1}. {x.q}</legend><div className="flex flex-col gap-1.5">{x.options.map((o, k) => <button key={k} type="button" role="radio" aria-checked={answers[i] === k} onClick={() => { const a = [...answers]; a[i] = k; setAnswers(a); setResult(null); }} className={cn("rounded-lg border px-3 py-2 text-left text-sm hover:border-ring", answers[i] === k && "border-primary bg-lavender text-lavender-ink")}>{o}</button>)}</div></fieldset>)}
                {result && <p role="status" className={cn("rounded-xl px-3 py-2 text-sm font-medium", tone(result.passed ? "mint" : "pink"))}>{result.finished ? "You finished the course. Well done." : result.passed ? result.score === null ? "Lesson finished." : `You passed with ${result.score}%.` : `You scored ${result.score}%. You need 70%. Look at the marked questions and try again.`}</p>}
                <div className="flex justify-between"><Button variant="ghost" disabled={n === 0} onClick={() => go(n - 1)}>Back</Button>{ready.includes(l.id) || result?.passed ? <Button disabled={n === c.lessons.length - 1} onClick={() => go(n + 1)}>Next lesson</Button> : <Button disabled={done.isPending || (l.kind === "quiz" && l.quiz.some((_, i) => answers[i] === undefined))} onClick={() => done.mutate({ lessonId: l.id, answers }, { onSuccess: (r) => { setResult(r); setAt(n); } })}>{l.kind === "quiz" ? "Check my answers" : "Mark as finished"}</Button>}</div>
              </div>
            </div>
          );
        }}
      </Load>
    </Modal>
  );
}

const COURSE: Field[] = [{ name: "title", label: "Title", required: true, wide: true }, { name: "category", label: "Category", required: true, placeholder: "Safety" }, { name: "minutes", label: "Length in minutes", type: "number", required: true }, { name: "language", label: "Language", type: "select", required: true, options: toOptions(["English", "Bangla", "Bangla and English"]) }, { name: "renewMonths", label: "Repeat every (months)", type: "number", hint: "Leave empty if it never expires" }, { name: "color", label: "Colour", type: "color" }, { name: "description", label: "Description", type: "textarea", rows: 2 }, { name: "required", label: "Required training", type: "switch" }, { name: "published", label: "Published", type: "switch" }];
function Editor({ start, onClose }: { start?: Full; onClose: () => void }) {
  const [v, setV] = useState<Values>(() => blank(COURSE, start ?? { language: "English", minutes: 20, color: "lavender", published: true, required: false }));
  const [ls, setLs] = useState<Lesson[]>(start?.lessons ?? [{ title: "", kind: "text", body: "", videoUrl: "", quiz: [] }]);
  const save = api.learning.save.useMutation({ onSuccess: onClose });
  const set = (i: number, p: Partial<Lesson>) => setLs(ls.map((l, n) => (n === i ? { ...l, ...p } : l)));
  const move = (i: number, to: number) => { const x = [...ls]; const [m] = x.splice(i, 1); x.splice(to, 0, m); setLs(x); };
  return (
    <Modal open wide onClose={onClose} title={start ? "Edit course" : "New course"}>
      <Fields fields={COURSE} values={v} onChange={(p) => setV({ ...v, ...p })} />
      <h3 className="text-sm font-semibold">Lessons</h3>
      {ls.map((l, i) => (
        <div key={l.id ?? i} className="flex flex-col gap-3 rounded-xl border p-3">
          <div className="flex items-center gap-2"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-lavender text-xs font-bold text-lavender-ink">{i + 1}</span><Input aria-label="Lesson title" placeholder="Lesson title" className="h-9 bg-card" value={l.title} onChange={(e) => set(i, { title: e.target.value })} /><Choice label="Type" className="w-32" value={l.kind} options={KINDS} onChange={(kind) => set(i, { kind: kind as Lesson["kind"], ...(kind === "quiz" && !l.quiz.length ? { quiz: [{ q: "", options: ["", ""], answer: 0 }] } : {}) })} /><Button size="icon-xs" variant="ghost" aria-label="Move up" disabled={!i} onClick={() => move(i, i - 1)}><ArrowUp /></Button><Button size="icon-xs" variant="ghost" aria-label="Move down" disabled={i === ls.length - 1} onClick={() => move(i, i + 1)}><ArrowDown /></Button><Button size="icon-xs" variant="ghost" aria-label="Remove lesson" onClick={() => setLs(ls.filter((_, n) => n !== i))}><X /></Button></div>
          {l.kind === "video" && <Input aria-label="Video link" type="url" placeholder="https://www.youtube.com/watch?v=..." className="h-9 bg-card" value={l.videoUrl} onChange={(e) => set(i, { videoUrl: e.target.value })} />}
          {l.kind !== "quiz" && <Textarea aria-label="Lesson text" rows={4} className="bg-card" placeholder={l.kind === "video" ? "Notes under the video" : "Lesson text"} value={l.body} onChange={(e) => set(i, { body: e.target.value })} />}
          {l.kind === "quiz" && l.quiz.map((x, k) => { const setQ = (p: Partial<typeof x>) => set(i, { quiz: l.quiz.map((y, n) => (n === k ? { ...y, ...p } : y)) }); return (
            <div key={k} className="rounded-lg bg-muted p-3"><div className="flex gap-2"><Input aria-label={`Quiz question ${k + 1}`} placeholder="Question" className="h-9 bg-card" value={x.q} onChange={(e) => setQ({ q: e.target.value })} /><Button size="icon" variant="ghost" aria-label="Remove question" onClick={() => set(i, { quiz: l.quiz.filter((_, n) => n !== k) })}><X /></Button></div><p className="mt-2 mb-1 text-xs text-muted-foreground">Mark the right answer</p>{x.options.map((o, m) => <div key={m} className="mb-1.5 flex items-center gap-2"><input type="radio" className="size-4 accent-primary" aria-label={`Option ${m + 1} is right`} checked={x.answer === m} onChange={() => setQ({ answer: m })} /><Input aria-label={`Option ${m + 1}`} className="bg-card" value={o} onChange={(e) => setQ({ options: x.options.map((y, n) => (n === m ? e.target.value : y)) })} /></div>)}{x.options.length < 6 && <Button size="xs" variant="ghost" onClick={() => setQ({ options: [...x.options, ""] })}><Plus />Option</Button>}</div>
          ); })}
          {l.kind === "quiz" && <Button size="sm" variant="outline" className="self-start" onClick={() => set(i, { quiz: [...l.quiz, { q: "", options: ["", ""], answer: 0 }] })}><Plus />Question</Button>}
        </div>
      ))}
      <div className="flex justify-between"><Button variant="outline" onClick={() => setLs([...ls, { title: "", kind: "text", body: "", videoUrl: "", quiz: [] }])}><Plus />Lesson</Button><Button disabled={save.isPending || !v.title || !v.category || !ls.length} onClick={() => { const c = typed(COURSE, v); save.mutate({ id: start?.id, title: c.title, description: c.description, category: c.category, minutes: c.minutes, language: c.language, required: c.required, published: c.published, renewMonths: c.renewMonths || null, color: c.color, lessons: ls.map(({ id, title, kind, body, videoUrl, quiz }) => ({ id, title, kind, body, videoUrl: kind === "video" ? videoUrl : "", quiz: kind === "quiz" ? quiz.map((x) => ({ ...x, options: x.options.filter(Boolean) })) : [] })) }); }}>Save course</Button></div>
    </Modal>
  );
}
function EditCourse({ id, onClose }: { id: string; onClose: () => void }) {
  const q = api.learning.course.useQuery({ id });
  return q.data ? <Editor key={id} start={q.data} onClose={onClose} /> : null;
}

export default function LearningPage() {
  const [me, org] = [useMe(), useOrg()];
  const manage = me.can("learning.manage");
  const [open, setOpen] = useParam("course");
  const [edit, setEdit] = useState("");
  const [text, setText] = useState("");
  const [cat, setCat] = useState("");
  const [track, setTrack] = useState("");
  const q = api.learning.list.useQuery();
  const suggest = api.learning.suggest.useQuery();
  const assign = api.learning.assign.useMutation();
  const savePath = api.learning.savePath.useMutation();
  const deletePath = api.learning.deletePath.useMutation();
  const remind = api.learning.remind.useMutation();
  const options = (q.data?.courses ?? []).filter((c) => c.published).map((c) => ({ value: c.id, label: c.title }));
  const path: Field[] = [{ name: "name", label: "Name", required: true, wide: true }, { name: "courseIds", label: "Courses, in order", type: "multi", required: true, options, wide: true }, { name: "departmentIds", label: "For departments", type: "multi", options: org.deptOptions, hint: "People in these departments are enrolled now, and new people when they join", wide: true }, { name: "description", label: "Description", type: "textarea", rows: 2 }];
  const sendPath = (id?: string) => (v: Values) => savePath.mutateAsync({ id, name: v.name, description: v.description, courseIds: v.courseIds, departmentIds: v.departmentIds ?? [] });
  return (
    <Page title="Learning" about="Courses, required training and learning paths." actions={manage && <><FormButton variant="outline" title="Assign courses" columns={1} submit="Assign" fields={[{ name: "courseIds", label: "Courses", type: "multi", required: true, options }, { name: "departmentIds", label: "Departments", type: "multi", options: org.deptOptions }, { name: "employeeIds", label: "People", type: "people" }, { name: "dueOn", label: "Finish by", type: "date", min: today() }]} initial={{ dueOn: addDays(today(), 30) }} onSubmit={(v) => assign.mutateAsync({ courseIds: v.courseIds, departmentIds: v.departmentIds ?? [], employeeIds: v.employeeIds ?? [], dueOn: v.dueOn || null })}><UserPlus />Assign</FormButton><Button onClick={() => setEdit("new")}><Plus />New course</Button></>}>
      <Load q={q}>
        {({ courses, enrolments, paths }) => {
          const mine = courses.filter((c) => c.mine);
          const cats = [...new Set(courses.map((c) => c.category))].sort();
          const shown = courses.filter((c) => (!cat || c.category === cat) && `${c.title} ${c.description}`.toLowerCase().includes(text.toLowerCase()));
          const required = enrolments.filter((e) => courses.find((c) => c.id === e.courseId)?.required);
          const grid = (list: Course[]) => <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{list.map((c) => <Card key={c.id} c={c} onEdit={manage ? () => setEdit(c.id) : undefined} />)}</div>;
          return (
            <PageTabs tabs={[
              { key: "mine", name: "Yours", body: (
                <>
                  <Stats><Stat icon={BookOpen} name="In progress" value={mine.filter((c) => !c.mine!.completedAt).length} tone="lavender" /><Stat icon={Award} name="Finished" value={mine.filter((c) => c.mine!.completedAt).length} tone="mint" /><Stat icon={Clock} name="Overdue" value={mine.filter((c) => !c.mine!.completedAt && c.mine!.dueOn && c.mine!.dueOn < today()).length} tone="pink" /><Stat icon={ListChecks} name="Required left" value={mine.filter((c) => c.required && !c.mine!.completedAt).length} tone="yellow" /></Stats>
                  {(suggest.data?.length ?? 0) > 0 && <section><h2 className="mb-3 flex items-center gap-2 font-semibold"><Sparkles className="size-4 text-primary" />Picked for you</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{suggest.data!.map((s) => { const c = courses.find((x) => x.id === s.courseId); return c && <Card key={c.id} c={c} reasons={s.reasons} />; })}</div></section>}
                  <section><h2 className="mb-3 font-semibold">Your courses</h2>{!mine.length ? <Panel><Empty icon={BookOpen} title="You have no courses yet" /></Panel> : grid(mine)}</section>
                </>
              ) },
              { key: "library", name: "Library", body: <><div className="flex flex-wrap gap-2"><SearchBox value={text} onChange={setText} /><Choice label="Category" className="w-44" none="All categories" value={cat} options={toOptions(cats)} onChange={setCat} /></div>{!shown.length ? <Panel><Empty title="No courses match" /></Panel> : grid(shown)}</> },
              { key: "paths", name: "Learning paths", body: <>{manage && <div className="flex justify-end"><FormButton size="sm" title="New learning path" fields={path} onSubmit={sendPath()}><Plus />New path</FormButton></div>}<div className="grid gap-4 md:grid-cols-2">{paths.map((p) => <Panel key={p.id} title={<span className="flex items-center gap-2"><Route className="size-4 text-primary" />{p.name}</span>} hint={p.departmentIds.map(org.deptOf).join(", ") || "Anyone"} action={manage && <><FormButton size="icon-sm" variant="ghost" title="Edit learning path" fields={path} initial={p} onSubmit={sendPath(p.id)}><Pencil /><span className="sr-only">Edit</span></FormButton><Confirm size="icon-sm" title="Delete this path?" body={`${p.name}. People keep the courses they already have.`} onYes={() => deletePath.mutate({ id: p.id })}><Trash2 /><span className="sr-only">Delete</span></Confirm></>}><p className="mb-3 text-sm text-muted-foreground">{p.description}</p><ol className="flex flex-col gap-2">{p.courseIds.map((id, i) => { const c = courses.find((x) => x.id === id); return c && <li key={id}><button type="button" onClick={() => setOpen(id)} className="flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm hover:border-ring"><span className={cn("grid size-6 place-items-center rounded-full text-xs font-bold", tone(c.mine?.completedAt ? "mint" : "lavender"))}>{i + 1}</span><span className="flex-1">{c.title}</span><span className="text-xs text-muted-foreground">{c.mine?.completedAt ? "Finished" : c.mine ? `${c.mine.progress}%` : `${c.minutes} min`}</span></button></li>; })}</ol></Panel>)}</div></> },
              { key: "tracking", name: "Tracking", show: enrolments.length > 0 && me.role.scope !== "self", body: (
                <>
                  <Stats><Stat icon={Award} name="Required training done" value={`${pct(required.filter((e) => e.completedAt).length, required.length)}%`} tone="mint" /><Stat icon={BookOpen} name="All courses done" value={`${pct(enrolments.filter((e) => e.completedAt).length, enrolments.length)}%`} tone="lavender" /><Stat icon={Clock} name="Overdue" value={enrolments.filter((e) => e.late).length} tone="pink" /><Stat icon={ListChecks} name="Enrolments" value={enrolments.length} tone="sky" /></Stats>
                  <Panel title="Each course" flush><DataTable rows={courses.filter((c) => c.enrolled)} onRow={(c) => setTrack(c.id)} columns={[{ key: "t", head: "Course", cell: (c) => <span className="font-medium">{c.title}</span>, value: (c) => c.title }, { key: "r", head: "", cell: (c) => c.required && <Chip tone="pink">Required</Chip> }, { key: "p", head: "Finished", cell: (c) => <span className="flex w-52 items-center gap-3"><Meter value={pct(c.completed, c.enrolled)} /><span className="w-14 shrink-0 text-xs">{c.completed}/{c.enrolled}</span></span>, value: (c) => pct(c.completed, c.enrolled) }, { key: "b", head: "", right: true, cell: (c) => manage && c.completed < c.enrolled && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); remind.mutate({ id: c.id }); }}><BellRing />Remind</Button> }]} /></Panel>
                  <Panel title="Each person" flush action={<div className="w-64"><Label className="sr-only" htmlFor="tr">Course</Label><Combo id="tr" placeholder="All courses" value={track ? [track] : []} options={courses.map((c) => ({ value: c.id, label: c.title }))} onChange={(v) => setTrack(v[0] ?? "")} /></div>}><DataTable rows={enrolments.filter((e) => !track || e.courseId === track)} file="training" search={(e) => `${org.nameOf(e.employeeId)} ${courses.find((c) => c.id === e.courseId)?.title}`} columns={[{ key: "w", head: "Person", cell: (e) => <Person id={e.employeeId} size="sm" sub={null} link />, value: (e) => org.nameOf(e.employeeId) }, { key: "c", head: "Course", cell: (e) => courses.find((c) => c.id === e.courseId)?.title, value: (e) => courses.find((c) => c.id === e.courseId)?.title }, { key: "p", head: "Progress", cell: (e) => <span className="flex w-36 items-center gap-2"><Meter value={e.progress} /><span className="text-xs">{e.progress}%</span></span>, value: (e) => e.progress }, { key: "s", head: "Quiz", right: true, cell: (e) => (e.score === null ? "" : `${e.score}%`), value: (e) => e.score }, { key: "d", head: "Due", cell: (e) => (e.completedAt ? <Chip tone="mint">Finished {fmtDay(dayOf(e.completedAt))}</Chip> : <span className={e.late ? "font-semibold text-destructive" : ""}>{fmtDay(e.dueOn)}</span>), value: (e) => e.dueOn }]} /></Panel>
                </>
              ) },
            ]} />
          );
        }}
      </Load>
      {open && <Player key={open} id={open} onClose={() => setOpen("")} />}
      {edit === "new" ? <Editor onClose={() => setEdit("")} /> : edit && <EditCourse id={edit} onClose={() => setEdit("")} />}
    </Page>
  );
}
