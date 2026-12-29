import { and, asc, desc, eq, gte, inArray, isNotNull, ne, or } from "drizzle-orm";
import { z } from "zod";
import { attendanceDays, courses, db, employees, enrolments, goals, goalUpdates, kpis, kpiValues, meetingActions, meetings, questionTemplates, reviewCycles, reviewResponses, reviews, surveyInvites, surveyResponses, surveys, tasks, type GoalStatus } from "@/db";
import { addDays, dayOf, fmtDay, fmtDateTime, instant, lastMonths, monthEnd, monthStart, timeOf, today, weekday } from "@/lib/dates";
import { avg, pct, sum } from "@/lib/format";
import { emit } from "../automations";
import { calendarToken } from "../links";
import { notify } from "../notify";
import { assertVisible, has, visibleIds } from "../scope";
import type { Viewer } from "../session";
import { joinLink } from "../services/calls";
import { allow, authed, fail, one, router } from "../trpc";

const id = z.object({ id: z.uuid() });
const text = z.string().trim().max(1000);
const day = z.iso.date();
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/* ---------- 1:1s ---------- */
const meetingInput = z.object({ title: text.min(2), participantIds: z.array(z.uuid()).min(1, "Add at least one person").max(12), date: day, time: clock, durationMin: z.number().int().min(10).max(240), repeatDays: z.number().int().min(0).max(90), provider: z.enum(["in_person", "meet", "teams"]), joinUrl: z.union([z.url({ protocol: /^https$/ }), z.literal("")]).default(""), questions: z.array(text).max(20).default([]) });
const inMeeting = (v: Viewer, m: typeof meetings.$inferSelect) => m.hostId === v.id || m.participantIds.includes(v.id);
/** Friday and Saturday are the weekend at head office, so repeats move to Sunday. */
const workday = (d: string) => (weekday(d) === 5 ? addDays(d, 2) : weekday(d) === 6 ? addDays(d, 1) : d);

export const meetingsRouter = router({
  calendarLink: authed.query(({ ctx }) => `/api/calendar?token=${calendarToken(ctx.viewer.userId)}`),
  list: authed.query(async ({ ctx }) => {
    const [rows, actions, templates] = await Promise.all([db.select().from(meetings).orderBy(desc(meetings.startsAt)), db.select().from(meetingActions).orderBy(asc(meetingActions.dueOn)), db.select().from(questionTemplates).where(eq(questionTemplates.kind, "one_on_one")).orderBy(asc(questionTemplates.name))]);
    const mine = rows.filter((m) => inMeeting(ctx.viewer, m));
    const ids = await visibleIds(ctx.viewer);
    // Managers see who has gone without a 1:1, but never open notes from other people's meetings.
    const team = ctx.viewer.role.scope === "self" ? [] : (await db.select({ id: employees.id }).from(employees).where(and(eq(employees.managerId, ctx.viewer.id), ne(employees.status, "exited")))).map((e) => {
      const last = mine.find((m) => m.status === "completed" && m.hostId === ctx.viewer.id && m.participantIds.includes(e.id));
      const next = mine.findLast((m) => m.status === "scheduled" && m.startsAt > new Date() && m.participantIds.includes(e.id));
      return { employeeId: e.id, lastAt: last?.startsAt ?? null, nextAt: next?.startsAt ?? null };
    });
    return { meetings: mine.map((m) => ({ ...m, actions: actions.filter((a) => a.meetingId === m.id) })), templates, team, canSchedule: !ids || ids.length > 0 };
  }),
  save: authed.input(meetingInput.extend({ id: z.uuid().optional() })).mutation(async ({ ctx, input: { id: mid, date, time, questions, ...m } }) => {
    const participantIds = m.participantIds.filter((p) => p !== ctx.viewer.id);
    if (!participantIds.length) fail("Add someone other than yourself.");
    const startsAt = instant(date, time);
    if (mid) {
      const old = one(await db.select().from(meetings).where(eq(meetings.id, mid)), "Meeting");
      if (old.hostId !== ctx.viewer.id) fail("Only the host can change this meeting.", "FORBIDDEN");
      const agenda = questions.map((q) => old.agenda.find((a) => a.q === q) ?? { q, a: "" });
      await db.update(meetings).set({ ...m, participantIds, startsAt, agenda, joinUrl: m.joinUrl || (m.provider === old.provider ? old.joinUrl : await joinLink(m.provider, m.title, startsAt, m.durationMin)) }).where(eq(meetings.id, mid));
      if (old.startsAt.getTime() !== startsAt.getTime()) await notify(participantIds, { kind: "meeting", title: `Moved: ${m.title}`, body: fmtDateTime(startsAt), href: "/one-on-ones" });
      return { id: mid, summary: `Changed ${m.title}, ${fmtDateTime(startsAt)}` };
    }
    const joinUrl = m.joinUrl || (await joinLink(m.provider, m.title, startsAt, m.durationMin));
    const [row] = await db.insert(meetings).values({ ...m, joinUrl, participantIds, hostId: ctx.viewer.id, startsAt, agenda: questions.map((q) => ({ q, a: "" })) }).returning();
    if (m.repeatDays) await db.update(meetings).set({ seriesId: row.id }).where(eq(meetings.id, row.id));
    await notify(participantIds, { kind: "meeting", title: `${ctx.viewer.name} booked a 1:1`, body: `${m.title}, ${fmtDateTime(startsAt)}`, href: "/one-on-ones" });
    return { id: row.id, summary: `${m.title}, ${fmtDateTime(startsAt)}`, needsLink: m.provider !== "in_person" && !joinUrl };
  }),
  duplicate: authed.input(id).mutation(async ({ ctx, input }) => {
    const m = one(await db.select().from(meetings).where(eq(meetings.id, input.id)), "Meeting");
    if (m.hostId !== ctx.viewer.id) fail("Only the host can copy this meeting.", "FORBIDDEN");
    const startsAt = instant(workday(addDays(today() > dayOf(m.startsAt) ? today() : dayOf(m.startsAt), 7)), timeOf(m.startsAt));
    const [row] = await db.insert(meetings).values({ title: m.title, hostId: m.hostId, participantIds: m.participantIds, durationMin: m.durationMin, provider: m.provider, joinUrl: m.joinUrl, startsAt, agenda: m.agenda.map((a) => ({ q: a.q, a: "" })) }).returning();
    return { id: row.id, summary: `Copied ${m.title} to ${fmtDateTime(startsAt)}` };
  }),
  cancel: authed.input(id).mutation(async ({ ctx, input }) => {
    const m = one(await db.select().from(meetings).where(eq(meetings.id, input.id)), "Meeting");
    if (m.hostId !== ctx.viewer.id) fail("Only the host can cancel this meeting.", "FORBIDDEN");
    await db.update(meetings).set({ status: "cancelled" }).where(eq(meetings.id, m.id));
    await notify(m.participantIds, { kind: "meeting", title: `Cancelled: ${m.title}`, body: fmtDateTime(m.startsAt), href: "/one-on-ones" });
    return { id: m.id, summary: `Cancelled ${m.title}` };
  }),
  saveNotes: authed.input(z.object({ id: z.uuid(), notes: z.string().max(20_000), agenda: z.array(z.object({ q: text, a: z.string().max(5000) })), complete: z.boolean().default(false) })).mutation(async ({ ctx, input }) => {
    const m = one(await db.select().from(meetings).where(eq(meetings.id, input.id)), "Meeting");
    if (!inMeeting(ctx.viewer, m)) fail("You are not in this meeting.", "FORBIDDEN");
    const finish = input.complete && m.status === "scheduled";
    await db.update(meetings).set({ notes: input.notes, agenda: input.agenda, ...(finish ? { status: "completed" as const } : {}) }).where(eq(meetings.id, m.id));
    if (finish && m.repeatDays) {
      // The next meeting in the series is made when this one is finished.
      let next = addDays(dayOf(m.startsAt), m.repeatDays);
      while (next < today()) next = addDays(next, m.repeatDays);
      await db.insert(meetings).values({ title: m.title, hostId: m.hostId, participantIds: m.participantIds, durationMin: m.durationMin, provider: m.provider, joinUrl: m.joinUrl, repeatDays: m.repeatDays, seriesId: m.seriesId, startsAt: instant(workday(next), timeOf(m.startsAt)), agenda: m.agenda.map((a) => ({ q: a.q, a: "" })) });
    }
    return { id: m.id, summary: finish ? `Finished ${m.title}` : `Saved notes for ${m.title}` };
  }),
  addAction: authed.input(z.object({ meetingId: z.uuid(), text: text.min(2), ownerId: z.uuid(), dueOn: day.nullish() })).mutation(async ({ ctx, input }) => {
    const m = one(await db.select().from(meetings).where(eq(meetings.id, input.meetingId)), "Meeting");
    if (!inMeeting(ctx.viewer, m) || ![m.hostId, ...m.participantIds].includes(input.ownerId)) fail("Choose someone in this meeting.", "FORBIDDEN");
    await db.insert(meetingActions).values(input);
    await db.insert(tasks).values({ title: input.text, assigneeId: input.ownerId, createdById: ctx.viewer.id, dueOn: input.dueOn, description: `Action from ${m.title}`, source: "1:1" });
    return { id: m.id, summary: `Action: ${input.text}` };
  }),
  toggleAction: authed.input(z.object({ id: z.uuid(), done: z.boolean() })).mutation(async ({ ctx, input }) => {
    const a = one(await db.select().from(meetingActions).where(eq(meetingActions.id, input.id)), "Action");
    const m = one(await db.select().from(meetings).where(eq(meetings.id, a.meetingId)), "Meeting");
    if (!inMeeting(ctx.viewer, m)) fail("You are not in this meeting.", "FORBIDDEN");
    await db.update(meetingActions).set({ done: input.done }).where(eq(meetingActions.id, a.id));
    return { id: a.id, summary: `${input.done ? "Done" : "Reopened"}: ${a.text}` };
  }),
  saveTemplate: allow("performance.team", "performance.manage").input(z.object({ id: z.uuid().optional(), name: text.min(2), kind: z.enum(["one_on_one", "review"]), questions: z.array(text.min(3)).min(1).max(20), criteria: z.array(z.object({ name: text.min(2), weight: z.number().min(1).max(10) })).max(12).default([]) })).mutation(async ({ ctx, input: { id: tid, ...t } }) => {
    if (t.kind === "review" && !has(ctx.viewer, "performance.manage")) fail("Only HR can edit review templates.", "FORBIDDEN");
    if (t.kind === "review" && !t.criteria.length) fail("Add at least one scoring criterion.");
    if (tid) {
      if (one(await db.select().from(questionTemplates).where(eq(questionTemplates.id, tid)), "Template").kind !== t.kind) fail("This template belongs to another module.");
      await db.update(questionTemplates).set(t).where(eq(questionTemplates.id, tid));
    } else await db.insert(questionTemplates).values(t);
    return { id: tid, summary: `Saved the template ${t.name}` };
  }),
});

/* ---------- goals ---------- */
export const goalProgress = (g: { startValue: number; target: number; current: number }) => {
  const span = g.target - g.startValue;
  return span === 0 ? (g.current === g.target ? 100 : 0) : Math.max(0, Math.min(100, Math.round(((g.current - g.startValue) / span) * 100)));
};
const goalInput = z.object({ title: text.min(3), description: text.default(""), level: z.enum(["company", "department", "team", "individual"]), parentId: z.uuid().nullish(), ownerId: z.uuid().nullish(), departmentId: z.uuid().nullish(), metric: text.default("Progress"), unit: z.string().max(20).default("%"), startValue: z.number(), target: z.number(), weight: z.number().int().min(1).max(10).default(1), timeframe: z.enum(["Q1", "Q2", "Q3", "Q4", "Annual"]), year: z.number().int().min(2020).max(2100), dueOn: day.nullish() });
async function goalAccess(v: Viewer, g: { level: string; ownerId?: string | null }) {
  if (has(v, "performance.manage")) return;
  if (g.level === "company" || g.level === "department") fail("Only HR and leadership can change company and department goals.", "FORBIDDEN");
  if (g.ownerId === v.id) return;
  if (!has(v, "performance.team") || !g.ownerId) fail("You can only change your own goals.", "FORBIDDEN");
  await assertVisible(v, g.ownerId!);
}

export const goalsRouter = router({
  list: authed.query(async ({ ctx }) => {
    const ids = await visibleIds(ctx.viewer);
    const rows = await db.select().from(goals).orderBy(desc(goals.year), asc(goals.dueOn));
    const progress = new Map<string, number>();
    const roll = (g: (typeof rows)[number], depth = 0): number => {
      const kids = depth > 6 ? [] : rows.filter((r) => r.parentId === g.id);
      // A goal with goals under it shows their weighted average.
      const p = kids.length ? Math.round(sum(kids, (k) => roll(k, depth + 1) * k.weight) / sum(kids, (k) => k.weight)) : goalProgress(g);
      progress.set(g.id, p);
      return p;
    };
    rows.forEach((g) => progress.has(g.id) || roll(g));
    return rows.filter((g) => !ids || g.level !== "individual" || (g.ownerId && ids.includes(g.ownerId))).map((g) => ({ ...g, progress: progress.get(g.id) ?? 0, own: goalProgress(g), children: rows.filter((r) => r.parentId === g.id).length }));
  }),
  updates: authed.input(id).query(async ({ ctx, input }) => {
    const g = one(await db.select().from(goals).where(eq(goals.id, input.id)), "Goal");
    if (g.level === "individual" && g.ownerId) await assertVisible(ctx.viewer, g.ownerId);
    return db.select().from(goalUpdates).where(eq(goalUpdates.goalId, g.id)).orderBy(desc(goalUpdates.at));
  }),
  save: authed.input(goalInput.extend({ id: z.uuid().optional() })).mutation(async ({ ctx, input: { id: gid, ...g } }) => {
    const ownerId = g.ownerId ?? ctx.viewer.id;
    await goalAccess(ctx.viewer, { level: g.level, ownerId });
    if (g.target === g.startValue) fail("The target has to differ from the starting value.");
    if (g.parentId === gid && gid) fail("A goal can't sit under itself.");
    if (gid) {
      await goalAccess(ctx.viewer, one(await db.select().from(goals).where(eq(goals.id, gid)), "Goal"));
      await db.update(goals).set({ ...g, ownerId }).where(eq(goals.id, gid));
      return { id: gid, summary: `Changed the goal ${g.title}` };
    }
    const [row] = await db.insert(goals).values({ ...g, ownerId, current: g.startValue }).returning();
    if (ownerId !== ctx.viewer.id) await notify(ownerId, { kind: "goal", title: "You have a new goal", body: g.title, href: "/goals" });
    return { id: row.id, summary: `Goal: ${g.title}` };
  }),
  update: authed.input(z.object({ id: z.uuid(), value: z.number(), status: z.enum(["on_track", "at_risk", "achieved"]).optional(), note: text.default("") })).mutation(async ({ ctx, input }) => {
    const g = one(await db.select().from(goals).where(eq(goals.id, input.id)), "Goal");
    await goalAccess(ctx.viewer, g);
    const done = goalProgress({ ...g, current: input.value }) >= 100;
    const status: GoalStatus = done ? "achieved" : input.status === "achieved" ? "on_track" : (input.status ?? g.status);
    await db.update(goals).set({ current: input.value, status }).where(eq(goals.id, g.id));
    await db.insert(goalUpdates).values({ goalId: g.id, value: input.value, note: input.note, byId: ctx.viewer.id });
    return { id: g.id, summary: `${g.title}: ${input.value} ${g.unit}` };
  }),
  remove: authed.input(id).mutation(async ({ ctx, input }) => {
    const g = one(await db.select().from(goals).where(eq(goals.id, input.id)), "Goal");
    await goalAccess(ctx.viewer, g);
    await db.transaction(async (tx) => {
      await tx.update(goals).set({ parentId: g.parentId }).where(eq(goals.parentId, g.id));
      await tx.delete(goals).where(eq(goals.id, g.id));
    });
    return { summary: `Deleted the goal ${g.title}` };
  }),
});

/* ---------- KPIs ---------- */
/** Live figures an automatic KPI can read, for one month and optionally one department. */
export const KPI_SOURCES: Record<string, { name: string; unit: string; read: (month: string, departmentId: string | null) => Promise<number | null> }> = {
  absence_rate: { name: "Absence rate", unit: "%", read: async (m, d) => { const r = await monthDays(m, d); return r.length ? (r.filter((x) => x.status === "absent").length / r.length) * 100 : null; } },
  on_time_rate: { name: "On-time arrival", unit: "%", read: async (m, d) => { const r = (await monthDays(m, d)).filter((x) => x.status !== "absent"); return r.length ? (r.filter((x) => x.status === "present").length / r.length) * 100 : null; } },
  turnover: { name: "Staff turnover", unit: "%", read: async (m, d) => { const p = await db.select().from(employees).where(d ? eq(employees.departmentId, d) : undefined); const here = p.filter((x) => x.joinedOn <= monthEnd(m) && (!x.exitOn || x.exitOn >= monthStart(m))); return here.length ? (here.filter((x) => x.exitOn && x.exitOn <= monthEnd(m)).length / here.length) * 100 : null; } },
  training_done: { name: "Required training finished", unit: "%", read: async (m, d) => { const r = await db.select({ done: enrolments.completedAt, made: enrolments.createdAt }).from(enrolments).innerJoin(courses, eq(enrolments.courseId, courses.id)).innerJoin(employees, eq(enrolments.employeeId, employees.id)).where(and(eq(courses.required, true), d ? eq(employees.departmentId, d) : undefined)); const by = r.filter((x) => dayOf(x.made) <= monthEnd(m)); return by.length ? (by.filter((x) => x.done && dayOf(x.done) <= monthEnd(m)).length / by.length) * 100 : null; } },
  tasks_on_time: { name: "Tasks finished on time", unit: "%", read: async (m, d) => { const r = await db.select({ due: tasks.dueOn, done: tasks.completedAt }).from(tasks).leftJoin(employees, eq(tasks.assigneeId, employees.id)).where(and(isNotNull(tasks.dueOn), gte(tasks.dueOn, monthStart(m)), d ? eq(employees.departmentId, d) : undefined)); const by = r.filter((x) => x.due! <= monthEnd(m) && x.due! <= today()); return by.length ? (by.filter((x) => x.done && dayOf(x.done) <= x.due!).length / by.length) * 100 : null; } },
};
const monthDays = (m: string, d: string | null) => db.select({ status: attendanceDays.status, date: attendanceDays.date }).from(attendanceDays).innerJoin(employees, eq(attendanceDays.employeeId, employees.id)).where(and(gte(attendanceDays.date, monthStart(m)), d ? eq(employees.departmentId, d) : undefined)).then((r) => r.filter((x) => x.date <= monthEnd(m)));

/** Reads live sources, stores this month's value and warns the owner when a limit is crossed. */
export async function refreshKpis() {
  for (const k of await db.select().from(kpis)) {
    const src = k.source ? KPI_SOURCES[k.source] : undefined;
    if (!src) continue;
    for (const m of lastMonths(6)) {
      const value = await src.read(m, k.departmentId);
      if (value !== null) await db.insert(kpiValues).values({ kpiId: k.id, period: monthStart(m), value: Math.round(value * 10) / 10 }).onConflictDoUpdate({ target: [kpiValues.kpiId, kpiValues.period], set: { value: Math.round(value * 10) / 10 } });
    }
    await alertKpi(k.id);
  }
}
async function alertKpi(kpiId: string) {
  const k = one(await db.select().from(kpis).where(eq(kpis.id, kpiId)), "KPI");
  const [v] = await db.select().from(kpiValues).where(eq(kpiValues.kpiId, k.id)).orderBy(desc(kpiValues.period)).limit(1);
  if (!v) return;
  const low = k.alertBelow !== null && v.value < k.alertBelow;
  const high = k.alertAbove !== null && v.value > k.alertAbove;
  if (!low && !high) return;
  const sent = await notify(k.ownerId, { kind: "kpi", title: `${k.name} is ${low ? "below" : "above"} its limit`, body: `Now ${v.value} ${k.unit}, limit ${low ? k.alertBelow : k.alertAbove} ${k.unit}`, href: "/kpis", dedupe: `kpi:${k.id}:${v.period}:${low ? "low" : "high"}` });
  if (sent) await emit("kpi.alert", { subject: k.name, employeeId: k.ownerId });
}

export const kpisRouter = router({
  list: authed.query(async ({ ctx }) => {
    const manage = has(ctx.viewer, "performance.manage");
    const [rows, values] = await Promise.all([db.select().from(kpis).orderBy(asc(kpis.name)), db.select().from(kpiValues).orderBy(asc(kpiValues.period))]);
    return {
      sources: Object.entries(KPI_SOURCES).map(([value, s]) => ({ value, label: s.name, unit: s.unit })),
      kpis: rows.filter((k) => manage || ctx.viewer.role.scope !== "self" || !k.departmentId || k.departmentId === ctx.viewer.departmentId || k.ownerId === ctx.viewer.id).map((k) => {
        const mine = values.filter((v) => v.kpiId === k.id);
        const last = mine.at(-1);
        const score = !last ? null : k.higherIsBetter ? (k.target ? (last.value / k.target) * 100 : 100) : last.value <= k.target ? 100 : (k.target / last.value) * 100;
        const peers = rows.filter((p) => p.id !== k.id && p.unit === k.unit && p.name === k.name).map((p) => values.filter((v) => v.kpiId === p.id).at(-1)?.value).filter((x): x is number => x !== undefined);
        return { ...k, values: mine.slice(-12), last: last ?? null, previous: mine.at(-2) ?? null, score: score === null ? null : Math.round(Math.min(120, Math.max(0, score))), teamAverage: peers.length ? avg(peers) : null, alert: last ? (k.alertBelow !== null && last.value < k.alertBelow ? "below" : k.alertAbove !== null && last.value > k.alertAbove ? "above" : null) : null, canEdit: manage || k.ownerId === ctx.viewer.id };
      }),
    };
  }),
  save: allow("performance.manage").input(z.object({ id: z.uuid().optional(), name: text.min(2), description: text.default(""), kind: z.enum(["quantitative", "qualitative"]), unit: z.string().max(20).default(""), target: z.number(), higherIsBetter: z.boolean(), frequency: z.enum(["weekly", "monthly", "quarterly"]), source: z.string().nullish(), ownerId: z.uuid(), departmentId: z.uuid().nullish(), industryAverage: z.number().nullish(), alertBelow: z.number().nullish(), alertAbove: z.number().nullish() })).mutation(async ({ input: { id: kid, ...k } }) => {
    const source = k.source && k.source in KPI_SOURCES ? k.source : null;
    if (kid) await db.update(kpis).set({ ...k, source }).where(eq(kpis.id, kid));
    else await db.insert(kpis).values({ ...k, source });
    if (source) await refreshKpis();
    return { id: kid, summary: `KPI: ${k.name}` };
  }),
  record: authed.input(z.object({ id: z.uuid(), period: day, value: z.number(), note: text.default("") })).mutation(async ({ ctx, input }) => {
    const k = one(await db.select().from(kpis).where(eq(kpis.id, input.id)), "KPI");
    if (k.ownerId !== ctx.viewer.id && !has(ctx.viewer, "performance.manage")) fail("Only the owner can record values.", "FORBIDDEN");
    if (k.source) fail("This KPI updates by itself from live data.");
    if (k.kind === "qualitative" && (input.value < 1 || input.value > 5)) fail("Rate a qualitative KPI from 1 to 5.");
    await db.insert(kpiValues).values({ kpiId: k.id, period: input.period, value: input.value, note: input.note }).onConflictDoUpdate({ target: [kpiValues.kpiId, kpiValues.period], set: { value: input.value, note: input.note } });
    await alertKpi(k.id);
    return { id: k.id, summary: `${k.name}: ${input.value} ${k.unit}` };
  }),
  remove: allow("performance.manage").input(id).mutation(async ({ input }) => {
    const [k] = await db.delete(kpis).where(eq(kpis.id, input.id)).returning();
    return { summary: `Deleted the KPI ${k?.name ?? ""}` };
  }),
});

/* ---------- reviews ---------- */
const WEIGHT = { manager: 0.5, peer: 0.2, report: 0.2, self: 0.1 };
export function scoreReview(responses: { relation: keyof typeof WEIGHT; ratings: Record<string, number>; submittedAt: Date | null }[], criteria: { name: string; weight: number }[]) {
  const done = responses.filter((r) => r.submittedAt);
  const one = (r: Record<string, number>) => { const c = criteria.filter((x) => r[x.name]); return c.length ? sum(c, (x) => r[x.name] * x.weight) / sum(c, (x) => x.weight) : null; };
  const bySource = (Object.keys(WEIGHT) as (keyof typeof WEIGHT)[]).map((relation) => { const xs = done.filter((r) => r.relation === relation).map((r) => one(r.ratings)).filter((x): x is number => x !== null); return { relation, count: xs.length, score: xs.length ? avg(xs) : null }; });
  const used = bySource.filter((s) => s.score !== null);
  const overall = used.length ? sum(used, (s) => s.score! * WEIGHT[s.relation]) / sum(used, (s) => WEIGHT[s.relation]) : null;
  const byCriterion = criteria.map((c) => {
    const of = (rel: (r: string) => boolean) => { const xs = done.filter((r) => rel(r.relation) && r.ratings[c.name]).map((r) => r.ratings[c.name]); return xs.length ? avg(xs) : null; };
    const self = of((r) => r === "self");
    const others = of((r) => r !== "self");
    return { name: c.name, self, others, gap: self !== null && others !== null ? self - others : null };
  });
  return {
    overall, bySource, byCriterion,
    strengths: byCriterion.filter((c) => (c.others ?? 0) >= 4).map((c) => c.name),
    // Someone who rates themself well above everyone else has a blind spot there.
    blindSpots: byCriterion.filter((c) => (c.gap ?? 0) >= 1).map((c) => c.name),
    growth: byCriterion.filter((c) => c.others !== null && c.others < 3).map((c) => c.name),
  };
}

export const reviewsRouter = router({
  list: authed.query(async ({ ctx }) => {
    const v = ctx.viewer;
    const ids = await visibleIds(v);
    const [cycles, templates, rows, responses] = await Promise.all([db.select().from(reviewCycles).orderBy(desc(reviewCycles.startsOn)), db.select().from(questionTemplates).where(eq(questionTemplates.kind, "review")), db.select().from(reviews), db.select().from(reviewResponses)]);
    const byCycle = new Map(cycles.map((c) => [c.id, c]));
    const seen = rows.filter((r) => !ids || ids.includes(r.employeeId)).map((r) => {
      const mine = responses.filter((x) => x.reviewId === r.id);
      return { id: r.id, cycleId: r.cycleId, employeeId: r.employeeId, managerId: r.managerId, status: r.status, score: r.status === "completed" || r.managerId === v.id || has(v, "performance.manage") ? r.score : null, completedAt: r.completedAt, submitted: mine.filter((x) => x.submittedAt).length, asked: mine.length, self: mine.some((x) => x.relation === "self" && x.submittedAt), manager: mine.some((x) => x.relation === "manager" && x.submittedAt), late: r.status === "open" && byCycle.get(r.cycleId)!.dueOn < today() };
    });
    const todo = responses.filter((x) => x.reviewerId === v.id && !x.submittedAt).map((x) => ({ id: x.id, relation: x.relation, review: rows.find((r) => r.id === x.reviewId)! })).filter((x) => x.review.status === "open" && byCycle.get(x.review.cycleId)?.status === "active").map((x) => ({ responseId: x.id, relation: x.relation, employeeId: x.review.employeeId, cycle: byCycle.get(x.review.cycleId)!.name, dueOn: byCycle.get(x.review.cycleId)!.dueOn }));
    return { cycles, templates, reviews: seen, todo };
  }),
  form: authed.input(z.object({ responseId: z.uuid() })).query(async ({ ctx, input }) => {
    const x = one(await db.select().from(reviewResponses).where(eq(reviewResponses.id, input.responseId)), "Review");
    if (x.reviewerId !== ctx.viewer.id) fail("This review form belongs to someone else.", "FORBIDDEN");
    const r = one(await db.select().from(reviews).where(eq(reviews.id, x.reviewId)), "Review");
    const c = one(await db.select().from(reviewCycles).where(eq(reviewCycles.id, r.cycleId)), "Cycle");
    const t = one(await db.select().from(questionTemplates).where(eq(questionTemplates.id, c.templateId)), "Template");
    const theirs = x.relation === "self" || x.relation === "manager";
    return { response: x, employeeId: r.employeeId, cycle: c, questions: t.questions, criteria: t.criteria, goals: theirs ? await db.select().from(goals).where(eq(goals.ownerId, r.employeeId)) : [], kpis: theirs ? await db.select({ id: kpis.id, name: kpis.name }).from(kpis).where(eq(kpis.ownerId, r.employeeId)) : [], linkedGoals: r.goalIds, linkedKpis: r.kpiIds };
  }),
  submit: authed.input(z.object({ responseId: z.uuid(), ratings: z.record(z.string(), z.number().int().min(1).max(5)), answers: z.record(z.string(), z.string().max(5000)), goalIds: z.array(z.uuid()).optional(), kpiIds: z.array(z.uuid()).optional() })).mutation(async ({ ctx, input }) => {
    const x = one(await db.select().from(reviewResponses).where(eq(reviewResponses.id, input.responseId)), "Review");
    if (x.reviewerId !== ctx.viewer.id || x.submittedAt) fail("This form is closed.", "FORBIDDEN");
    const r = one(await db.select().from(reviews).where(eq(reviews.id, x.reviewId)), "Review");
    const c = one(await db.select().from(reviewCycles).where(eq(reviewCycles.id, r.cycleId)), "Cycle");
    const t = one(await db.select().from(questionTemplates).where(eq(questionTemplates.id, c.templateId)), "Template");
    if (r.status !== "open") fail("This review is already complete.");
    const lack = t.criteria.filter((k) => !input.ratings[k.name]);
    if (lack.length) fail(`Rate these too: ${lack.map((k) => k.name).join(", ")}`);
    await db.update(reviewResponses).set({ ratings: input.ratings, answers: input.answers, submittedAt: new Date() }).where(eq(reviewResponses.id, x.id));
    const all = await db.select().from(reviewResponses).where(eq(reviewResponses.reviewId, r.id));
    const s = scoreReview(all, t.criteria);
    const link = x.relation === "self" || x.relation === "manager" ? { goalIds: [...new Set([...r.goalIds, ...(input.goalIds ?? [])])], kpiIds: [...new Set([...r.kpiIds, ...(input.kpiIds ?? [])])] } : {};
    await db.update(reviews).set({ score: s.overall, ...link }).where(eq(reviews.id, r.id));
    return { id: r.id, summary: `${x.relation} review submitted` };
  }),
  get: authed.input(id).query(async ({ ctx, input }) => {
    const v = ctx.viewer;
    const r = one(await db.select().from(reviews).where(eq(reviews.id, input.id)), "Review");
    await assertVisible(v, r.employeeId);
    const c = one(await db.select().from(reviewCycles).where(eq(reviewCycles.id, r.cycleId)), "Cycle");
    const t = one(await db.select().from(questionTemplates).where(eq(questionTemplates.id, c.templateId)), "Template");
    const responses = await db.select().from(reviewResponses).where(eq(reviewResponses.reviewId, r.id));
    const full = r.employeeId !== v.id && (r.managerId === v.id || has(v, "performance.manage"));
    // The employee sees results only after the review is finished. Peers and reports stay unnamed.
    const open = full || r.status === "completed";
    const shown = responses.filter((x) => x.submittedAt && (open || x.reviewerId === v.id)).map((x) => ({ id: x.id, relation: x.relation, reviewerId: full || x.relation === "self" || x.relation === "manager" ? x.reviewerId : null, ratings: x.ratings, answers: x.answers, submittedAt: x.submittedAt }));
    const linked = r.goalIds.length ? await db.select().from(goals).where(inArray(goals.id, r.goalIds)) : [];
    const linkedKpis = r.kpiIds.length ? await db.select({ id: kpis.id, name: kpis.name }).from(kpis).where(inArray(kpis.id, r.kpiIds)) : [];
    return { review: open ? r : { ...r, score: null, summary: "", strengths: "", growth: "" }, cycle: c, criteria: t.criteria, questions: t.questions, responses: shown, waiting: full ? responses.filter((x) => !x.submittedAt).map((x) => ({ reviewerId: x.reviewerId, relation: x.relation })) : [], result: open ? scoreReview(responses, t.criteria) : null, goals: linked.map((g) => ({ ...g, progress: goalProgress(g) })), kpis: linkedKpis, canFinish: full && r.status === "open" };
  }),
  finish: allow("performance.team", "performance.manage").input(z.object({ id: z.uuid(), summary: text.min(5), strengths: text.default(""), growth: text.default("") })).mutation(async ({ ctx, input }) => {
    const r = one(await db.select().from(reviews).where(eq(reviews.id, input.id)), "Review");
    if (r.employeeId === ctx.viewer.id || (r.managerId !== ctx.viewer.id && !has(ctx.viewer, "performance.manage"))) fail("Only the manager can finish this review.", "FORBIDDEN");
    if (!(await db.select().from(reviewResponses).where(eq(reviewResponses.reviewId, r.id))).some((x) => x.relation === "manager" && x.submittedAt)) fail("The manager review has to be submitted first.");
    await db.update(reviews).set({ ...input, id: undefined, status: "completed", completedAt: new Date() }).where(eq(reviews.id, r.id));
    await notify(r.employeeId, { kind: "review", title: "Your review is ready", body: input.summary.slice(0, 120), href: "/reviews" });
    return { id: r.id, summary: `Finished the review for ${(await db.select().from(employees).where(eq(employees.id, r.employeeId)))[0].name}` };
  }),
  startCycle: allow("performance.manage").input(z.object({ name: text.min(3), type: z.enum(["quarterly", "mid_year", "annual", "probation"]), templateId: z.uuid(), startsOn: day, dueOn: day, peers: z.boolean(), departmentIds: z.array(z.uuid()).default([]) })).mutation(async ({ input: { departmentIds, ...c } }) => {
    if (c.dueOn <= c.startsOn) fail("The deadline has to be after the start.");
    const people = await db.select().from(employees).where(ne(employees.status, "exited"));
    const who = people.filter((p) => p.managerId && (!departmentIds.length || departmentIds.includes(p.departmentId)));
    if (!who.length) fail("Nobody matches this choice.");
    const cycle = await db.transaction(async (tx) => {
      const [made] = await tx.insert(reviewCycles).values(c).returning();
      const rows = await tx.insert(reviews).values(who.map((p) => ({ cycleId: made.id, employeeId: p.id, managerId: p.managerId }))).returning();
      const responses = rows.flatMap((r) => {
        const me = who.find((p) => p.id === r.employeeId)!;
        const peers = c.peers ? people.filter((p) => p.id !== me.id && p.managerId === me.managerId).slice(0, 2) : [];
        const reports = c.peers ? people.filter((p) => p.managerId === me.id).slice(0, 3) : [];
        return [{ reviewId: r.id, reviewerId: me.id, relation: "self" as const }, { reviewId: r.id, reviewerId: r.managerId!, relation: "manager" as const }, ...peers.map((p) => ({ reviewId: r.id, reviewerId: p.id, relation: "peer" as const })), ...reports.map((p) => ({ reviewId: r.id, reviewerId: p.id, relation: "report" as const }))];
      });
      await tx.insert(reviewResponses).values(responses);
      return { ...made, reviewers: responses.map((r) => r.reviewerId) };
    });
    await notify(cycle.reviewers, { kind: "review", title: `Reviews are open: ${c.name}`, body: `Finish by ${fmtDay(c.dueOn)}`, href: "/reviews" });
    return { id: cycle.id, summary: `Started ${c.name} for ${who.length} people` };
  }),
  updateCycle: allow("performance.manage").input(z.object({ id: z.uuid(), dueOn: day, status: z.enum(["active", "closed"]) })).mutation(async ({ input }) => {
    const [c] = await db.update(reviewCycles).set({ dueOn: input.dueOn, status: input.status }).where(eq(reviewCycles.id, input.id)).returning();
    return { id: input.id, summary: `${c?.name}: due ${input.dueOn}, ${input.status}` };
  }),
  addReviewer: allow("performance.team", "performance.manage").input(z.object({ reviewId: z.uuid(), reviewerId: z.uuid() })).mutation(async ({ ctx, input }) => {
    const r = one(await db.select().from(reviews).where(eq(reviews.id, input.reviewId)), "Review");
    if (r.managerId !== ctx.viewer.id && !has(ctx.viewer, "performance.manage")) fail("Only the manager can add reviewers.", "FORBIDDEN");
    const all = await db.select().from(reviewResponses).where(eq(reviewResponses.reviewId, r.id));
    if (all.some((x) => x.reviewerId === input.reviewerId)) fail("This person is already a reviewer.");
    await db.insert(reviewResponses).values({ ...input, relation: "peer" });
    await notify(input.reviewerId, { kind: "review", title: "You were asked for feedback", href: "/reviews" });
    return { id: r.id, summary: "Added a reviewer" };
  }),
  remind: allow("performance.team", "performance.manage").input(z.object({ cycleId: z.uuid() })).mutation(async ({ ctx, input }) => {
    const c = one(await db.select().from(reviewCycles).where(eq(reviewCycles.id, input.cycleId)), "Cycle");
    const ids = await visibleIds(ctx.viewer);
    const rows = await db.select({ who: reviewResponses.reviewerId }).from(reviewResponses).innerJoin(reviews, eq(reviewResponses.reviewId, reviews.id)).where(and(eq(reviews.cycleId, c.id), eq(reviews.status, "open"))).then(async () => (await db.select({ who: reviewResponses.reviewerId, at: reviewResponses.submittedAt }).from(reviewResponses).innerJoin(reviews, eq(reviewResponses.reviewId, reviews.id)).where(eq(reviews.cycleId, c.id))).filter((x) => !x.at && (!ids || ids.includes(x.who))));
    const n = await notify(rows.map((r) => r.who), { kind: "review", title: `Reminder: ${c.name}`, body: `Reviews are due ${fmtDay(c.dueOn)}`, href: "/reviews" });
    return { id: c.id, summary: `Reminded ${n} people about ${c.name}` };
  }),
});

/* ---------- surveys ---------- */
const MIN_ANSWERS = 5;
const question = z.object({ id: z.string().max(40), type: z.enum(["rating", "choice", "text"]), text: text.min(3), options: z.array(text).max(12).optional() }).refine((q) => q.type !== "choice" || (q.options?.filter(Boolean).length ?? 0) >= 2, "A multiple-choice question needs two or more options");
const surveyInput = z.object({ id: z.uuid().optional(), title: text.min(3), description: text.default(""), kind: z.enum(["survey", "pulse"]), series: z.string().max(80).nullish(), questions: z.array(question).min(1).max(50), anonymous: z.boolean(), audience: z.object({ type: z.enum(["all", "departments", "team"]), ids: z.array(z.uuid()) }), dueOn: day.nullish(), template: z.boolean().default(false) });

export async function surveyResult(s: typeof surveys.$inferSelect, departmentId = "") {
  const [invites, all] = await Promise.all([db.select().from(surveyInvites).where(eq(surveyInvites.surveyId, s.id)), db.select().from(surveyResponses).where(eq(surveyResponses.surveyId, s.id))]);
  const rows = departmentId ? all.filter((r) => r.departmentId === departmentId) : all;
  const hidden = s.anonymous && rows.length < MIN_ANSWERS;
  return {
    invited: invites.length, answered: invites.filter((i) => i.completed).length, shown: rows.length, hidden, rate: pct(invites.filter((i) => i.completed).length, invites.length),
    questions: s.questions.map((q) => {
      const values = hidden ? [] : rows.map((r) => r.answers[q.id]).filter((x) => x !== undefined && x !== "");
      const options = q.type === "rating" ? ["1", "2", "3", "4", "5"] : (q.options ?? []);
      return { id: q.id, type: q.type, text: q.text, answers: values.length, average: q.type === "rating" && values.length ? avg(values.map(Number)) : null, spread: q.type === "text" ? [] : options.map((o) => ({ option: o, count: values.filter((x) => String(x) === o).length })), texts: q.type === "text" ? values.map(String) : [] };
    }),
  };
}

export const surveysRouter = router({
  list: authed.query(async ({ ctx }) => {
    const manage = has(ctx.viewer, "surveys.manage");
    const [rows, invites] = await Promise.all([db.select().from(surveys).orderBy(desc(surveys.createdAt)), db.select().from(surveyInvites)]);
    const card = (s: (typeof rows)[number]) => { const mine = invites.filter((i) => i.surveyId === s.id); return { ...s, invited: mine.length, answered: mine.filter((i) => i.completed).length }; };
    return { surveys: manage ? rows.map(card) : [], todo: rows.filter((s) => s.status === "live" && invites.some((i) => i.surveyId === s.id && i.employeeId === ctx.viewer.id && !i.completed)).map((s) => ({ id: s.id, title: s.title, description: s.description, questions: s.questions, anonymous: s.anonymous, dueOn: s.dueOn })) };
  }),
  save: allow("surveys.manage").input(surveyInput).mutation(async ({ ctx, input: { id: sid, template, ...s } }) => {
    const status = template ? ("template" as const) : ("draft" as const);
    if (sid) {
      const old = one(await db.select().from(surveys).where(eq(surveys.id, sid)), "Survey");
      if (old.status === "live" || old.status === "closed") fail("A survey can't change after it is sent. Copy it instead.");
      await db.update(surveys).set({ ...s, status }).where(eq(surveys.id, sid));
      return { id: sid, summary: `Saved ${s.title}` };
    }
    const [row] = await db.insert(surveys).values({ ...s, status, createdById: ctx.viewer.id }).returning();
    return { id: row.id, summary: `Created ${s.title}` };
  }),
  copy: allow("surveys.manage").input(id).mutation(async ({ ctx, input }) => {
    const s = one(await db.select().from(surveys).where(eq(surveys.id, input.id)), "Survey");
    // Keeping the series lets the results be compared across cycles.
    const series = s.status === "template" ? s.series : (s.series ?? s.title);
    if (!s.series && series) await db.update(surveys).set({ series }).where(eq(surveys.id, s.id));
    const [row] = await db.insert(surveys).values({ title: s.title, description: s.description, kind: s.kind, series, questions: s.questions, anonymous: s.anonymous, audience: s.audience, createdById: ctx.viewer.id }).returning();
    return { id: row.id, summary: `Copied ${s.title}` };
  }),
  launch: allow("surveys.manage").input(id).mutation(async ({ ctx, input }) => {
    const s = one(await db.select().from(surveys).where(eq(surveys.id, input.id)), "Survey");
    if (s.status !== "draft") fail("This survey was already sent.");
    const people = await db.select().from(employees).where(ne(employees.status, "exited"));
    const to = people.filter((p) => s.audience.type === "all" || (s.audience.type === "departments" ? s.audience.ids.includes(p.departmentId) : s.audience.ids.includes(p.managerId ?? "")));
    if (!to.length) fail("Nobody matches this audience.");
    if (s.anonymous && to.length < MIN_ANSWERS) fail(`An anonymous survey needs at least ${MIN_ANSWERS} people.`);
    await db.insert(surveyInvites).values(to.map((p) => ({ surveyId: s.id, employeeId: p.id })));
    await db.update(surveys).set({ status: "live", launchedAt: new Date(), dueOn: s.dueOn ?? addDays(today(), 14) }).where(eq(surveys.id, s.id));
    await notify(to.map((p) => p.id), { kind: "survey", title: s.title, body: s.anonymous ? "Your answers are anonymous." : "Please share your answers.", href: "/surveys" });
    return { id: s.id, summary: `Sent ${s.title} to ${to.length} people` };
  }),
  close: allow("surveys.manage").input(id).mutation(async ({ input }) => {
    const [s] = await db.update(surveys).set({ status: "closed" }).where(eq(surveys.id, input.id)).returning();
    return { id: input.id, summary: `Closed ${s?.title}` };
  }),
  remove: allow("surveys.manage").input(id).mutation(async ({ input }) => {
    const [s] = await db.delete(surveys).where(and(eq(surveys.id, input.id), or(eq(surveys.status, "draft"), eq(surveys.status, "template")))).returning();
    if (!s) fail("Only drafts and templates can be deleted.");
    return { summary: `Deleted ${s.title}` };
  }),
  // Not audited by name, because that would show who answered and when.
  answer: authed.meta({ audit: false }).input(z.object({ id: z.uuid(), answers: z.record(z.string(), z.union([z.string().max(4000), z.number()])) })).mutation(async ({ ctx, input }) => {
    const s = one(await db.select().from(surveys).where(and(eq(surveys.id, input.id), eq(surveys.status, "live"))), "Survey");
    const known = new Set(s.questions.map((q) => q.id));
    const answers = Object.fromEntries(Object.entries(input.answers).filter(([k]) => known.has(k)));
    if (s.questions.some((q) => q.type !== "text" && answers[q.id] === undefined)) fail("Please answer every rating and choice question.");
    await db.transaction(async (tx) => {
      const [mine] = await tx.update(surveyInvites).set({ completed: true }).where(and(eq(surveyInvites.surveyId, s.id), eq(surveyInvites.employeeId, ctx.viewer.id), eq(surveyInvites.completed, false))).returning();
      if (!mine) fail("You already answered this survey.");
      await tx.insert(surveyResponses).values({ surveyId: s.id, employeeId: s.anonymous ? null : ctx.viewer.id, departmentId: ctx.viewer.departmentId, answers });
    });
    return { ok: true };
  }),
  results: allow("surveys.manage").input(z.object({ id: z.uuid(), departmentId: z.string().default("") })).query(async ({ input }) => {
    const s = one(await db.select().from(surveys).where(eq(surveys.id, input.id)), "Survey");
    const result = await surveyResult(s, input.departmentId);
    const cycles = s.series ? await db.select().from(surveys).where(and(eq(surveys.series, s.series), inArray(surveys.status, ["live", "closed"]))).orderBy(asc(surveys.launchedAt)) : [];
    const invites = await db.select().from(surveyInvites).where(eq(surveyInvites.surveyId, s.id));
    return { survey: s, ...result, waiting: s.anonymous ? [] : invites.filter((i) => !i.completed).map((i) => i.employeeId), completed: s.anonymous ? [] : invites.filter((i) => i.completed).map((i) => i.employeeId), cycles: await Promise.all(cycles.map(async (c) => { const r = await surveyResult(c); const xs = r.questions.filter((q) => q.average !== null).map((q) => q.average!); return { id: c.id, title: c.title, on: c.launchedAt, rate: r.rate, average: xs.length ? avg(xs) : null, questions: r.questions.map((q) => ({ text: q.text, average: q.average })) }; })) };
  }),
  remind: allow("surveys.manage").input(id).mutation(async ({ input }) => {
    const s = one(await db.select().from(surveys).where(eq(surveys.id, input.id)), "Survey");
    const rows = await db.select().from(surveyInvites).where(and(eq(surveyInvites.surveyId, s.id), eq(surveyInvites.completed, false)));
    const n = await notify(rows.map((r) => r.employeeId), { kind: "survey", title: `Reminder: ${s.title}`, body: s.dueOn ? `Open until ${fmtDay(s.dueOn)}` : "", href: "/surveys" });
    return { id: s.id, summary: `Reminded ${n} people about ${s.title}` };
  }),
});

export const performanceRouter = router({
  dashboard: authed.query(async ({ ctx }) => {
    const ids = await visibleIds(ctx.viewer);
    const mine = (x: string | null) => !ids || (x !== null && ids.includes(x));
    const [g, r, cycles, inv, live] = await Promise.all([db.select().from(goals), db.select().from(reviews), db.select().from(reviewCycles).orderBy(desc(reviewCycles.startsOn)), db.select().from(surveyInvites), db.select().from(surveys).where(inArray(surveys.status, ["live", "closed"])).orderBy(asc(surveys.launchedAt))]);
    const seen = g.filter((x) => x.level !== "individual" || mine(x.ownerId));
    const cycle = cycles.find((c) => c.status === "active") ?? cycles[0];
    const inCycle = r.filter((x) => x.cycleId === cycle?.id && mine(x.employeeId));
    return {
      goals: { total: seen.length, achieved: seen.filter((x) => x.status === "achieved").length, atRisk: seen.filter((x) => x.status === "at_risk").length, onTrack: seen.filter((x) => x.status === "on_track").length, average: avg(seen.map(goalProgress)) },
      cycle: cycle ? { ...cycle, total: inCycle.length, completed: inCycle.filter((x) => x.status === "completed").length } : null,
      scores: inCycle.filter((x) => x.status === "completed" && x.score && (ctx.viewer.role.scope !== "self" || x.employeeId === ctx.viewer.id)).map((x) => ({ employeeId: x.employeeId, score: x.score! })),
      surveys: live.slice(-6).map((s) => { const i = inv.filter((x) => x.surveyId === s.id); return { id: s.id, title: s.title, rate: pct(i.filter((x) => x.completed).length, i.length) }; }),
    };
  }),
});
