"use client";

import { Briefcase, CalendarDays, ClipboardCopy, ExternalLink, Globe, GripVertical, Megaphone, Pencil, Plus, Settings2, Sparkles, UserPlus, Users, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { RankBars } from "@/components/kit/charts";
import { Choice, Combo, SearchBox, toOptions } from "@/components/kit/fields";
import { Form, FormButton, FormModal, Modal, type Field, type Values } from "@/components/kit/form";
import { Face, Faces, Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Page, PageTabs, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { tone, TONE_OPTIONS } from "@/components/kit/tone";
import { useNew, useParam } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { fmtDateTime, fmtDay, today } from "@/lib/dates";
import { cn, num, pct, plural, takaShort } from "@/lib/format";
import { LEVELS } from "../people/fields";
import { CandidateView } from "./candidate";
import { CHANNELS, MODES, scoreTone, SOURCES, type Candidate, type Job, type Stage } from "./shared";

function useJobFields(): Field[] {
  const org = useOrg();
  return [
    { name: "title", label: "Job title", required: true, wide: true }, { name: "companyId", label: "Company", type: "select", required: true, options: org.companyOptions }, { name: "departmentId", label: "Department", type: "select", required: true, options: org.deptOptions },
    { name: "siteId", label: "Site", type: "select", required: true, options: org.siteOptions }, { name: "managerId", label: "Hiring manager", type: "person" }, { name: "seniority", label: "Level", type: "select", required: true, options: LEVELS }, { name: "grade", label: "Group", type: "select", required: true, options: [{ value: "staff", label: "Office staff" }, { value: "worker", label: "Plant worker" }] },
    { name: "seats", label: "Seats", type: "number", required: true }, { name: "minExp", label: "Years of experience", type: "number", required: true }, { name: "salaryMin", label: "Salary from", type: "money" }, { name: "salaryMax", label: "Salary to", type: "money" }, { name: "closesOn", label: "Closes on", type: "date", min: today() },
    { name: "skills", label: "Skills needed", type: "tags" }, { name: "description", label: "Description", type: "textarea", rows: 9, required: true },
  ];
}
const jobValues = (v: Values) => ({ title: v.title, companyId: v.companyId, departmentId: v.departmentId, siteId: v.siteId, managerId: v.managerId || null, grade: v.grade, seniority: v.seniority, seats: v.seats, minExp: v.minExp, salaryMin: v.salaryMin ?? 0, salaryMax: v.salaryMax ?? 0, skills: v.skills, description: v.description, closesOn: v.closesOn || null });

function JobForm({ job, open, onClose }: { job?: Job; open: boolean; onClose: () => void }) {
  const fields = useJobFields();
  const save = api.hiring.saveJob.useMutation();
  const draft = api.hiring.draft.useMutation({ meta: { quiet: true } });
  return <FormModal wide open={open} onClose={onClose} title={job ? "Edit job" : "New job"} submit="Save job" fields={fields} initial={job ?? { seniority: "mid", grade: "staff", seats: 1, minExp: 2 }} onSubmit={(v) => save.mutateAsync({ id: job?.id, ...jobValues(v) })} extra={(v, set) => <Button type="button" variant="secondary" className="self-start" disabled={draft.isPending || !v.title || !v.companyId || !v.siteId} onClick={() => draft.mutate({ title: v.title, skills: v.skills, minExp: Number(v.minExp) || 0, companyId: v.companyId, siteId: v.siteId }, { onSuccess: (r) => set({ description: r.description }) })}><Sparkles />{draft.isPending ? "Writing" : "Write the description for me"}</Button>} />;
}

function Publish({ job, onClose }: { job: Job; onClose: () => void }) {
  const [picked, setPicked] = useState<string[]>(job.channels.length ? job.channels : ["Careers page"]);
  const publish = api.hiring.publish.useMutation({ onSuccess: onClose });
  const url = `${window.location.origin}/careers/${job.slug}`;
  const enc = encodeURIComponent(url);
  const POST: Record<string, string> = { LinkedIn: `https://www.linkedin.com/sharing/share-offsite/?url=${enc}`, Facebook: `https://www.facebook.com/sharer/sharer.php?u=${enc}` };
  const send = (status: "open" | "paused" | "closed") => publish.mutate({ id: job.id, status, channels: picked as (typeof CHANNELS)[number][] });
  return (
    <Modal open onClose={onClose} title={`Publish ${job.title}`} about="Choose where people can find this job.">
      <ul className="divide-y rounded-xl border">{CHANNELS.map((c) => <li key={c} className="flex items-center gap-3 px-3 py-2.5 text-sm"><Checkbox id={`ch-${c}`} checked={picked.includes(c)} onCheckedChange={(v) => setPicked(v === true ? [...picked, c] : picked.filter((x) => x !== c))} /><label htmlFor={`ch-${c}`} className="flex-1 font-medium">{c}<span className="block text-xs font-normal text-muted-foreground">{{ "Careers page": "Goes live at once on your own site", Bdjobs: "Copy the text into your Bdjobs account, or give them the job feed", LinkedIn: "Opens a share window with the link", Facebook: "Opens a share window with the link", Internal: "Employees see it on the careers page link" }[c]}</span></label>{POST[c] && <Button size="sm" variant="ghost" disabled={job.status !== "open"} asChild={job.status === "open"}>{job.status === "open" ? <a href={POST[c]} target="_blank" rel="noreferrer">Post<ExternalLink /></a> : <span>Post</span>}</Button>}{c === "Bdjobs" && <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(`${job.title}\n\n${job.description}\n\nApply: ${url}`).then(() => toast.success("Copied"), () => toast.error("Could not copy"))}><ClipboardCopy />Copy</Button>}</li>)}</ul>
      <p className="text-xs text-muted-foreground">Job boards can also read every open job from <a className="text-primary underline" href="/api/jobs.xml" target="_blank" rel="noreferrer">the job feed</a>.</p>
      <div className="flex justify-end gap-2">{job.status === "open" && <><Button variant="ghost" onClick={() => send("closed")}>Close job</Button><Button variant="outline" onClick={() => send("paused")}>Pause</Button></>}<Button disabled={publish.isPending || !picked.length} onClick={() => send("open")}><Megaphone />{job.status === "open" ? "Save places" : "Publish"}</Button></div>
    </Modal>
  );
}

function Board({ rows, stages, jobs, onOpen }: { rows: Candidate[]; stages: Stage[]; jobs: Job[]; onOpen: (id: string) => void }) {
  const [me, org] = [useMe(), useOrg()];
  const move = api.hiring.move.useMutation();
  const [over, setOver] = useState("");
  const manage = me.can("hiring.manage");
  return (
    <div className="thin-scroll -mx-1 flex gap-3 overflow-x-auto px-1 pb-2">
      {stages.map((s) => {
        const mine = rows.filter((c) => c.stageKey === s.key && c.status === "active");
        return (
          <section key={s.key} aria-label={s.name} onDragOver={(e) => { e.preventDefault(); setOver(s.key); }} onDragLeave={() => setOver("")} onDrop={(e) => { setOver(""); const id = e.dataTransfer.getData("candidate"); if (id && !mine.some((c) => c.id === id)) move.mutate({ id, stageKey: s.key }); }} className={cn("flex w-64 shrink-0 flex-col rounded-2xl border bg-muted/50 p-2.5", over === s.key && "border-ring bg-lavender/60")}>
            <h2 className="flex items-center gap-2 px-1 pb-2.5"><span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", tone(s.color))}>{s.name}</span><span className="text-sm text-muted-foreground">{mine.length}</span></h2>
            <div className="thin-scroll flex max-h-[34rem] min-h-28 flex-col gap-2 overflow-y-auto">{mine.map((c) => <button key={c.id} type="button" draggable={manage} onDragStart={(e) => e.dataTransfer.setData("candidate", c.id)} onClick={() => onOpen(c.id)} className="rounded-xl border bg-card p-3 text-left shadow-sm hover:border-ring"><span className="flex items-center gap-2"><Face size="sm" name={c.name} /><span className="min-w-0 flex-1 truncate text-sm font-semibold">{c.name}</span><Chip tone={scoreTone(c.score)}>{c.score ?? "-"}</Chip></span><span className="mt-1.5 block truncate text-xs text-muted-foreground">{jobs.find((j) => j.id === c.jobId)?.title}</span><span className="mt-2 flex justify-between text-xs text-muted-foreground"><span className={cn(c.days > 10 && "font-semibold text-destructive")}>{c.days ? plural(c.days, "day") : "Today"} here</span><span>{c.ownerId && org.nameOf(c.ownerId).split(" ")[0]}</span></span></button>)}</div>
          </section>
        );
      })}
    </div>
  );
}

function StageEditor({ stages, onClose }: { stages: Stage[]; onClose: () => void }) {
  const [rows, setRows] = useState<{ key?: string; name: string; color: string }[]>(stages.map(({ key, name, color }) => ({ key, name, color })));
  const [from, setFrom] = useState(-1);
  const save = api.hiring.saveStages.useMutation({ onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title="Hiring stages" about="Drag to change the order. The last stage is for hired people.">
      <ol className="flex flex-col gap-2">{rows.map((s, i) => <li key={s.key ?? `n${i}`} draggable onDragStart={() => setFrom(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (from < 0) return; const x = [...rows]; const [m] = x.splice(from, 1); x.splice(i, 0, m); setRows(x); setFrom(-1); }} className="flex items-center gap-2 rounded-xl border bg-card p-2"><GripVertical className="size-4 cursor-grab text-muted-foreground" /><Input aria-label={`Stage ${i + 1}`} className="h-9" value={s.name} onChange={(e) => setRows(rows.map((r, n) => (n === i ? { ...r, name: e.target.value } : r)))} /><Choice label="Colour" className="w-32" value={s.color} options={TONE_OPTIONS} onChange={(color) => setRows(rows.map((r, n) => (n === i ? { ...r, color } : r)))} /><Button size="icon-sm" variant="ghost" aria-label={`Remove ${s.name}`} disabled={rows.length <= 2} onClick={() => setRows(rows.filter((_, n) => n !== i))}><X /></Button></li>)}</ol>
      <div className="flex justify-between"><Button variant="outline" onClick={() => setRows([...rows, { name: "", color: "sky" }])}><Plus />Stage</Button><Button disabled={save.isPending || rows.some((r) => r.name.trim().length < 2)} onClick={() => save.mutate({ stages: rows })}>Save stages</Button></div>
    </Modal>
  );
}

function CandidateList({ jobs, stages, rows, onOpen }: { jobs: Job[]; stages: Stage[]; rows: Candidate[]; onOpen: (id: string) => void }) {
  const [me, org] = [useMe(), useOrg()];
  const [view, setView] = useState("board");
  const [text, setText] = useState("");
  const [job, setJob] = useParam("job");
  const [edit, setEdit] = useState(false);
  const add = api.hiring.addCandidate.useMutation();
  const screen = api.hiring.screen.useMutation();
  const manage = me.can("hiring.manage");
  const shown = rows.filter((c) => (!job || c.jobId === job) && `${c.name} ${c.skills.join(" ")} ${c.location}`.toLowerCase().includes(text.toLowerCase()));
  const unscored = shown.filter((c) => c.score === null && c.status === "active");
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={text} onChange={setText} placeholder="Name, skill or place" /><div className="w-60"><Combo label="Job" placeholder="All jobs" value={job ? [job] : []} options={jobs.map((j) => ({ value: j.id, label: j.title }))} onChange={(v) => setJob(v[0] ?? "")} /></div>
        <Choice label="View" className="w-28" value={view} options={[{ value: "board", label: "Board" }, { value: "list", label: "List" }]} onChange={setView} />
        {manage && <span className="ml-auto flex gap-2">{unscored.length > 0 && <Button variant="outline" disabled={screen.isPending} onClick={() => screen.mutate({ ids: unscored.slice(0, 50).map((c) => c.id) })}><Sparkles />Screen {unscored.length}</Button>}<Button variant="outline" onClick={() => setEdit(true)}><Settings2 />Stages</Button>
          <FormButton title="Add a candidate" fields={[{ name: "jobId", label: "Job", type: "select", required: true, options: jobs.filter((j) => j.status !== "closed").map((j) => ({ value: j.id, label: j.title })), wide: true }, { name: "name", label: "Name", required: true }, { name: "email", label: "Email", type: "email" }, { name: "phone", label: "Phone" }, { name: "location", label: "Location" }, { name: "experience", label: "Years of experience", type: "number", required: true }, { name: "expectedSalary", label: "Expected salary", type: "money" }, { name: "source", label: "Source", type: "select", required: true, options: toOptions(SOURCES) }, { name: "gender", label: "Gender", type: "select", required: true, options: [{ value: "F", label: "Female" }, { value: "M", label: "Male" }, { value: "O", label: "Not given" }] }, { name: "skills", label: "Skills", type: "tags" }, { name: "cv", label: "CV", type: "file", scope: "cv", accept: ".pdf,.docx,.txt", wide: true }]} initial={{ jobId: job, source: "Added by HR", gender: "O", experience: 0 }} submit="Add and screen" onSubmit={(v) => add.mutateAsync({ jobId: v.jobId, name: v.name, email: v.email, phone: v.phone, location: v.location, experience: v.experience, expectedSalary: v.expectedSalary ?? 0, source: v.source, gender: v.gender, skills: v.skills, cvFileId: v.cv?.id ?? null, cvText: v.cv?.text ?? "" })}><UserPlus />Add candidate</FormButton></span>}
      </div>
      {view === "board" ? <Board rows={shown} stages={stages} jobs={jobs} onOpen={onOpen} /> : <Panel flush className="pt-3"><DataTable rows={shown} file="candidates" onRow={(c) => onOpen(c.id)} empty="No candidates" filters={[{ key: "status", name: "Any status", options: [{ value: "active", label: "Active" }, { value: "hired", label: "Hired" }, { value: "rejected", label: "Rejected" }], match: (c, v) => c.status === v }]} columns={[{ key: "n", head: "Name", cell: (c) => <span className="flex items-center gap-2 font-medium"><Face size="sm" name={c.name} />{c.name}</span>, value: (c) => c.name }, { key: "j", head: "Job", cell: (c) => jobs.find((j) => j.id === c.jobId)?.title, value: (c) => jobs.find((j) => j.id === c.jobId)?.title }, { key: "s", head: "Stage", cell: (c) => (c.status === "active" ? stages.find((s) => s.key === c.stageKey)?.name : <Status value={c.status} />), value: (c) => c.stageKey }, { key: "m", head: "Match", right: true, cell: (c) => <Chip tone={scoreTone(c.score)}>{c.score ?? "-"}</Chip>, value: (c) => c.score }, { key: "e", head: "Experience", right: true, cell: (c) => plural(c.experience, "year"), value: (c) => c.experience }, { key: "o", head: "Owner", cell: (c) => org.nameOf(c.ownerId), value: (c) => org.nameOf(c.ownerId) }, { key: "f", head: "Source", cell: (c) => c.source, value: (c) => c.source }]} /></Panel>}
      {edit && <StageEditor stages={stages} onClose={() => setEdit(false)} />}
    </>
  );
}

function Insights({ onOpen }: { onOpen: (id: string) => void }) {
  const q = api.hiring.insights.useQuery();
  return (
    <Load q={q}>
      {(d) => (
        <>
          <Stats><Stat icon={Briefcase} name="Open jobs" value={d.openJobs} sub={plural(d.seats, "seat")} tone="lavender" /><Stat icon={CalendarDays} name="Days to hire" value={d.daysToHire ?? "None yet"} sub="Average" tone="sky" /><Stat icon={Users} name="Hired from applicants" value={`${d.hireRate}%`} tone="mint" /><Stat icon={CalendarDays} name="Interviews ahead" value={d.interviews} tone="yellow" /></Stats>
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="How far candidates get"><RankBars items={d.funnel.map((f) => ({ name: f.name, value: f.count, note: `${pct(f.count, d.funnel[0]?.count ?? 0)}%` }))} /></Panel>
            <Panel title="Waiting over 10 days">{!d.stuck.length ? <Empty small title="Nobody is stuck" /> : <ul className="divide-y">{d.stuck.map((s) => <li key={s.id}><button type="button" onClick={() => onOpen(s.id)} className="flex w-full items-center justify-between py-2 text-left text-sm hover:underline"><span><span className="font-medium">{s.name}</span> <span className="text-muted-foreground">in {s.stage}</span></span><span className="font-semibold text-destructive">{plural(s.days, "day")}</span></button></li>)}</ul>}</Panel>
          </div>
          <Panel title="Where people come from" flush><DataTable rows={d.sources} file="hiring-sources" rowKey={(s) => s.source} columns={[{ key: "s", head: "Source", cell: (s) => <span className="font-medium">{s.source}</span>, value: (s) => s.source }, { key: "a", head: "Applicants", right: true, cell: (s) => s.applicants, value: (s) => s.applicants }, { key: "h", head: "Hired", right: true, cell: (s) => s.hired, value: (s) => s.hired }, { key: "m", head: "Average match", right: true, cell: (s) => num(s.score), value: (s) => s.score }]} /></Panel>
        </>
      )}
    </Load>
  );
}

function CareersEditor() {
  const q = api.hiring.careers.useQuery();
  const save = api.hiring.saveCareers.useMutation();
  const [v, setV] = useState<Values | null>(null);
  return (
    <Load q={q}>
      {(c) => {
        const p = v ?? c;
        return (
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <Panel title="Edit the careers page" action={<Button size="sm" variant="ghost" asChild><a href="/careers" target="_blank" rel="noreferrer">Open page<ExternalLink /></a></Button>}><Form columns={1} fields={[{ name: "headline", label: "Headline", required: true }, { name: "intro", label: "Introduction", type: "textarea", required: true }, { name: "color", label: "Colour", type: "color" }, { name: "perks", label: "Perks", type: "tags" }, { name: "published", label: "The page is live", type: "switch" }]} initial={c} pending={save.isPending} onChange={setV} onSubmit={(x) => save.mutate({ headline: x.headline, intro: x.intro, color: x.color, perks: x.perks, published: x.published })} /></Panel>
            <Panel title="Preview"><div className={cn("rounded-2xl p-8 text-center", tone(p.color))}><p className="text-2xl font-bold text-balance">{p.headline}</p><p className="mx-auto mt-2 max-w-sm text-sm">{p.intro}</p><div className="mt-4 flex flex-wrap justify-center gap-1.5">{(p.perks as string[]).map((x) => <span key={x} className="rounded-full bg-card px-3 py-1 text-xs font-medium text-foreground">{x}</span>)}</div></div></Panel>
          </div>
        );
      }}
    </Load>
  );
}

export default function HiringPage() {
  const [me, org] = [useMe(), useOrg()];
  const manage = me.can("hiring.manage");
  const [adding, setAdding] = useNew();
  const [open, setOpen] = useParam("candidate");
  const [, setJob] = useParam("job");
  const [edit, setEdit] = useState<Job | null>(null);
  const [pub, setPub] = useState<Job | null>(null);
  const jobs = api.hiring.jobs.useQuery();
  const stages = api.hiring.stages.useQuery();
  const people = api.hiring.candidates.useQuery();
  const meets = api.hiring.interviews.useQuery();
  const js = jobs.data ?? [];
  return (
    <Page title="Hiring" about="From an open job to a signed offer." actions={manage && <><Button variant="outline" asChild><a href="/careers" target="_blank" rel="noreferrer"><Globe />Careers page</a></Button><Button onClick={() => setAdding(true)}><Plus />New job</Button></>}>
      <PageTabs tabs={[
        { key: "candidates", name: "Candidates", count: people.data?.filter((c) => c.status === "active").length, body: <Load q={people}>{(rows) => <CandidateList rows={rows} jobs={js} stages={stages.data ?? []} onOpen={setOpen} />}</Load> },
        { key: "jobs", name: "Jobs", body: (
          <Load q={jobs}>
            {(rows) => !rows.length ? <Panel><Empty icon={Briefcase} title="No jobs yet" /></Panel> : (
              <div className="grid gap-4 md:grid-cols-2">
                {rows.map((j) => (
                  <Panel key={j.id} title={j.title} hint={`${org.companyOf(j.companyId)?.name}, ${org.siteOf(j.siteId)}`} action={<Status value={j.late ? "overdue" : j.status} name={j.late ? "Past closing date" : undefined} />}>
                    <div className="grid grid-cols-3 gap-2 text-center">{[["Applicants", j.applicants], ["Active", j.active], ["Hired", `${j.hired} of ${j.seats}`]].map(([k, v]) => <div key={k} className="rounded-xl bg-muted py-2"><p className="text-lg font-bold">{v}</p><p className="text-xs text-muted-foreground">{k}</p></div>)}</div>
                    <p className="mt-3 text-xs text-muted-foreground">{j.salaryMax > 0 && `${takaShort(j.salaryMin)} to ${takaShort(j.salaryMax)} a month. `}{j.minExp}+ years{j.closesOn && `. Closes ${fmtDay(j.closesOn)}`}</p>
                    <div className="mt-2 flex flex-wrap gap-1">{j.channels.map((c) => <Chip key={c} tone="sky">{c}</Chip>)}</div>
                    <div className="mt-4 flex items-center justify-between"><Person id={j.managerId} size="sm" sub="Hiring manager" />{manage && <span className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => setJob(j.id)}>Filter</Button><Button size="icon-sm" variant="ghost" aria-label={`Edit ${j.title}`} onClick={() => setEdit(j)}><Pencil /></Button><Button size="sm" variant={j.status === "open" ? "outline" : "default"} onClick={() => setPub(j)}><Megaphone />{j.status === "open" ? "Places" : "Publish"}</Button></span>}</div>
                  </Panel>
                ))}
              </div>
            )}
          </Load>
        ) },
        { key: "interviews", name: "Interviews", body: <Load q={meets}>{(rows) => <Panel title="Interviews" flush><DataTable rows={rows} onRow={(i) => setOpen(i.candidateId)} empty="No interviews booked" columns={[{ key: "d", head: "Time", cell: (i) => <span className="font-medium">{fmtDateTime(i.startsAt)}</span>, value: (i) => i.startsAt.toISOString() }, { key: "n", head: "Candidate", cell: (i) => i.name, value: (i) => i.name }, { key: "j", head: "Job", cell: (i) => i.job, value: (i) => i.job }, { key: "w", head: "Interviewers", cell: (i) => <Faces ids={i.interviewerIds} /> }, { key: "m", head: "How", cell: (i) => MODES.find((m) => m.value === i.mode)?.label }, { key: "s", head: "", cell: (i) => <Status value={i.status} /> }]} /></Panel>}</Load> },
        { key: "insights", name: "Insights", show: manage, body: <Insights onOpen={setOpen} /> },
        { key: "careers", name: "Careers page", show: manage, body: <CareersEditor /> },
      ]} />
      <JobForm open={adding} onClose={() => setAdding(false)} />
      {edit && <JobForm key={edit.id} open job={edit} onClose={() => setEdit(null)} />}
      {pub && <Publish job={pub} onClose={() => setPub(null)} />}
      {open && <CandidateView key={open} id={open} stages={stages.data ?? []} onClose={() => setOpen("")} />}
    </Page>
  );
}
