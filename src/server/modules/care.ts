import { and, asc, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { companionMessages, courses, db, departments, disciplinaryCases, employees, enrolments, eventRsvps, learningPaths, lessons, moods, practitioners, resources, resourceUse, serviceItems, servicePartners, sessionBookings, sites, stressAssessments, trustCases, trustEvents, trustMessages } from "@/db";
import { addDays, addMonths, dayOf, fmtDateTime, instant, timeOf, today, weekday } from "@/lib/dates";
import { avg, pct } from "@/lib/format";
import { companionReply } from "../ai";
import { sha256 } from "../crypto";
import { notify, notifyHolders } from "../notify";
import { has, inScope, visibleIds } from "../scope";
import { enrolRequired } from "../services/people";
import { getSetting, saveSetting } from "../settings";
import { allow, authed, fail, one, publicProcedure, router } from "../trpc";

const id = z.object({ id: z.uuid() });
const text = z.string().trim().max(2000);
const day = z.iso.date();
/** Smallest group whose wellbeing figures are shown, so nobody can be picked out. */
const MIN_GROUP = 5;

export const wellbeingRouter = router({
  practitioners: authed.query(async ({ ctx }) => {
    const [people, booked, mine] = await Promise.all([
      db.select().from(practitioners).where(eq(practitioners.active, true)).orderBy(asc(practitioners.name)),
      db.select({ practitionerId: sessionBookings.practitionerId, startsAt: sessionBookings.startsAt }).from(sessionBookings).where(and(eq(sessionBookings.status, "booked"), gte(sessionBookings.startsAt, new Date()))),
      db.select().from(sessionBookings).where(eq(sessionBookings.employeeId, ctx.viewer.id)).orderBy(desc(sessionBookings.startsAt)),
    ]);
    return {
      people: people.map((p) => ({
        ...p,
        open: Array.from({ length: 14 }, (_, i) => addDays(today(), i + 1)).flatMap((d) => p.slots.filter((s) => Number(s.split("-")[0]) === weekday(d)).map((s) => instant(d, s.split("-")[1]))).filter((at) => !booked.some((b) => b.practitionerId === p.id && b.startsAt.getTime() === at.getTime())).sort((a, b) => a.getTime() - b.getTime()),
      })),
      bookings: mine,
    };
  }),
  // Bookings, moods and companion chats stay out of the audit trail to keep them private.
  book: authed.meta({ audit: false }).input(z.object({ practitionerId: z.uuid(), startsAt: z.date(), mode: z.enum(["video", "phone", "in_person"]) })).mutation(async ({ ctx, input }) => {
    const p = one(await db.select().from(practitioners).where(eq(practitioners.id, input.practitionerId)), "Practitioner");
    if (input.startsAt < new Date() || !p.slots.includes(`${weekday(dayOf(input.startsAt))}-${timeOf(input.startsAt)}`)) fail("This time is not open.");
    await db.transaction(async (tx) => {
      await tx.execute(sql`select id from practitioners where id = ${p.id} for update`);
      const taken = await tx.select().from(sessionBookings).where(and(eq(sessionBookings.practitionerId, p.id), eq(sessionBookings.startsAt, input.startsAt), eq(sessionBookings.status, "booked")));
      if (taken.length) fail("Someone just took this time. Choose another.", "CONFLICT");
      await tx.insert(sessionBookings).values({ ...input, employeeId: ctx.viewer.id });
    });
    await notify(ctx.viewer.id, { kind: "wellbeing", title: "Your private session is booked", body: fmtDateTime(input.startsAt), href: "/wellbeing" });
    return { ok: true };
  }),
  cancelBooking: authed.meta({ audit: false }).input(id).mutation(async ({ ctx, input }) => {
    await db.update(sessionBookings).set({ status: "cancelled" }).where(and(eq(sessionBookings.id, input.id), eq(sessionBookings.employeeId, ctx.viewer.id)));
    return { ok: true };
  }),
  myMoods: authed.query(({ ctx }) => db.select().from(moods).where(and(eq(moods.employeeId, ctx.viewer.id), gte(moods.date, addDays(today(), -60)))).orderBy(asc(moods.date))),
  checkIn: authed.meta({ audit: false }).input(z.object({ mood: z.number().int().min(1).max(5), productivity: z.number().int().min(1).max(5), note: text.default("") })).mutation(async ({ ctx, input }) => {
    await db.insert(moods).values({ ...input, employeeId: ctx.viewer.id, date: today() }).onConflictDoUpdate({ target: [moods.employeeId, moods.date], set: input });
    return { ok: true };
  }),
  resources: authed.query(async ({ ctx }) => {
    const [rows, rsvps] = await Promise.all([db.select().from(resources).orderBy(asc(resources.kind), asc(resources.startsAt), asc(resources.title)), db.select().from(eventRsvps)]);
    return rows.map((r) => ({ ...r, going: rsvps.filter((x) => x.resourceId === r.id).length, mine: rsvps.some((x) => x.resourceId === r.id && x.employeeId === ctx.viewer.id) }));
  }),
  open: authed.meta({ audit: false }).input(id).mutation(async ({ ctx, input }) => {
    await db.insert(resourceUse).values({ resourceId: input.id, employeeId: ctx.viewer.id });
    return { ok: true };
  }),
  rsvp: authed.meta({ audit: false }).input(z.object({ id: z.uuid(), going: z.boolean() })).mutation(async ({ ctx, input }) => {
    if (input.going) await db.insert(eventRsvps).values({ resourceId: input.id, employeeId: ctx.viewer.id }).onConflictDoNothing();
    else await db.delete(eventRsvps).where(and(eq(eventRsvps.resourceId, input.id), eq(eventRsvps.employeeId, ctx.viewer.id)));
    return { ok: true };
  }),
  saveResource: allow("wellbeing.insights").input(z.object({ id: z.uuid().optional(), title: text.min(2), kind: z.enum(["meditation", "soundscape", "article", "event"]), minutes: z.number().int().min(1).max(600), body: z.string().max(20_000).default(""), sound: z.string().nullish(), date: day.nullish(), time: z.string().default("16:00"), joinUrl: z.string().max(400).default("") })).mutation(async ({ input: { id: rid, date, time, ...r } }) => {
    if (r.kind === "event" && !date) fail("An event needs a date.");
    const values = { ...r, startsAt: date ? instant(date, time) : null };
    if (rid) await db.update(resources).set(values).where(eq(resources.id, rid));
    else await db.insert(resources).values(values);
    return { id: rid, summary: `Wellbeing ${r.kind}: ${r.title}` };
  }),
  savePractitioner: allow("wellbeing.insights").input(z.object({ id: z.uuid().optional(), name: text.min(2), kind: z.enum(["therapist", "coach"]), field: text.min(2), bio: text.default(""), languages: z.array(z.string()), slots: z.array(z.string().regex(/^[0-6]-([01]\d|2[0-3]):[0-5]\d$/)), active: z.boolean().default(true) })).mutation(async ({ input: { id: pid, ...p } }) => {
    if (pid) await db.update(practitioners).set(p).where(eq(practitioners.id, pid));
    else await db.insert(practitioners).values(p);
    return { id: pid, summary: `${p.kind}: ${p.name}` };
  }),
  /** Group figures only. Groups under five people are hidden and no names are ever returned. */
  insights: allow("wellbeing.insights").query(async () => {
    const since = addDays(today(), -84);
    const [rows, use, sessions, res, deps, heads] = await Promise.all([
      db.select({ date: moods.date, mood: moods.mood, productivity: moods.productivity, employeeId: moods.employeeId, departmentId: employees.departmentId }).from(moods).innerJoin(employees, eq(moods.employeeId, employees.id)).where(gte(moods.date, since)),
      db.select().from(resourceUse).where(gte(resourceUse.at, instant(since, "00:00"))),
      db.select().from(sessionBookings).where(gte(sessionBookings.createdAt, instant(since, "00:00"))),
      db.select().from(resources),
      db.select().from(departments),
      db.select({ id: employees.id }).from(employees).where(ne(employees.status, "exited")),
    ]);
    const people = (xs: typeof rows) => new Set(xs.map((x) => x.employeeId)).size;
    const weeks = Array.from({ length: 12 }, (_, i) => addDays(since, i * 7)).map((w) => {
      const r = rows.filter((x) => x.date >= w && x.date < addDays(w, 7));
      return { week: w, ok: people(r) >= MIN_GROUP, mood: avg(r.map((x) => x.mood)), productivity: avg(r.map((x) => x.productivity)) };
    }).filter((w) => w.ok);
    const recent = rows.filter((x) => x.date >= addDays(today(), -30));
    return {
      weeks,
      departments: deps.map((d) => { const r = recent.filter((x) => x.departmentId === d.id); return { id: d.id, name: d.name, hidden: people(r) < MIN_GROUP, mood: people(r) < MIN_GROUP ? null : avg(r.map((x) => x.mood)), productivity: people(r) < MIN_GROUP ? null : avg(r.map((x) => x.productivity)) }; }).filter((d) => recent.some((x) => x.departmentId === d.id)),
      participation: pct(people(recent), heads.length),
      sessions: sessions.length >= MIN_GROUP ? sessions.length : null,
      kinds: ["meditation", "soundscape", "article", "event"].map((k) => ({ kind: k, opened: use.filter((u) => res.find((r) => r.id === u.resourceId)?.kind === k).length })),
      mood: people(recent) >= MIN_GROUP ? avg(recent.map((r) => r.mood)) : null,
      low: people(recent) >= MIN_GROUP ? pct(recent.filter((r) => r.mood <= 2).length, recent.length) : null,
    };
  }),
  chat: authed.query(({ ctx }) => db.select().from(companionMessages).where(eq(companionMessages.employeeId, ctx.viewer.id)).orderBy(asc(companionMessages.at))),
  say: authed.meta({ audit: false }).input(z.object({ body: text.min(1) })).mutation(async ({ ctx, input }) => {
    await db.insert(companionMessages).values({ employeeId: ctx.viewer.id, role: "user", body: input.body });
    const past = (await db.select().from(companionMessages).where(eq(companionMessages.employeeId, ctx.viewer.id)).orderBy(desc(companionMessages.at)).limit(20)).reverse();
    const reply = await companionReply(ctx.viewer.name.split(" ")[0], past.map((m) => ({ role: m.role, content: m.body })));
    await db.insert(companionMessages).values({ employeeId: ctx.viewer.id, role: "assistant", body: reply });
    return { reply };
  }),
  clearChat: authed.meta({ audit: false }).mutation(async ({ ctx }) => {
    await db.delete(companionMessages).where(eq(companionMessages.employeeId, ctx.viewer.id));
    return { ok: true };
  }),
});

/* ---------- learning ---------- */
const quiz = z.array(z.object({ q: text.min(3), options: z.array(text.min(1)).min(2).max(6), answer: z.number().int().min(0) }).refine((q) => q.answer < q.options.length, "Mark the right answer")).max(30);
const courseInput = z.object({
  id: z.uuid().optional(), title: text.min(3), description: text.default(""), category: text.min(2), minutes: z.number().int().min(1).max(2000), language: z.string().default("English"), required: z.boolean(), renewMonths: z.number().int().min(1).max(60).nullish(), color: z.string().default("violet"), published: z.boolean(),
  lessons: z.array(z.object({ id: z.uuid().optional(), title: text.min(2), kind: z.enum(["text", "video", "quiz"]), body: z.string().max(50_000).default(""), videoUrl: z.union([z.url({ protocol: /^https$/ }), z.literal("")]).default(""), quiz: quiz.default([]) })).min(1, "Add at least one lesson"),
});
const PASS = 70;

export const learningRouter = router({
  list: authed.query(async ({ ctx }) => {
    const manage = has(ctx.viewer, "learning.manage");
    const ids = await visibleIds(ctx.viewer);
    const [c, l, e, paths] = await Promise.all([db.select().from(courses).orderBy(desc(courses.required), asc(courses.title)), db.select({ courseId: lessons.courseId, kind: lessons.kind }).from(lessons), db.select().from(enrolments).where(await inScope(ctx.viewer, enrolments.employeeId)), db.select().from(learningPaths).orderBy(asc(learningPaths.name))]);
    return {
      courses: c.filter((x) => manage || x.published).map((x) => { const mine = e.filter((y) => y.courseId === x.id); return { ...x, lessons: l.filter((y) => y.courseId === x.id).length, quizzes: l.filter((y) => y.courseId === x.id && y.kind === "quiz").length, enrolled: mine.length, completed: mine.filter((y) => y.completedAt).length, mine: mine.find((y) => y.employeeId === ctx.viewer.id) ?? null }; }),
      enrolments: ids && ids.length === 1 ? [] : e.map((x) => ({ id: x.id, courseId: x.courseId, employeeId: x.employeeId, progress: x.progress, score: x.score, dueOn: x.dueOn, completedAt: x.completedAt, late: !x.completedAt && Boolean(x.dueOn && x.dueOn < today()) })),
      paths,
    };
  }),
  course: authed.input(id).query(async ({ ctx, input }) => {
    const manage = has(ctx.viewer, "learning.manage");
    const c = one(await db.select().from(courses).where(eq(courses.id, input.id)), "Course");
    if (!c.published && !manage) fail("This course is not published yet.", "FORBIDDEN");
    const [ls, mine] = await Promise.all([db.select().from(lessons).where(eq(lessons.courseId, c.id)).orderBy(asc(lessons.sort)), db.select().from(enrolments).where(and(eq(enrolments.courseId, c.id), eq(enrolments.employeeId, ctx.viewer.id)))]);
    // Learners never receive the right answers.
    return { ...c, lessons: ls.map((l) => (manage ? l : { ...l, quiz: l.quiz.map((q) => ({ ...q, answer: -1 })) })), mine: mine[0] ?? null };
  }),
  save: allow("learning.manage").input(courseInput).mutation(async ({ ctx, input: { id: cid, lessons: ls, ...c } }) => {
    for (const l of ls) {
      if (l.kind === "quiz" && !l.quiz.length) fail(`"${l.title}" has no questions.`);
      if (l.kind === "video" && !l.videoUrl) fail(`"${l.title}" needs a video link.`);
    }
    const saved = await db.transaction(async (tx) => {
      const [row] = cid ? await tx.update(courses).set({ ...c, updatedAt: new Date() }).where(eq(courses.id, cid)).returning() : await tx.insert(courses).values({ ...c, createdById: ctx.viewer.id }).returning();
      const keep = ls.flatMap((l) => l.id ?? []);
      const old = await tx.select({ id: lessons.id }).from(lessons).where(eq(lessons.courseId, row.id));
      const gone = old.filter((o) => !keep.includes(o.id)).map((o) => o.id);
      if (gone.length) await tx.delete(lessons).where(inArray(lessons.id, gone));
      for (const [sort, { id: lid, ...l }] of ls.entries()) {
        if (lid && old.some((o) => o.id === lid)) await tx.update(lessons).set({ ...l, sort }).where(eq(lessons.id, lid));
        else await tx.insert(lessons).values({ ...l, sort, courseId: row.id });
      }
      return row;
    });
    return { id: saved.id, summary: `Saved the course ${c.title}` };
  }),
  assign: allow("learning.manage").input(z.object({ courseIds: z.array(z.uuid()).min(1), employeeIds: z.array(z.uuid()).default([]), departmentIds: z.array(z.uuid()).default([]), dueOn: day.nullish() })).mutation(async ({ ctx, input }) => {
    const people = await db.select().from(employees).where(ne(employees.status, "exited"));
    const to = people.filter((p) => input.employeeIds.includes(p.id) || input.departmentIds.includes(p.departmentId));
    if (!to.length) fail("Choose people or departments.");
    const rows = await db.insert(enrolments).values(to.flatMap((p) => input.courseIds.map((courseId) => ({ courseId, employeeId: p.id, assignedById: ctx.viewer.id, dueOn: input.dueOn ?? addDays(today(), 30) })))).onConflictDoNothing().returning();
    await notify(rows.map((r) => r.employeeId), { kind: "learning", title: "New training for you", body: input.dueOn ? `Finish by ${input.dueOn}` : "", href: "/learning" });
    return { summary: `Assigned ${input.courseIds.length} courses, ${rows.length} new enrolments` };
  }),
  start: authed.input(id).mutation(async ({ ctx, input }) => {
    const c = one(await db.select().from(courses).where(and(eq(courses.id, input.id), eq(courses.published, true))), "Course");
    await db.insert(enrolments).values({ courseId: c.id, employeeId: ctx.viewer.id, lastActiveAt: new Date() }).onConflictDoNothing();
    return { id: c.id, summary: `Started ${c.title}` };
  }),
  completeLesson: authed.input(z.object({ lessonId: z.uuid(), answers: z.array(z.number().int()).default([]) })).mutation(async ({ ctx, input }) => {
    const l = one(await db.select().from(lessons).where(eq(lessons.id, input.lessonId)), "Lesson");
    const e = one(await db.select().from(enrolments).where(and(eq(enrolments.courseId, l.courseId), eq(enrolments.employeeId, ctx.viewer.id))), "Enrolment");
    const wrong = l.quiz.map((q, i) => (input.answers[i] === q.answer ? -1 : i)).filter((i) => i >= 0);
    const score = l.kind === "quiz" ? pct(l.quiz.length - wrong.length, l.quiz.length) : null;
    if (score !== null && score < PASS) return { id: l.courseId, passed: false, score, wrong, finished: false, summary: `Scored ${score}% on ${l.title}` };
    const all = await db.select({ id: lessons.id }).from(lessons).where(eq(lessons.courseId, l.courseId));
    const done = [...new Set([...e.doneLessonIds, l.id])].filter((x) => all.some((a) => a.id === x));
    const progress = pct(done.length, all.length);
    const finished = progress === 100;
    await db.update(enrolments).set({ doneLessonIds: done, progress, lastActiveAt: new Date(), ...(score !== null ? { score } : {}), ...(finished && !e.completedAt ? { completedAt: new Date() } : {}) }).where(eq(enrolments.id, e.id));
    return { id: l.courseId, passed: true, score, wrong, finished: finished && !e.completedAt, summary: `Finished the lesson ${l.title}` };
  }),
  savePath: allow("learning.manage").input(z.object({ id: z.uuid().optional(), name: text.min(2), description: text.default(""), departmentIds: z.array(z.uuid()), courseIds: z.array(z.uuid()).min(1, "Add at least one course") })).mutation(async ({ ctx, input: { id: pid, ...p } }) => {
    if (pid) await db.update(learningPaths).set(p).where(eq(learningPaths.id, pid));
    else await db.insert(learningPaths).values(p);
    const people = p.departmentIds.length ? await db.select({ id: employees.id }).from(employees).where(and(inArray(employees.departmentId, p.departmentIds), ne(employees.status, "exited"))) : [];
    let n = 0;
    for (const x of people) n += await enrolRequired(x.id, ctx.viewer.id);
    return { id: pid, summary: `Learning path ${p.name}, ${n} new enrolments` };
  }),
  deletePath: allow("learning.manage").input(id).mutation(async ({ input }) => {
    const [p] = await db.delete(learningPaths).where(eq(learningPaths.id, input.id)).returning();
    return { summary: `Deleted the path ${p?.name ?? ""}` };
  }),
  /** Suggested order for one person: overdue and required first, then courses that teach a missing skill for their team. */
  suggest: authed.query(async ({ ctx }) => {
    const me = one(await db.select().from(employees).where(eq(employees.id, ctx.viewer.id)), "Employee");
    const [cs, mine, team] = await Promise.all([db.select().from(courses).where(eq(courses.published, true)), db.select().from(enrolments).where(eq(enrolments.employeeId, me.id)), db.select({ skills: employees.skills }).from(employees).where(and(eq(employees.departmentId, me.departmentId), ne(employees.id, me.id)))]);
    const missing = [...new Set(team.flatMap((t) => t.skills))].filter((s) => !me.skills.includes(s));
    const words = (s: string) => s.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
    return cs.filter((c) => !mine.find((m) => m.courseId === c.id)?.completedAt).map((c) => {
      const e = mine.find((m) => m.courseId === c.id);
      const text = words(`${c.title} ${c.description} ${c.category}`);
      const skill = missing.find((s) => words(s).some((w) => text.includes(w)));
      const interest = me.interests.find((s) => words(s).some((w) => text.includes(w)));
      const reasons = [e?.dueOn && e.dueOn < today() ? "Overdue" : "", c.required ? "Required for your job" : "", skill ? `Builds ${skill}, which your team uses` : "", interest ? `Matches your interest in ${interest}` : "", e && !c.required ? "You already started it" : ""].filter(Boolean);
      return { courseId: c.id, reasons, rank: (reasons.includes("Overdue") ? 8 : 0) + (c.required ? 4 : 0) + (skill ? 3 : 0) + (e ? 2 : 0) + (interest ? 1 : 0) };
    }).filter((x) => x.rank > 0).sort((a, b) => b.rank - a.rank).slice(0, 6);
  }),
  remind: allow("learning.manage").input(id).mutation(async ({ input }) => {
    const c = one(await db.select().from(courses).where(eq(courses.id, input.id)), "Course");
    const rows = (await db.select().from(enrolments).where(eq(enrolments.courseId, c.id))).filter((e) => !e.completedAt);
    const n = await notify(rows.map((r) => r.employeeId), { kind: "learning", title: `Reminder: finish ${c.title}`, href: "/learning" });
    return { id: c.id, summary: `Reminded ${n} people about ${c.title}` };
  }),
});
/** Courses that expire open again so people take them once more. */
export async function renewCourses() {
  const rows = await db.select({ e: enrolments, c: courses }).from(enrolments).innerJoin(courses, eq(enrolments.courseId, courses.id));
  for (const { e, c } of rows) {
    if (!c.renewMonths || !e.completedAt || addMonths(dayOf(e.completedAt), c.renewMonths) > addDays(today(), 30)) continue;
    await db.update(enrolments).set({ completedAt: null, progress: 0, doneLessonIds: [], score: null, dueOn: addMonths(dayOf(e.completedAt), c.renewMonths) }).where(eq(enrolments.id, e.id));
    await notify(e.employeeId, { kind: "learning", title: `Time to renew: ${c.title}`, href: "/learning" });
  }
}

/* ---------- Trustline ---------- */
const cipher = z.string().min(8).max(4_000_000);
/** Adds one link to the case history. Each entry carries the hash of the one before it. */
/** Only the day of a reporter's visit is kept, moved just after the last entry so the order stays right. */
const roughTime = (last?: Date) => new Date(Math.max(instant(today(), "00:00").getTime(), last ? last.getTime() + 1 : 0));
async function record(caseId: string, actor: string, action: string, detail = "") {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select id from trust_cases where id = ${caseId} for update`);
    const [last] = await tx.select().from(trustEvents).where(eq(trustEvents.caseId, caseId)).orderBy(desc(trustEvents.seq)).limit(1);
    const e = { caseId, seq: (last?.seq ?? 0) + 1, at: actor === "Reporter" ? roughTime(last?.at) : new Date(), actor, action, detail, prevHash: last?.hash ?? "start" };
    await tx.insert(trustEvents).values({ ...e, hash: chainHash(e) });
  });
}
export const chainHash = (e: { caseId: string; seq: number; at: Date; actor: string; action: string; detail: string; prevHash: string }) => sha256([e.caseId, e.seq, e.at.toISOString(), e.actor, e.action, e.detail, e.prevHash].join("\n"));
export const chainOk = (events: (typeof trustEvents.$inferSelect)[]) => events.every((e, i) => e.prevHash === (i ? events[i - 1].hash : "start") && e.hash === chainHash(e));

const caseFor = async (viewerId: string, caseId: string) => {
  const { committee } = await getSetting("trustline");
  if (!committee.includes(viewerId)) fail("Only the Trustline committee can open cases.", "FORBIDDEN");
  return one(await db.select().from(trustCases).where(eq(trustCases.id, caseId)), "Case");
};

export const trustlineRouter = router({
  /** What the report form needs. No sign-in, so a report can be sent from any phone. */
  setup: publicProcedure.query(async () => {
    const s = await getSetting("trustline");
    return { publicKey: s.publicKey, ready: Boolean(s.publicKey), sites: await db.select({ id: sites.id, name: sites.name }).from(sites).orderBy(asc(sites.name)) };
  }),
  report: publicProcedure.input(z.object({ category: text.min(2).max(80), siteId: z.uuid().nullish(), anonymous: z.boolean(), severity: z.enum(["low", "medium", "high"]), codeHash: z.string().regex(/^[0-9a-f]{64}$/), committeeKey: cipher, reporterKey: cipher, cipher, fileCipher: cipher.nullish() })).mutation(async ({ input: { cipher: body, fileCipher, codeHash, ...c } }) => {
    if (!(await getSetting("trustline")).publicKey) fail("Reporting is not set up yet.");
    // Hashed again so that a database leak does not give working codes. The case keeps no sender, IP address or exact time.
    const ref = `TL-${today().slice(2, 4)}${today().slice(5, 7)}-${Math.floor(1000 + Math.random() * 9000)}`;
    const [row] = await db.insert(trustCases).values({ ...c, ref, codeHash: sha256(codeHash), createdOn: today() }).returning();
    await db.insert(trustMessages).values({ caseId: row.id, sender: "reporter", cipher: body, fileCipher, at: roughTime() });
    await record(row.id, "Reporter", "Report received", c.anonymous ? "Anonymous" : "With a name");
    const { committee } = await getSetting("trustline");
    await notify(committee, { kind: "trustline", title: `New Trustline case ${ref}`, body: "Open the case room to read it.", href: "/trustline" });
    return { ref };
  }),
  /** The reporter returns with their code. The code itself never leaves their browser. */
  follow: publicProcedure.input(z.object({ codeHash: z.string().regex(/^[0-9a-f]{64}$/) })).query(async ({ input }) => {
    const c = one(await db.select().from(trustCases).where(eq(trustCases.codeHash, sha256(input.codeHash))), "Case");
    const msgs = await db.select({ id: trustMessages.id, sender: trustMessages.sender, cipher: trustMessages.cipher, fileCipher: trustMessages.fileCipher, at: trustMessages.at }).from(trustMessages).where(and(eq(trustMessages.caseId, c.id), eq(trustMessages.internal, false))).orderBy(asc(trustMessages.at));
    return { ref: c.ref, stage: c.stage, outcome: c.stage === "closed" ? c.outcome : "", reporterKey: c.reporterKey, messages: msgs };
  }),
  followReply: publicProcedure.input(z.object({ codeHash: z.string().regex(/^[0-9a-f]{64}$/), cipher, fileCipher: cipher.nullish() })).mutation(async ({ input }) => {
    const c = one(await db.select().from(trustCases).where(eq(trustCases.codeHash, sha256(input.codeHash))), "Case");
    if (c.stage === "closed") fail("This case is closed.");
    const [last] = await db.select({ at: trustMessages.at }).from(trustMessages).where(eq(trustMessages.caseId, c.id)).orderBy(desc(trustMessages.at)).limit(1);
    await db.insert(trustMessages).values({ caseId: c.id, sender: "reporter", cipher: input.cipher, fileCipher: input.fileCipher, at: roughTime(last?.at) });
    await record(c.id, "Reporter", "Sent a message");
    await notify(c.ownerId ? [c.ownerId] : (await getSetting("trustline")).committee, { kind: "trustline", title: `New message on ${c.ref}`, href: "/trustline" });
    return { ok: true };
  }),
  keys: allow("trustline.cases").query(async ({ ctx }) => {
    const s = await getSetting("trustline");
    return { lockedPrivateKey: s.committee.includes(ctx.viewer.id) ? s.lockedPrivateKey : "", publicKey: s.publicKey, committee: s.committee, member: s.committee.includes(ctx.viewer.id) };
  }),
  saveKeys: allow("trustline.cases").input(z.object({ publicKey: cipher, lockedPrivateKey: cipher, committee: z.array(z.uuid()).min(1) })).mutation(async ({ input }) => {
    if ((await getSetting("trustline")).publicKey && (await db.select({ id: trustCases.id }).from(trustCases).limit(1)).length) fail("Existing cases need the current key, so it can't be replaced.");
    await saveSetting("trustline", input);
    return { summary: "Set the Trustline committee key" };
  }),
  saveCommittee: allow("trustline.cases").input(z.object({ committee: z.array(z.uuid()).min(1, "The committee needs at least one person") })).mutation(async ({ ctx, input }) => {
    const s = await getSetting("trustline");
    if (s.committee.length && !s.committee.includes(ctx.viewer.id)) fail("Only a committee member can change the committee.", "FORBIDDEN");
    await saveSetting("trustline", { committee: input.committee });
    return { summary: `Trustline committee has ${input.committee.length} members` };
  }),
  cases: allow("trustline.cases").query(async ({ ctx }) => {
    if (!(await getSetting("trustline")).committee.includes(ctx.viewer.id)) return [];
    return db.select({ id: trustCases.id, ref: trustCases.ref, category: trustCases.category, siteId: trustCases.siteId, anonymous: trustCases.anonymous, stage: trustCases.stage, severity: trustCases.severity, escalated: trustCases.escalated, ownerId: trustCases.ownerId, createdOn: trustCases.createdOn }).from(trustCases).orderBy(desc(trustCases.createdOn));
  }),
  case: allow("trustline.cases").input(id).query(async ({ ctx, input }) => {
    const { codeHash: _code, reporterKey: _key, ...c } = await caseFor(ctx.viewer.id, input.id);
    const [messages, events] = await Promise.all([db.select().from(trustMessages).where(eq(trustMessages.caseId, c.id)).orderBy(asc(trustMessages.at)), db.select().from(trustEvents).where(eq(trustEvents.caseId, c.id)).orderBy(asc(trustEvents.seq))]);
    return { ...c, messages, events, intact: chainOk(events) };
  }),
  reply: allow("trustline.cases").input(z.object({ id: z.uuid(), cipher, fileCipher: cipher.nullish(), internal: z.boolean() })).meta({ audit: false }).mutation(async ({ ctx, input }) => {
    const c = await caseFor(ctx.viewer.id, input.id);
    await db.insert(trustMessages).values({ caseId: c.id, sender: "committee", byId: ctx.viewer.id, internal: input.internal, cipher: input.cipher, fileCipher: input.fileCipher });
    await record(c.id, ctx.viewer.name, input.internal ? "Added an internal note" : "Replied to the reporter");
    return { ok: true };
  }),
  updateCase: allow("trustline.cases").input(z.object({ id: z.uuid(), stage: z.enum(["new", "review", "investigation", "closed"]).optional(), severity: z.enum(["low", "medium", "high"]).optional(), ownerId: z.uuid().nullish(), escalated: z.boolean().optional(), outcome: text.optional() })).meta({ audit: false }).mutation(async ({ ctx, input: { id: cid, ...patch } }) => {
    const c = await caseFor(ctx.viewer.id, cid);
    if (patch.stage === "closed" && !(patch.outcome ?? c.outcome)) fail("Write the outcome before you close the case.");
    if (patch.ownerId && !(await getSetting("trustline")).committee.includes(patch.ownerId)) fail("The case owner has to be on the committee.");
    await db.update(trustCases).set(patch).where(eq(trustCases.id, c.id));
    const names = patch.ownerId ? await db.select({ name: employees.name }).from(employees).where(eq(employees.id, patch.ownerId)) : [];
    const detail = [patch.stage && `Stage: ${patch.stage}`, patch.severity && `Severity: ${patch.severity}`, patch.ownerId !== undefined && `Owner: ${names[0]?.name ?? "none"}`, patch.escalated !== undefined && (patch.escalated ? "Escalated" : "Escalation removed"), patch.outcome && "Outcome written"].filter(Boolean).join(", ");
    await record(c.id, ctx.viewer.name, "Updated the case", detail);
    if (patch.ownerId && patch.ownerId !== ctx.viewer.id) await notify(patch.ownerId, { kind: "trustline", title: `You own case ${c.ref}`, href: "/trustline" });
    if (patch.escalated) await notify((await getSetting("trustline")).committee, { kind: "trustline", title: `${c.ref} was escalated`, href: "/trustline" });
    return { ok: true };
  }),
  logExport: allow("trustline.cases").input(id).meta({ audit: false }).mutation(async ({ ctx, input }) => {
    const c = await caseFor(ctx.viewer.id, input.id);
    await record(c.id, ctx.viewer.name, "Exported the case file");
    return { ok: true };
  }),
});

/* ---------- managed services ---------- */
const service = z.enum(["wellbeing", "payroll", "hr"]);
export const servicesRouter = router({
  overview: authed.query(async ({ ctx }) => {
    const manage = has(ctx.viewer, "services.manage");
    const [partners, items, stress, cases] = await Promise.all([db.select().from(servicePartners), db.select().from(serviceItems).orderBy(desc(serviceItems.createdAt)), manage ? db.select().from(stressAssessments).orderBy(desc(stressAssessments.date)) : [], db.select().from(disciplinaryCases).where(manage ? undefined : eq(disciplinaryCases.employeeId, ctx.viewer.id)).orderBy(desc(disciplinaryCases.createdAt))]);
    return { partners, items: items.filter((i) => manage || i.requestedById === ctx.viewer.id || i.kind === "Workshop"), stress, cases };
  }),
  request: authed.input(z.object({ service, kind: text.min(2), title: text.min(3), detail: text.default(""), dueOn: day.nullish() })).mutation(async ({ ctx, input }) => {
    const [r] = await db.insert(serviceItems).values({ ...input, requestedById: ctx.viewer.id }).returning();
    await notifyHolders("services.manage", { kind: "service", title: `New ${input.kind.toLowerCase()} request`, body: input.title, href: "/services" });
    return { id: r.id, summary: `${input.kind}: ${input.title}` };
  }),
  updateItem: allow("services.manage").input(z.object({ id: z.uuid(), status: z.enum(["planned", "in_progress", "done"]), reply: text.default(""), dueOn: day.nullish() })).mutation(async ({ input: { id: iid, ...p } }) => {
    const [i] = await db.update(serviceItems).set(p).where(eq(serviceItems.id, iid)).returning();
    await notify(i?.requestedById, { kind: "service", title: `Update on "${i?.title}"`, body: p.reply || p.status, href: "/services" });
    return { id: iid, summary: `${i?.title}: ${p.status}` };
  }),
  savePartner: allow("services.manage").input(z.object({ id: z.uuid().optional(), service, name: text.min(2), title: text.min(2), email: z.string().max(200).default(""), phone: z.string().max(40).default(""), bio: text.default("") })).mutation(async ({ input: { id: pid, ...p } }) => {
    if (pid) await db.update(servicePartners).set(p).where(eq(servicePartners.id, pid));
    else await db.insert(servicePartners).values(p);
    return { id: pid, summary: `Service partner ${p.name}` };
  }),
  saveStress: allow("services.manage").input(z.object({ departmentId: z.uuid(), scores: z.record(z.string(), z.number().int().min(1).max(5)), actions: text.default("") })).mutation(async ({ ctx, input }) => {
    await db.insert(stressAssessments).values({ ...input, byId: ctx.viewer.id, date: today() });
    return { id: input.departmentId, summary: "Saved a stress risk assessment" };
  }),
  openCase: allow("services.manage").input(z.object({ employeeId: z.uuid(), subject: text.min(3), detail: text.min(5) })).mutation(async ({ ctx, input }) => {
    const [c] = await db.insert(disciplinaryCases).values({ ...input, replyDueOn: addDays(today(), 7), history: [{ at: new Date().toISOString(), by: ctx.viewer.name, text: "Show-cause notice issued. The employee has seven days to reply." }] }).returning();
    await notify(input.employeeId, { kind: "service", title: "You received a show-cause notice", body: input.subject, href: "/services" });
    return { id: c.id, summary: `Opened a disciplinary case: ${input.subject}` };
  }),
  /** The employee's written answer to a show-cause notice. */
  replyCase: authed.input(z.object({ id: z.uuid(), body: text.min(5) })).mutation(async ({ ctx, input }) => {
    const c = one(await db.select().from(disciplinaryCases).where(eq(disciplinaryCases.id, input.id)), "Case");
    if (c.employeeId !== ctx.viewer.id) fail("Only the person this notice is about can reply.", "FORBIDDEN");
    if (c.stage !== "show_cause") fail("This case is past the reply step.");
    await db.update(disciplinaryCases).set({ stage: "reply", history: [...c.history, { at: new Date().toISOString(), by: ctx.viewer.name, text: input.body }] }).where(eq(disciplinaryCases.id, c.id));
    await notifyHolders("services.manage", { kind: "service", title: "Reply to a show-cause notice", body: `${ctx.viewer.name}: ${c.subject}`, href: "/services?tab=hr" });
    return { id: c.id, summary: `Replied to: ${c.subject}` };
  }),
  moveCase: allow("services.manage").input(z.object({ id: z.uuid(), stage: z.enum(["show_cause", "reply", "hearing", "decision", "closed"]), note: text.min(3, "Write what happened"), outcome: text.default("") })).mutation(async ({ ctx, input }) => {
    const c = one(await db.select().from(disciplinaryCases).where(eq(disciplinaryCases.id, input.id)), "Case");
    if (input.stage === "closed" && !(input.outcome || c.outcome)) fail("Write the outcome before you close the case.");
    await db.update(disciplinaryCases).set({ stage: input.stage, outcome: input.outcome || c.outcome, history: [...c.history, { at: new Date().toISOString(), by: ctx.viewer.name, text: input.note }] }).where(eq(disciplinaryCases.id, c.id));
    return { id: c.id, summary: `Disciplinary case: ${input.stage}` };
  }),
});
