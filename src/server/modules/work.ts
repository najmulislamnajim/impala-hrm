import { and, asc, desc, eq, inArray, isNotNull, ne, or } from "drizzle-orm";
import { z } from "zod";
import { automationRules, automationRuns, db, employees, goals, milestones, projects, signTemplates, taskComments, tasks, workflowRuns, workflowTemplates } from "@/db";
import { ACTION_NAMES, TRIGGER_NAMES, type Trigger } from "@/lib/automation-options";
import { addDays, today } from "@/lib/dates";
import { pct } from "@/lib/format";
import { emit } from "../automations";
import { notify } from "../notify";
import { has, visibleIds } from "../scope";
import type { Viewer } from "../session";
import { startWorkflow } from "../services/people";
import { allow, authed, fail, one, router } from "../trpc";

const id = z.object({ id: z.uuid() });
const text = z.string().trim().max(2000);
const day = z.iso.date().nullish();
const taskInput = z.object({ title: text.min(2).max(200), description: text.default(""), projectId: z.uuid().nullish(), milestoneId: z.uuid().nullish(), goalId: z.uuid().nullish(), assigneeId: z.uuid().nullish(), priority: z.enum(["low", "medium", "high", "urgent"]), dueOn: day, estimateHours: z.number().min(0).max(200).default(2) });

async function openTask(v: Viewer, taskId: string) {
  const t = one(await db.select().from(tasks).where(eq(tasks.id, taskId)), "Task");
  const ids = await visibleIds(v);
  if (ids && t.createdById !== v.id && !(t.assigneeId && ids.includes(t.assigneeId))) fail("You can't open this task.", "FORBIDDEN");
  return t;
}
async function checkAssignee(v: Viewer, assigneeId?: string | null) {
  if (!assigneeId || assigneeId === v.id) return;
  if (!has(v, "tasks.team")) fail("You can only assign tasks to yourself.", "FORBIDDEN");
  const ids = await visibleIds(v);
  if (ids && !ids.includes(assigneeId)) fail("This person is not in your team.", "FORBIDDEN");
}
/** Overdue, or due within two days without being started. */
const risk = (t: typeof tasks.$inferSelect) => (t.status === "done" ? null : t.status === "blocked" ? "blocked" : t.dueOn && t.dueOn < today() ? "overdue" : t.dueOn && t.dueOn <= addDays(today(), 2) && t.status === "todo" ? "at_risk" : null);

export const tasksRouter = router({
  list: authed.query(async ({ ctx }) => {
    const ids = await visibleIds(ctx.viewer);
    const [rows, comments, ownGoals] = await Promise.all([
      db.select().from(tasks).where(ids ? or(inArray(tasks.assigneeId, ids), eq(tasks.createdById, ctx.viewer.id)) : undefined).orderBy(asc(tasks.dueOn), desc(tasks.createdAt)),
      db.select({ taskId: taskComments.taskId }).from(taskComments),
      db.select({ id: goals.id, title: goals.title, ownerId: goals.ownerId }).from(goals).where(isNotNull(goals.ownerId)),
    ]);
    const count = new Map<string, number>();
    for (const c of comments) count.set(c.taskId, (count.get(c.taskId) ?? 0) + 1);
    return { tasks: rows.map((t) => ({ ...t, risk: risk(t), comments: count.get(t.id) ?? 0 })), goals: ownGoals.filter((g) => !ids || ids.includes(g.ownerId!)) };
  }),
  projects: authed.query(async () => {
    const [p, m, t] = await Promise.all([db.select().from(projects).orderBy(asc(projects.dueOn)), db.select().from(milestones).orderBy(asc(milestones.dueOn)), db.select({ projectId: tasks.projectId, milestoneId: tasks.milestoneId, status: tasks.status }).from(tasks).where(isNotNull(tasks.projectId))]);
    return p.map((x) => {
      const mine = t.filter((y) => y.projectId === x.id);
      return { ...x, total: mine.length, done: mine.filter((y) => y.status === "done").length, milestones: m.filter((y) => y.projectId === x.id).map((y) => ({ ...y, total: mine.filter((z) => z.milestoneId === y.id).length, done: mine.filter((z) => z.milestoneId === y.id && z.status === "done").length })) };
    });
  }),
  get: authed.input(id).query(async ({ ctx, input }) => {
    const t = await openTask(ctx.viewer, input.id);
    return { ...t, risk: risk(t), comments: await db.select().from(taskComments).where(eq(taskComments.taskId, t.id)).orderBy(asc(taskComments.createdAt)) };
  }),
  create: authed.input(taskInput).mutation(async ({ ctx, input }) => {
    const assigneeId = input.assigneeId ?? ctx.viewer.id;
    await checkAssignee(ctx.viewer, assigneeId);
    const [t] = await db.insert(tasks).values({ ...input, assigneeId, createdById: ctx.viewer.id }).returning();
    if (assigneeId !== ctx.viewer.id) await notify(assigneeId, { kind: "task", title: `${ctx.viewer.name} gave you a task`, body: t.title, href: "/tasks" });
    return { id: t.id, summary: t.title };
  }),
  update: authed.input(taskInput.partial().extend({ id: z.uuid(), status: z.enum(["todo", "in_progress", "blocked", "done"]).optional(), blocker: text.optional() })).mutation(async ({ ctx, input: { id: tid, ...patch } }) => {
    const t = await openTask(ctx.viewer, tid);
    if (patch.assigneeId !== undefined && patch.assigneeId !== t.assigneeId) {
      await checkAssignee(ctx.viewer, patch.assigneeId);
      await notify(patch.assigneeId, { kind: "task", title: `${ctx.viewer.name} gave you a task`, body: t.title, href: "/tasks" });
    }
    const status = patch.status ?? t.status;
    if (status === "blocked" && !(patch.blocker ?? t.blocker)) fail("Say what is blocking this task.");
    await db.update(tasks).set({ ...patch, ...(patch.status ? { completedAt: status === "done" ? (t.completedAt ?? new Date()) : null, blocker: status === "blocked" ? (patch.blocker ?? t.blocker) : "" } : {}) }).where(eq(tasks.id, tid));
    if (patch.status === "blocked") await notify([t.createdById ?? ""].filter((x) => x !== ctx.viewer.id), { kind: "task", title: "A task is blocked", body: `${t.title}: ${patch.blocker ?? t.blocker}`, href: "/tasks" });
    return { id: tid, summary: patch.status ? `${t.title}: ${patch.status}` : t.title };
  }),
  remove: authed.input(id).mutation(async ({ ctx, input }) => {
    const t = await openTask(ctx.viewer, input.id);
    if (t.createdById !== ctx.viewer.id && !has(ctx.viewer, "tasks.team")) fail("Only the person who made this task can delete it.", "FORBIDDEN");
    await db.delete(tasks).where(eq(tasks.id, t.id));
    return { summary: `Deleted ${t.title}` };
  }),
  comment: authed.input(z.object({ id: z.uuid(), kind: z.enum(["comment", "note", "feedback"]), body: text.min(1) })).mutation(async ({ ctx, input }) => {
    const t = await openTask(ctx.viewer, input.id);
    await db.insert(taskComments).values({ taskId: t.id, authorId: ctx.viewer.id, kind: input.kind, body: input.body });
    await notify([t.assigneeId ?? "", t.createdById ?? ""].filter((x) => x && x !== ctx.viewer.id), { kind: "task", title: `${ctx.viewer.name} wrote on "${t.title}"`, body: input.body, href: "/tasks" });
    return { id: t.id, summary: `${input.kind} on ${t.title}` };
  }),
  saveProject: allow("tasks.team").input(z.object({ id: z.uuid().optional(), name: text.min(2), description: text.default(""), ownerId: z.uuid().nullish(), dueOn: day, status: z.enum(["active", "done", "on_hold"]).default("active"), color: z.string().default("violet") })).mutation(async ({ input: { id: pid, ...p } }) => {
    const [row] = pid ? await db.update(projects).set(p).where(eq(projects.id, pid)).returning() : await db.insert(projects).values(p).returning();
    return { id: row.id, summary: `Saved the project ${p.name}` };
  }),
  addMilestone: allow("tasks.team").input(z.object({ projectId: z.uuid(), title: text.min(2), dueOn: day })).mutation(async ({ input }) => {
    await db.insert(milestones).values(input);
    return { summary: `Milestone: ${input.title}` };
  }),
  toggleMilestone: allow("tasks.team").input(z.object({ id: z.uuid(), done: z.boolean() })).mutation(async ({ input }) => {
    const [m] = await db.update(milestones).set({ doneAt: input.done ? new Date() : null }).where(eq(milestones.id, input.id)).returning();
    return { summary: `${input.done ? "Reached" : "Reopened"} the milestone ${m?.title ?? ""}` };
  }),
});

export const onboardingRouter = router({
  runs: authed.query(async ({ ctx }) => {
    const ids = await visibleIds(ctx.viewer);
    const [runs, rows] = await Promise.all([db.select().from(workflowRuns).orderBy(desc(workflowRuns.startOn)), db.select().from(tasks).where(isNotNull(tasks.workflowRunId)).orderBy(asc(tasks.dueOn))]);
    return runs
      .map((r) => ({ ...r, tasks: rows.filter((t) => t.workflowRunId === r.id).map((t) => ({ ...t, late: t.status !== "done" && Boolean(t.dueOn && t.dueOn < today()) })) }))
      .map((r) => ({ ...r, progress: pct(r.tasks.filter((t) => t.status === "done").length, r.tasks.length) }))
      .filter((r) => !ids || ids.includes(r.employeeId) || r.tasks.some((t) => t.assigneeId === ctx.viewer.id));
  }),
  templates: allow("automations.manage", "onboarding.manage").query(() => db.select().from(workflowTemplates).orderBy(asc(workflowTemplates.kind), asc(workflowTemplates.name))),
  saveTemplate: allow("automations.manage", "onboarding.manage").input(z.object({ id: z.uuid().optional(), name: text.min(2), kind: z.enum(["onboarding", "offboarding"]), seniority: z.enum(["junior", "mid", "senior", "lead"]).nullish(), steps: z.array(z.object({ title: text.min(2), owner: z.enum(["hr", "manager", "it", "finance", "employee"]), offsetDays: z.number().int().min(-60).max(365) })).min(1, "Add at least one step") })).mutation(async ({ input: { id: tid, ...t } }) => {
    const values = { ...t, seniority: t.seniority ?? null };
    if (tid) await db.update(workflowTemplates).set(values).where(eq(workflowTemplates.id, tid));
    else await db.insert(workflowTemplates).values(values);
    return { id: tid, summary: `Saved the checklist ${t.name}` };
  }),
  deleteTemplate: allow("automations.manage", "onboarding.manage").input(id).mutation(async ({ input }) => {
    await db.update(workflowRuns).set({ templateId: null }).where(eq(workflowRuns.templateId, input.id));
    const [t] = await db.delete(workflowTemplates).where(eq(workflowTemplates.id, input.id)).returning();
    return { summary: `Deleted the checklist ${t?.name ?? ""}` };
  }),
  start: allow("onboarding.manage").input(z.object({ employeeId: z.uuid(), kind: z.enum(["onboarding", "offboarding"]), startOn: z.iso.date(), templateId: z.uuid().optional() })).mutation(async ({ input }) => {
    const r = await startWorkflow(input.employeeId, input.kind, input.startOn, input.templateId);
    return { id: r.run.id, summary: `${r.run.name}: ${r.count} tasks` };
  }),
});

const actions = z.array(z.object({ type: z.enum(Object.keys(ACTION_NAMES) as [string, ...string[]]), params: z.record(z.string(), z.string().max(400)) })).min(1, "Add at least one action");
export const automationsRouter = router({
  list: allow("automations.manage").query(async () => {
    const [rules, runs, letters] = await Promise.all([db.select().from(automationRules).orderBy(desc(automationRules.active), asc(automationRules.name)), db.select().from(automationRuns).orderBy(desc(automationRuns.at)).limit(100), db.select({ name: signTemplates.name }).from(signTemplates).orderBy(asc(signTemplates.name))]);
    return { rules, runs: runs.map((r) => ({ ...r, rule: rules.find((x) => x.id === r.ruleId)?.name ?? "" })), letters: letters.map((l) => l.name) };
  }),
  save: allow("automations.manage").input(z.object({ id: z.uuid().optional(), name: text.min(3), trigger: z.enum(Object.keys(TRIGGER_NAMES) as [Trigger, ...Trigger[]]), conditions: z.record(z.string(), z.string()).default({}), actions, active: z.boolean().default(true) })).mutation(async ({ input: { id: rid, ...r } }) => {
    if (rid) await db.update(automationRules).set(r).where(eq(automationRules.id, rid));
    else await db.insert(automationRules).values(r);
    return { id: rid, summary: `Saved the automation ${r.name}` };
  }),
  toggle: allow("automations.manage").input(z.object({ id: z.uuid(), active: z.boolean() })).mutation(async ({ input }) => {
    const [r] = await db.update(automationRules).set({ active: input.active }).where(eq(automationRules.id, input.id)).returning();
    return { id: input.id, summary: `Turned ${input.active ? "on" : "off"}: ${r?.name}` };
  }),
  remove: allow("automations.manage").input(id).mutation(async ({ input }) => {
    const [r] = await db.delete(automationRules).where(eq(automationRules.id, input.id)).returning();
    return { summary: `Deleted the automation ${r?.name ?? ""}` };
  }),
  /** Runs one rule's trigger against a chosen employee so the result can be checked. */
  test: allow("automations.manage").input(z.object({ trigger: z.enum(Object.keys(TRIGGER_NAMES) as [Trigger, ...Trigger[]]), employeeId: z.uuid() })).mutation(async ({ input }) => {
    const e = one(await db.select().from(employees).where(and(eq(employees.id, input.employeeId), ne(employees.status, "exited"))), "Employee");
    await emit(input.trigger, { subject: e.name, employeeId: e.id, managerId: e.managerId, seniority: e.seniority, grade: e.grade });
    return { summary: `Ran "${TRIGGER_NAMES[input.trigger]}" for ${e.name}` };
  }),
});
