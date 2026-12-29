"use client";

import { AlertTriangle, CheckCircle2, Clock, Flag, FolderKanban, MessageSquare, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Choice, PeoplePick, SearchBox, toOptions } from "@/components/kit/fields";
import { FormButton, FormModal, Modal, type Field, type Values } from "@/components/kit/form";
import { MonthGrid, MonthNav } from "@/components/kit/month-grid";
import { Face, Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Facts, Load, Meter, Page, PageTabs, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { tone } from "@/components/kit/tone";
import { useNew, useParam } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { api, type Out } from "@/lib/api";
import { ago, fmtDay, fmtShort, monthOf, today } from "@/lib/dates";
import { cn, label, num, pct, plural } from "@/lib/format";

type Task = Out["tasks"]["list"]["tasks"][number];
type Project = Out["tasks"]["projects"][number];
type State = Task["status"];
const STATES: { key: State; name: string; dot: string }[] = [{ key: "todo", name: "To do", dot: "bg-muted-foreground" }, { key: "in_progress", name: "In progress", dot: "bg-chart-3" }, { key: "blocked", name: "Blocked", dot: "bg-destructive" }, { key: "done", name: "Done", dot: "bg-success" }];
const RISK = { overdue: ["Overdue", "pink"], at_risk: ["Starts late", "yellow"], blocked: ["Blocked", "pink"] } as Record<string, [string, string]>;
const late = (t: Pick<Task, "status" | "dueOn">) => t.status !== "done" && Boolean(t.dueOn && t.dueOn < today());

function useTaskFields(projects: Project[], goals: Out["tasks"]["list"]["goals"]): Field[] {
  const me = useMe();
  return [
    { name: "title", label: "Task", required: true, wide: true }, { name: "assigneeId", label: "For", type: "person", placeholder: "Yourself", show: () => me.can("tasks.team") },
    { name: "priority", label: "Priority", type: "select", required: true, options: ["low", "medium", "high", "urgent"].map((v) => ({ value: v, label: label(v) })) },
    { name: "dueOn", label: "Due", type: "date" }, { name: "estimateHours", label: "Hours needed", type: "number" },
    { name: "projectId", label: "Project", type: "select", none: "No project", options: projects.map((p) => ({ value: p.id, label: p.name })) },
    { name: "milestoneId", label: "Milestone", type: "select", none: "No milestone", options: projects.flatMap((p) => p.milestones.map((m) => ({ value: m.id, label: `${p.name}: ${m.title}` }))), show: (v) => Boolean(v.projectId) },
    { name: "goalId", label: "Goal it supports", type: "select", none: "No goal", options: goals.map((g) => ({ value: g.id, label: g.title })) }, { name: "description", label: "Details", type: "textarea" },
  ];
}
const taskValues = (v: Values) => ({ title: v.title, description: v.description, assigneeId: v.assigneeId || null, priority: v.priority, dueOn: v.dueOn || null, estimateHours: v.estimateHours ?? 2, projectId: v.projectId || null, milestoneId: (v.projectId && v.milestoneId) || null, goalId: v.goalId || null });

function Card({ t, onOpen, drag }: { t: Task; onOpen: () => void; drag?: boolean }) {
  const org = useOrg();
  return (
    <button type="button" draggable={drag} onDragStart={(e) => e.dataTransfer.setData("task", t.id)} onClick={onOpen} className={cn("w-full rounded-xl border bg-card p-3 text-left shadow-sm transition hover:border-ring", drag && "cursor-grab active:cursor-grabbing")}>
      <p className="text-sm font-medium">{t.title}</p>
      {t.status === "blocked" && t.blocker && <p className="mt-1 text-xs text-destructive">{t.blocker}</p>}
      <div className="mt-2.5 flex items-center gap-1.5"><Status value={t.priority} />{t.risk && t.risk !== "blocked" && <Chip tone={RISK[t.risk][1]}>{RISK[t.risk][0]}</Chip>}</div>
      <div className="mt-2.5 flex items-center justify-between text-xs text-muted-foreground">
        <span className={cn("flex items-center gap-1", late(t) && "font-semibold text-destructive")}>{t.dueOn && <><Clock className="size-3" />{fmtShort(t.dueOn)}</>}</span>
        <span className="flex items-center gap-2">{t.comments > 0 && <span className="flex items-center gap-0.5"><MessageSquare className="size-3" />{t.comments}</span>}{t.assigneeId && <span title={org.nameOf(t.assigneeId)}><Face size="sm" name={org.nameOf(t.assigneeId)} /></span>}</span>
      </div>
    </button>
  );
}

function Detail({ id, fields, projects, onClose }: { id: string; fields: Field[]; projects: Project[]; onClose: () => void }) {
  const [me, org] = [useMe(), useOrg()];
  const q = api.tasks.get.useQuery({ id }, { retry: false });
  const update = api.tasks.update.useMutation();
  const remove = api.tasks.remove.useMutation({ onSuccess: onClose });
  const comment = api.tasks.comment.useMutation();
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"comment" | "note" | "feedback">("comment");
  const [block, setBlock] = useState(false);
  return (
    <Modal open wide onClose={onClose} title={q.data?.title ?? "Task"}>
      <Load q={q} rows={3}>
        {(t) => (
          <>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Status">{STATES.map((s) => <Button key={s.key} size="sm" variant={t.status === s.key ? "default" : "outline"} disabled={update.isPending} onClick={() => (s.key === "blocked" ? setBlock(true) : t.status !== s.key && update.mutate({ id, status: s.key }))}>{s.name}</Button>)}</div>
            {t.blocker && <p className="flex gap-2 rounded-xl bg-pink px-3 py-2 text-sm text-pink-ink"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{t.blocker}</p>}
            {t.description && <p className="text-sm whitespace-pre-line">{t.description}</p>}
            <Facts columns={3} items={[["For", <Person key="p" id={t.assigneeId} size="sm" />], ["Due", <span key="d" className={late(t) ? "text-destructive" : ""}>{fmtDay(t.dueOn)}</span>], ["Priority", label(t.priority)], ["Hours needed", num(t.estimateHours)], ["Project", projects.find((p) => p.id === t.projectId)?.name], ["Made by", org.nameOf(t.createdById) || "Automation"]]} />
            <div className="border-t pt-4">
              <h3 className="mb-3 text-sm font-semibold">Comments, notes and feedback</h3>
              <ul className="mb-3 flex flex-col gap-3">{t.comments.map((c) => <li key={c.id} className="flex gap-2.5"><Face size="sm" name={org.nameOf(c.authorId)} /><div className="min-w-0 rounded-xl bg-muted px-3 py-2 text-sm"><p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">{org.nameOf(c.authorId)}</span> {ago(c.createdAt)}{c.kind !== "comment" && <Chip tone="lavender" className="ml-1.5">{label(c.kind)}</Chip>}</p><p className="mt-0.5 whitespace-pre-line">{c.body}</p></div></li>)}</ul>
              <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); comment.mutate({ id, kind, body: text }, { onSuccess: () => setText("") }); }}>
                <Textarea aria-label="Your comment" rows={2} className="bg-card" placeholder="Write a comment" value={text} onChange={(e) => setText(e.target.value)} />
                <div className="flex justify-end gap-2"><Choice label="Kind" className="w-32" value={kind} onChange={(v) => setKind(v as typeof kind)} options={[{ value: "comment", label: "Comment" }, { value: "note", label: "Note" }, { value: "feedback", label: "Feedback" }]} /><Button type="submit" disabled={!text.trim() || comment.isPending}>Send</Button></div>
              </form>
            </div>
            <div className="flex justify-between border-t pt-4">
              {t.createdById === me.id || me.can("tasks.team") ? <Confirm title="Delete this task?" body={t.title} onYes={() => remove.mutate({ id })}><Trash2 />Delete</Confirm> : <span />}
              <FormButton size="sm" variant="outline" title="Edit task" fields={fields} initial={t} onSubmit={(v) => update.mutateAsync({ id, ...taskValues(v) })}><Pencil />Edit</FormButton>
            </div>
            {block && <FormModal open onClose={() => setBlock(false)} title="What is blocking this task?" submit="Mark as blocked" columns={1} fields={[{ name: "blocker", label: "Reason", type: "textarea", required: true }]} initial={{ blocker: t.blocker }} onSubmit={(v) => update.mutateAsync({ id, status: "blocked", blocker: v.blocker })} />}
          </>
        )}
      </Load>
    </Modal>
  );
}

function Board({ tasks, onOpen }: { tasks: Task[]; onOpen: (id: string) => void }) {
  const update = api.tasks.update.useMutation();
  const [over, setOver] = useState("");
  const [block, setBlock] = useState("");
  return (
    <div className="thin-scroll -mx-1 flex gap-4 overflow-x-auto px-1 pb-2">
      {STATES.map((s) => {
        const mine = tasks.filter((t) => t.status === s.key);
        return (
          <section key={s.key} aria-label={s.name} onDragOver={(e) => { e.preventDefault(); setOver(s.key); }} onDragLeave={() => setOver("")} onDrop={(e) => { setOver(""); const id = e.dataTransfer.getData("task"); if (!id || mine.some((t) => t.id === id)) return; if (s.key === "blocked") setBlock(id); else update.mutate({ id, status: s.key }); }} className={cn("flex w-72 shrink-0 flex-col rounded-2xl border bg-muted/50 p-2.5 lg:w-auto lg:flex-1", over === s.key && "border-ring bg-lavender/60")}>
            <h2 className="flex items-center gap-2 px-1.5 pt-1 pb-2.5 text-sm font-semibold"><span className={cn("size-2 rounded-full", s.dot)} />{s.name}<span className="text-muted-foreground">{mine.length}</span></h2>
            <div className="thin-scroll flex max-h-[34rem] min-h-24 flex-col gap-2 overflow-y-auto">{mine.slice(0, 60).map((t) => <Card key={t.id} t={t} drag onOpen={() => onOpen(t.id)} />)}</div>
          </section>
        );
      })}
      {block && <FormModal open onClose={() => setBlock("")} title="What is blocking this task?" submit="Mark as blocked" columns={1} fields={[{ name: "blocker", label: "Reason", type: "textarea", required: true }]} onSubmit={(v) => update.mutateAsync({ id: block, status: "blocked", blocker: v.blocker })} />}
    </div>
  );
}

function Workload({ tasks }: { tasks: Task[] }) {
  const ids = [...new Set(tasks.filter((t) => t.status !== "done" && t.assigneeId).map((t) => t.assigneeId!))];
  const rows = ids.map((id) => { const mine = tasks.filter((t) => t.assigneeId === id); const open = mine.filter((t) => t.status !== "done"); return { id, open: open.length, late: open.filter(late).length, hours: open.reduce((a, t) => a + t.estimateHours, 0), done: pct(mine.length - open.length, mine.length) }; }).sort((a, b) => b.hours - a.hours);
  return (
    <Panel title="Who has how much to do" hint="Open work against a 40-hour week" flush>
      <DataTable rows={rows} empty="No open tasks" columns={[
        { key: "who", head: "Person", cell: (r) => <Person id={r.id} link /> },
        { key: "open", head: "Open tasks", right: true, cell: (r) => r.open, value: (r) => r.open },
        { key: "late", head: "Overdue", right: true, cell: (r) => <span className={r.late ? "font-semibold text-destructive" : ""}>{r.late}</span>, value: (r) => r.late },
        { key: "hours", head: "Load", cell: (r) => <span className="flex w-56 items-center gap-3"><Meter value={(r.hours / 40) * 100} tone={r.hours > 40 ? "var(--destructive)" : undefined} /><span className="w-24 shrink-0 text-xs">{num(r.hours)} h{r.hours > 40 && ", too much"}</span></span>, value: (r) => r.hours },
        { key: "done", head: "Finished", right: true, cell: (r) => `${r.done}%`, value: (r) => r.done },
      ]} />
    </Panel>
  );
}

const PROJECT: Field[] = [{ name: "name", label: "Name", required: true, wide: true }, { name: "ownerId", label: "Owner", type: "person" }, { name: "dueOn", label: "Due", type: "date" }, { name: "color", label: "Colour", type: "color" }, { name: "status", label: "Status", type: "select", required: true, options: [{ value: "active", label: "Active" }, { value: "on_hold", label: "On hold" }, { value: "done", label: "Done" }] }, { name: "description", label: "Description", type: "textarea" }];
function Projects({ projects }: { projects: Project[] }) {
  const me = useMe();
  const team = me.can("tasks.team");
  const save = api.tasks.saveProject.useMutation();
  const add = api.tasks.addMilestone.useMutation();
  const toggle = api.tasks.toggleMilestone.useMutation();
  const send = (id?: string) => (v: Values) => save.mutateAsync({ id, name: v.name, description: v.description, ownerId: v.ownerId || null, dueOn: v.dueOn || null, status: v.status, color: v.color });
  return (
    <>
      {team && <div className="flex justify-end"><FormButton size="sm" title="New project" fields={PROJECT} initial={{ status: "active" }} onSubmit={send()}><Plus />New project</FormButton></div>}
      {!projects.length && <Panel><Empty icon={FolderKanban} title="No projects yet" /></Panel>}
      <div className="grid gap-5 md:grid-cols-2">
        {projects.map((p) => (
          <Panel key={p.id} title={<span className="flex items-center gap-2"><span className={cn("grid size-7 place-items-center rounded-lg", tone(p.color))}><FolderKanban className="size-4" /></span>{p.name}</span>} action={<><Status value={p.status} />{team && <FormButton size="icon-sm" variant="ghost" title="Edit project" fields={PROJECT} initial={p} onSubmit={send(p.id)}><Pencil /><span className="sr-only">Edit</span></FormButton>}</>}>
            <p className="text-sm text-muted-foreground">{p.description}</p>
            <div className="mt-3 mb-1 flex justify-between text-xs"><span>{p.done} of {plural(p.total, "task")} done{p.dueOn && `, due ${fmtDay(p.dueOn)}`}</span><span className="font-semibold">{pct(p.done, p.total)}%</span></div>
            <Meter value={pct(p.done, p.total)} />
            <ul className="mt-4 flex flex-col gap-2 text-sm">{p.milestones.map((m) => <li key={m.id} className="flex items-center gap-2"><Checkbox aria-label={m.title} checked={Boolean(m.doneAt)} disabled={!team} onCheckedChange={(v) => toggle.mutate({ id: m.id, done: v === true })} /><span className={cn("flex-1", m.doneAt && "text-muted-foreground line-through")}>{m.title}</span><span className={cn("text-xs text-muted-foreground", !m.doneAt && m.dueOn && m.dueOn < today() && "font-semibold text-destructive")}>{m.total > 0 && `${m.done}/${m.total}, `}{fmtShort(m.dueOn)}</span></li>)}</ul>
            <div className="mt-3 flex items-center justify-between"><Person id={p.ownerId} size="sm" sub="Owner" />{team && <FormButton size="sm" variant="ghost" title="Add a milestone" columns={1} fields={[{ name: "title", label: "Milestone", required: true }, { name: "dueOn", label: "Due", type: "date" }]} onSubmit={(v) => add.mutateAsync({ projectId: p.id, title: v.title, dueOn: v.dueOn || null })}><Flag />Milestone</FormButton>}</div>
          </Panel>
        ))}
      </div>
    </>
  );
}

function Calendar({ tasks, onOpen }: { tasks: Task[]; onOpen: (id: string) => void }) {
  const [month, setMonth] = useState(monthOf(today()));
  return <Panel title="Due dates" action={<MonthNav month={month} onChange={setMonth} />}><MonthGrid month={month} cell={(d) => { const here = tasks.filter((t) => t.dueOn === d); return <>{here.slice(0, 3).map((t) => <button key={t.id} type="button" onClick={() => onOpen(t.id)} className={cn("truncate rounded-md px-1.5 py-0.5 text-left font-medium", tone(t.status === "done" ? "mint" : late(t) ? "pink" : "lavender"))}>{t.title}</button>)}{here.length > 3 && <span className="text-muted-foreground">+{here.length - 3} more</span>}</>; }} /></Panel>;
}

export default function TasksPage() {
  const [me, org] = [useMe(), useOrg()];
  const [adding, setAdding] = useNew();
  const [open, setOpen] = useParam("task");
  const [who, setWho] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [priority, setPriority] = useState("");
  const [project, setProject] = useState("");
  const list = api.tasks.list.useQuery();
  const projects = api.tasks.projects.useQuery();
  const create = api.tasks.create.useMutation();
  const team = me.role.scope !== "self";
  const fields = useTaskFields(projects.data ?? [], list.data?.goals ?? []);
  return (
    <Page title="Tasks" about="Work for you and your team, with projects and milestones." actions={<Button onClick={() => setAdding(true)}><Plus />New task</Button>}>
      <Load q={list}>
        {({ tasks: all }) => {
          const tasks = all.filter((t) => (!who.length || who.includes(t.assigneeId ?? "")) && (!priority || t.priority === priority) && (!project || t.projectId === project) && t.title.toLowerCase().includes(q.toLowerCase()));
          const openTasks = all.filter((t) => t.status !== "done");
          const filters = <div className="flex flex-wrap gap-2"><SearchBox value={q} onChange={setQ} />{team && <div className="w-56"><PeoplePick label="Person" multiple placeholder="Everyone" value={who} onChange={setWho} /></div>}<Choice label="Priority" className="w-36" none="Any priority" value={priority} onChange={setPriority} options={toOptions(["low", "medium", "high", "urgent"]).map((o) => ({ ...o, label: label(o.value) }))} /><Choice label="Project" className="w-48" none="All projects" value={project} onChange={setProject} options={(projects.data ?? []).map((p) => ({ value: p.id, label: p.name }))} /></div>;
          return (
            <>
              <Stats>
                <Stat icon={Clock} name="Open" value={openTasks.length} tone="lavender" />
                <Stat icon={AlertTriangle} name="Overdue" value={openTasks.filter(late).length} tone="pink" />
                <Stat icon={Flag} name="Blocked" value={openTasks.filter((t) => t.status === "blocked").length} tone="yellow" />
                <Stat icon={CheckCircle2} name="Finished" value={`${pct(all.length - openTasks.length, all.length)}%`} sub={`${all.length - openTasks.length} of ${all.length}`} tone="mint" />
              </Stats>
              <PageTabs tabs={[
                { key: "board", name: "Board", body: <>{filters}<Board tasks={tasks} onOpen={setOpen} /></> },
                { key: "list", name: "List", body: <>{filters}<Panel flush className="pt-3"><DataTable rows={tasks} file="tasks" onRow={(t) => setOpen(t.id)} empty="No tasks" columns={[
                  { key: "title", head: "Task", cell: (t) => <span className="font-medium">{t.title}</span>, value: (t) => t.title }, { key: "who", head: "For", cell: (t) => <Person id={t.assigneeId} sub={null} size="sm" />, value: (t) => org.nameOf(t.assigneeId) },
                  { key: "due", head: "Due", cell: (t) => <span className={late(t) ? "font-semibold text-destructive" : ""}>{fmtDay(t.dueOn)}</span>, value: (t) => t.dueOn }, { key: "p", head: "Priority", cell: (t) => <Status value={t.priority} />, value: (t) => t.priority },
                  { key: "s", head: "Status", cell: (t) => <Chip tone={t.status === "done" ? "mint" : t.status === "blocked" ? "pink" : t.status === "todo" ? "gray" : "sky"}>{STATES.find((s) => s.key === t.status)!.name}</Chip>, value: (t) => t.status },
                ]} /></Panel></> },
                { key: "calendar", name: "Calendar", body: <>{filters}<Calendar tasks={tasks} onOpen={setOpen} /></> },
                { key: "projects", name: "Projects", body: <Projects projects={projects.data ?? []} /> },
                { key: "workload", name: "Workload", show: team, body: <Workload tasks={all} /> },
              ]} />
            </>
          );
        }}
      </Load>
      <FormModal open={adding} onClose={() => setAdding(false)} title="New task" submit="Create task" fields={fields} initial={{ priority: "medium", estimateHours: 2 }} onSubmit={(v) => create.mutateAsync(taskValues(v))} />
      {open && <Detail key={open} id={open} fields={fields} projects={projects.data ?? []} onClose={() => setOpen("")} />}
    </Page>
  );
}
