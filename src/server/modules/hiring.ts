import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { candidateEvents, candidates, companies, db, departments, files, hiringStages, interviews, jobs, offers, sites } from "@/db";
import { addDays, dayOf, daysBetween, fmtDateTime, instant, today } from "@/lib/dates";
import { avg, pct, taka } from "@/lib/format";
import { draftJob, screenCandidate } from "../ai";
import { emit } from "../automations";
import { notify, notifyHolders, queueEmail } from "../notify";
import { has } from "../scope";
import type { Viewer } from "../session";
import { joinLink } from "../services/calls";
import { probationEnd } from "../services/leave";
import { addEmployee, assertOpen, assertPlace, nextCode } from "../services/people";
import { getSetting, saveSetting } from "../settings";
import { allow, fail, one, publicProcedure, router } from "../trpc";

const id = z.object({ id: z.uuid() });
const text = z.string().trim().max(4000);
const day = z.iso.date();
export const CHANNELS = ["Careers page", "Bdjobs", "LinkedIn", "Facebook", "Internal"] as const;

const see = allow("hiring.manage", "hiring.interview");
/** Hiring managers and interviewers only open candidates for their own jobs or interviews. */
async function seenBy(v: Viewer) {
  if (has(v, "hiring.manage")) return null;
  const [own, booked] = await Promise.all([db.select({ id: candidates.id }).from(candidates).innerJoin(jobs, eq(candidates.jobId, jobs.id)).where(eq(jobs.managerId, v.id)), db.select({ id: interviews.candidateId, who: interviews.interviewerIds }).from(interviews)]);
  return new Set([...own.map((x) => x.id), ...booked.filter((b) => b.who.includes(v.id)).map((b) => b.id)]);
}
async function openCandidate(v: Viewer, cid: string) {
  const c = one(await db.select().from(candidates).where(eq(candidates.id, cid)), "Candidate");
  const seen = await seenBy(v);
  if (seen && !seen.has(c.id)) fail("You can't open this candidate.", "FORBIDDEN");
  return c;
}
const event = (candidateId: string, type: string, body: string, byId: string | null, move: { fromStage?: string; toStage?: string } = {}) => db.insert(candidateEvents).values({ candidateId, type, body, byId, ...move });

export async function screen(candidateId: string, byId: string | null) {
  const [row] = await db.select({ c: candidates, j: jobs }).from(candidates).innerJoin(jobs, eq(candidates.jobId, jobs.id)).where(eq(candidates.id, candidateId));
  if (!row) return fail("Candidate not found.", "NOT_FOUND");
  const r = await screenCandidate(row.j, row.c);
  await db.update(candidates).set({ score: r.score, scoreNotes: r.notes }).where(eq(candidates.id, candidateId));
  await event(candidateId, "Screened", `Match score ${r.score}. ${r.notes.join(". ")}`, byId);
  return r;
}
export async function addCandidate(c: Omit<typeof candidates.$inferInsert, "stageKey">, byId: string | null) {
  const [first] = await db.select().from(hiringStages).orderBy(asc(hiringStages.sort)).limit(1);
  const [row] = await db.insert(candidates).values({ ...c, stageKey: first.key }).returning();
  await event(row.id, "Applied", `From ${row.source}`, byId, { toStage: first.key });
  await screen(row.id, null);
  return row;
}
const jobInput = z.object({ id: z.uuid().optional(), title: text.min(2), companyId: z.uuid(), departmentId: z.uuid(), siteId: z.uuid(), managerId: z.uuid().nullish(), grade: z.enum(["worker", "staff"]), seniority: z.enum(["junior", "mid", "senior", "lead"]), seats: z.number().int().min(1).max(500), skills: z.array(z.string().trim().min(1)), minExp: z.number().int().min(0).max(40), salaryMin: z.number().int().min(0), salaryMax: z.number().int().min(0), description: text.min(20, "Write at least a short description"), closesOn: day.nullish() });
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export const hiringRouter = router({
  jobs: see.query(async ({ ctx }) => {
    const [rows, cs] = await Promise.all([db.select().from(jobs).orderBy(desc(jobs.createdAt)), db.select({ jobId: candidates.jobId, status: candidates.status, stageKey: candidates.stageKey }).from(candidates)]);
    return rows.filter((j) => has(ctx.viewer, "hiring.manage") || j.managerId === ctx.viewer.id).map((j) => { const mine = cs.filter((c) => c.jobId === j.id); return { ...j, applicants: mine.length, active: mine.filter((c) => c.status === "active").length, hired: mine.filter((c) => c.status === "hired").length, late: j.status === "open" && Boolean(j.closesOn && j.closesOn < today()) }; });
  }),
  saveJob: allow("hiring.manage").input(jobInput).mutation(async ({ input: { id: jid, ...j } }) => {
    if (j.salaryMax < j.salaryMin) fail("The top salary is below the starting salary.");
    await assertOpen(j.companyId);
    await assertPlace(j.companyId, j.departmentId, j.siteId);
    if (jid) await db.update(jobs).set(j).where(eq(jobs.id, jid));
    else await db.insert(jobs).values({ ...j, slug: `${slugify(j.title)}-${Date.now().toString(36).slice(-5)}` });
    return { id: jid, summary: `Job: ${j.title}` };
  }),
  draft: allow("hiring.manage").meta({ audit: false }).input(z.object({ title: text.min(2), skills: z.array(z.string()), minExp: z.number(), companyId: z.uuid(), siteId: z.uuid() })).mutation(async ({ input }) => {
    const [[c], [s]] = await Promise.all([db.select().from(companies).where(eq(companies.id, input.companyId)), db.select().from(sites).where(eq(sites.id, input.siteId))]);
    return { description: await draftJob({ ...input, company: c.name, site: s.name }) };
  }),
  publish: allow("hiring.manage").input(z.object({ id: z.uuid(), status: z.enum(["open", "paused", "closed"]), channels: z.array(z.enum(CHANNELS)) })).mutation(async ({ input }) => {
    const j = one(await db.select().from(jobs).where(eq(jobs.id, input.id)), "Job");
    if (input.status === "open" && !input.channels.length) fail("Choose at least one place to publish.");
    await db.update(jobs).set({ status: input.status, channels: input.status === "open" ? input.channels : j.channels, openedOn: j.openedOn ?? (input.status === "open" ? today() : null) }).where(eq(jobs.id, j.id));
    return { id: j.id, summary: `${j.title}: ${input.status}${input.status === "open" ? ` on ${input.channels.join(", ")}` : ""}` };
  }),
  stages: see.query(() => db.select().from(hiringStages).orderBy(asc(hiringStages.sort))),
  saveStages: allow("hiring.manage").input(z.object({ stages: z.array(z.object({ key: z.string().optional(), name: text.min(2), color: z.string() })).min(2).max(12) })).mutation(async ({ input }) => {
    const old = await db.select().from(hiringStages);
    const next = input.stages.map((s, i) => ({ ...s, key: s.key ?? `${slugify(s.name)}-${Date.now().toString(36)}${i}`, sort: i }));
    const gone = old.filter((o) => !next.some((n) => n.key === o.key)).map((o) => o.key);
    if (gone.length && (await db.select({ id: candidates.id }).from(candidates).where(inArray(candidates.stageKey, gone)).limit(1)).length) fail("Move the candidates out of a stage before you remove it.");
    await db.transaction(async (tx) => {
      if (gone.length) await tx.delete(hiringStages).where(inArray(hiringStages.key, gone));
      for (const s of next) await tx.insert(hiringStages).values(s).onConflictDoUpdate({ target: hiringStages.key, set: { name: s.name, color: s.color, sort: s.sort } });
    });
    return { summary: `Hiring stages: ${next.map((s) => s.name).join(", ")}` };
  }),
  candidates: see.query(async ({ ctx }) => {
    const seen = await seenBy(ctx.viewer);
    const rows = await db.select().from(candidates).orderBy(desc(candidates.createdAt));
    return rows.filter((c) => !seen || seen.has(c.id)).map(({ cvText: _cv, ...c }) => ({ ...c, days: daysBetween(dayOf(c.movedAt), today()) }));
  }),
  candidate: see.input(id).query(async ({ ctx, input }) => {
    const c = await openCandidate(ctx.viewer, input.id);
    const [events, meets, offerRows, [job], cv] = await Promise.all([db.select().from(candidateEvents).where(eq(candidateEvents.candidateId, c.id)).orderBy(desc(candidateEvents.at)), db.select().from(interviews).where(eq(interviews.candidateId, c.id)).orderBy(desc(interviews.startsAt)), db.select().from(offers).where(eq(offers.candidateId, c.id)).orderBy(desc(offers.createdAt)), db.select().from(jobs).where(eq(jobs.id, c.jobId)), c.cvFileId ? db.select({ id: files.id, name: files.name }).from(files).where(eq(files.id, c.cvFileId)) : []]);
    const manage = has(ctx.viewer, "hiring.manage");
    return { ...c, cvText: c.cvText.slice(0, 8000), expectedSalary: manage ? c.expectedSalary : 0, events, interviews: meets, offers: manage ? offerRows : [], job, cv: cv[0] ?? null };
  }),
  addCandidate: allow("hiring.manage").input(z.object({ jobId: z.uuid(), name: text.min(2), email: z.union([z.email(), z.literal("")]).default(""), phone: text.default(""), gender: z.enum(["F", "M", "O"]).default("O"), location: text.default(""), experience: z.number().int().min(0).max(60), expectedSalary: z.number().int().min(0).default(0), skills: z.array(z.string()).default([]), source: text.default("Added by HR"), cvFileId: z.uuid().nullish(), cvText: z.string().max(200_000).default("") })).mutation(async ({ ctx, input }) => {
    const c = await addCandidate({ ...input, ownerId: ctx.viewer.id }, ctx.viewer.id);
    return { id: c.id, summary: `Candidate ${c.name}` };
  }),
  update: allow("hiring.manage").input(z.object({ id: z.uuid(), ownerId: z.uuid().nullish(), skills: z.array(z.string()).optional(), phone: text.optional(), email: z.union([z.email(), z.literal("")]).optional() })).mutation(async ({ input: { id: cid, ...p } }) => {
    const [c] = await db.update(candidates).set(p).where(eq(candidates.id, cid)).returning();
    if (p.ownerId) await notify(p.ownerId, { kind: "hiring", title: `You now own ${c?.name}`, href: "/hiring" });
    return { id: cid, summary: `Updated ${c?.name}` };
  }),
  move: allow("hiring.manage").input(z.object({ id: z.uuid(), stageKey: z.string() })).mutation(async ({ ctx, input }) => {
    const c = await openCandidate(ctx.viewer, input.id);
    const [s] = await db.select().from(hiringStages).where(eq(hiringStages.key, input.stageKey));
    if (!s) fail("This stage no longer exists.");
    if (c.status === "hired") fail("This person is already hired.");
    if (c.stageKey !== s.key || c.status !== "active") {
      await db.update(candidates).set({ stageKey: s.key, status: "active", movedAt: new Date() }).where(eq(candidates.id, c.id));
      await event(c.id, "Moved", `To ${s.name}`, ctx.viewer.id, { fromStage: c.stageKey, toStage: s.key });
    }
    return { id: c.id, summary: `${c.name} moved to ${s.name}` };
  }),
  reject: allow("hiring.manage").input(z.object({ id: z.uuid(), reason: text.min(3), email: z.boolean() })).mutation(async ({ ctx, input }) => {
    const c = await openCandidate(ctx.viewer, input.id);
    if (c.status === "hired") fail("This person is already hired.");
    await db.update(candidates).set({ status: "rejected", movedAt: new Date() }).where(eq(candidates.id, c.id));
    await event(c.id, "Rejected", input.reason, ctx.viewer.id);
    // The internal reason stays inside. The email is a standard, kind message.
    if (input.email) await queueEmail(c.email, "Your application", `Dear ${c.name},\n\nThank you for your time and interest. We have decided to go ahead with other applicants for this role. We would be glad to hear from you again.\n\nThe hiring team`);
    return { id: c.id, summary: `Rejected ${c.name}` };
  }),
  note: see.input(z.object({ id: z.uuid(), body: text.min(1) })).mutation(async ({ ctx, input }) => {
    const c = await openCandidate(ctx.viewer, input.id);
    await event(c.id, "Note", input.body, ctx.viewer.id);
    return { id: c.id, summary: `Note on ${c.name}` };
  }),
  screen: allow("hiring.manage").input(z.object({ ids: z.array(z.uuid()).min(1).max(50) })).mutation(async ({ ctx, input }) => {
    for (const x of input.ids) await screen(x, ctx.viewer.id);
    return { summary: `Screened ${input.ids.length} candidates` };
  }),
  schedule: allow("hiring.manage").input(z.object({ candidateId: z.uuid(), date: day, time: z.string().regex(/^\d\d:\d\d$/), durationMin: z.number().int().min(15).max(240), interviewerIds: z.array(z.uuid()).min(1, "Choose who will interview"), mode: z.enum(["in_person", "meet", "teams", "phone"]), joinUrl: z.union([z.url({ protocol: /^https$/ }), z.literal("")]).default("") })).mutation(async ({ ctx, input: { date, time, ...i } }) => {
    const c = await openCandidate(ctx.viewer, i.candidateId);
    const startsAt = instant(date, time);
    if (startsAt < new Date()) fail("Choose a time in the future.");
    const end = startsAt.getTime() + i.durationMin * 60_000;
    const busy = (await db.select().from(interviews).where(eq(interviews.status, "scheduled"))).filter((x) => x.interviewerIds.some((w) => i.interviewerIds.includes(w)) && x.startsAt.getTime() < end && x.startsAt.getTime() + x.durationMin * 60_000 > startsAt.getTime());
    if (busy.length) fail("One of the interviewers already has an interview at this time.", "CONFLICT");
    const joinUrl = i.joinUrl || (await joinLink(i.mode, `Interview: ${c.name}`, startsAt, i.durationMin));
    await db.insert(interviews).values({ ...i, joinUrl, startsAt });
    await event(c.id, "Interview booked", fmtDateTime(startsAt), ctx.viewer.id);
    await notify(i.interviewerIds, { kind: "hiring", title: `Interview with ${c.name}`, body: fmtDateTime(startsAt), href: `/hiring?candidate=${c.id}` });
    await queueEmail(c.email, "Your interview", `Dear ${c.name},\n\nYour interview is on ${fmtDateTime(startsAt)} (Dhaka time) and takes ${i.durationMin} minutes.${joinUrl ? `\nJoin here: ${joinUrl}` : ""}\n\nThe hiring team`);
    await emit("interview.scheduled", { subject: c.name });
    return { id: c.id, summary: `Interview with ${c.name}, ${fmtDateTime(startsAt)}` };
  }),
  feedback: see.input(z.object({ id: z.uuid(), rating: z.number().int().min(1).max(5), feedback: text.min(5) })).mutation(async ({ ctx, input }) => {
    const i = one(await db.select().from(interviews).where(eq(interviews.id, input.id)), "Interview");
    if (!i.interviewerIds.includes(ctx.viewer.id) && !has(ctx.viewer, "hiring.manage")) fail("You were not in this interview.", "FORBIDDEN");
    await db.update(interviews).set({ rating: input.rating, feedback: input.feedback, status: "done" }).where(eq(interviews.id, i.id));
    await event(i.candidateId, "Interview feedback", `${input.rating} out of 5. ${input.feedback}`, ctx.viewer.id);
    return { id: i.candidateId, summary: `Interview feedback, ${input.rating} of 5` };
  }),
  cancelInterview: allow("hiring.manage").input(id).mutation(async ({ ctx, input }) => {
    const [i] = await db.update(interviews).set({ status: "cancelled" }).where(eq(interviews.id, input.id)).returning();
    await event(i.candidateId, "Interview cancelled", fmtDateTime(i.startsAt), ctx.viewer.id);
    return { id: i.candidateId, summary: "Cancelled an interview" };
  }),
  offer: allow("hiring.manage").input(z.object({ candidateId: z.uuid(), salary: z.number().int().min(1), startOn: day, note: text.default("") })).mutation(async ({ ctx, input }) => {
    const c = await openCandidate(ctx.viewer, input.candidateId);
    if (c.status !== "active") fail("This candidate is not active.");
    if ((await db.select().from(offers).where(and(eq(offers.candidateId, c.id), eq(offers.status, "sent")))).length) fail("An offer is already waiting for an answer.");
    if (input.startOn <= today()) fail("The start date has to be in the future.");
    const [j] = await db.select().from(jobs).where(eq(jobs.id, c.jobId));
    if (j.salaryMax && input.salary > j.salaryMax * 1.2) fail(`This is over 20% above the job's top salary of ${taka(j.salaryMax)}.`);
    await db.insert(offers).values(input);
    await event(c.id, "Offer sent", `${taka(input.salary)} a month from ${input.startOn}`, ctx.viewer.id);
    await queueEmail(c.email, `Offer: ${j.title}`, `Dear ${c.name},\n\nWe are happy to offer you the role of ${j.title}. The gross salary is ${taka(input.salary)} a month and the start date is ${input.startOn}.\n${input.note}\n\nPlease reply to this email with your answer.\n\nThe hiring team`);
    return { id: c.id, summary: `Offered ${j.title} to ${c.name}` };
  }),
  answerOffer: allow("hiring.manage").input(z.object({ id: z.uuid(), accepted: z.boolean() })).mutation(async ({ ctx, input }) => {
    const [o] = await db.update(offers).set({ status: input.accepted ? "accepted" : "declined" }).where(and(eq(offers.id, input.id), eq(offers.status, "sent"))).returning();
    if (!o) fail("This offer already has an answer.");
    const c = one(await db.select().from(candidates).where(eq(candidates.id, o.candidateId)), "Candidate");
    await event(c.id, input.accepted ? "Offer accepted" : "Offer declined", "", ctx.viewer.id);
    if (input.accepted) await emit("offer.accepted", { subject: c.name });
    return { id: c.id, summary: `${c.name} ${input.accepted ? "accepted" : "declined"} the offer` };
  }),
  /** Turns an accepted offer into an employee. Automations then start onboarding. */
  hire: allow("hiring.manage").input(id).mutation(async ({ ctx, input }) => {
    const c = await openCandidate(ctx.viewer, input.id);
    const [o] = await db.select().from(offers).where(and(eq(offers.candidateId, c.id), eq(offers.status, "accepted")));
    if (!o) fail("Record an accepted offer first.");
    if (c.status === "hired") fail("This person is already hired.", "CONFLICT");
    const [j] = await db.select().from(jobs).where(eq(jobs.id, c.jobId));
    const e = await addEmployee({ code: await nextCode(), name: c.name, gender: c.gender, companyId: j.companyId, departmentId: j.departmentId, siteId: j.siteId, title: j.title, managerId: j.managerId, joinedOn: o.startOn, probationEndsOn: probationEnd(o.startOn), grade: j.grade, seniority: j.seniority, gross: o.salary, email: c.email, phone: c.phone, skills: c.skills, status: "probation" }, ctx.viewer.id);
    await db.update(candidates).set({ status: "hired", employeeId: e.id, movedAt: new Date() }).where(eq(candidates.id, c.id));
    await event(c.id, "Hired", `Employee ${e.code}`, ctx.viewer.id);
    const hired = await db.select({ n: sql<number>`count(*)::int` }).from(candidates).where(and(eq(candidates.jobId, j.id), eq(candidates.status, "hired")));
    if (hired[0].n >= j.seats) await db.update(jobs).set({ status: "closed" }).where(eq(jobs.id, j.id));
    await emit("candidate.hired", { subject: e.name, employeeId: e.id, managerId: e.managerId, seniority: e.seniority, grade: e.grade, startOn: e.joinedOn });
    return { id: e.id, summary: `Hired ${e.name} as ${j.title}, ${e.code}` };
  }),
  insights: allow("hiring.manage").query(async () => {
    const [cs, js, stages, moves, meets] = await Promise.all([db.select().from(candidates), db.select().from(jobs), db.select().from(hiringStages).orderBy(asc(hiringStages.sort)), db.select().from(candidateEvents), db.select().from(interviews)]);
    const order = new Map(stages.map((s) => [s.key, s.sort]));
    const reached = (c: (typeof cs)[number]) => (c.status === "hired" ? stages.length - 1 : Math.max(order.get(c.stageKey) ?? 0, ...moves.filter((m) => m.candidateId === c.id && m.toStage).map((m) => order.get(m.toStage!) ?? 0)));
    const hired = cs.filter((c) => c.status === "hired");
    return {
      funnel: stages.map((s) => ({ name: s.name, count: cs.filter((c) => reached(c) >= s.sort).length })),
      sources: [...new Set(cs.map((c) => c.source))].map((s) => { const mine = cs.filter((c) => c.source === s); return { source: s, applicants: mine.length, hired: mine.filter((c) => c.status === "hired").length, score: Math.round(avg(mine.flatMap((c) => c.score ?? []))) }; }).sort((a, b) => b.applicants - a.applicants),
      daysToHire: hired.length ? Math.round(avg(hired.map((c) => daysBetween(dayOf(c.createdAt), dayOf(c.movedAt))))) : null,
      hireRate: pct(hired.length, cs.length), openJobs: js.filter((j) => j.status === "open").length, seats: js.filter((j) => j.status === "open").reduce((a, j) => a + j.seats, 0),
      stuck: cs.filter((c) => c.status === "active" && dayOf(c.movedAt) < addDays(today(), -10)).map((c) => ({ id: c.id, name: c.name, stage: stages.find((s) => s.key === c.stageKey)?.name ?? "", days: daysBetween(dayOf(c.movedAt), today()) })),
      interviews: meets.filter((m) => m.status === "scheduled" && m.startsAt > new Date()).length,
    };
  }),
  interviews: see.query(async ({ ctx }) => {
    const rows = await db.select({ i: interviews, name: candidates.name, job: jobs.title }).from(interviews).innerJoin(candidates, eq(interviews.candidateId, candidates.id)).innerJoin(jobs, eq(candidates.jobId, jobs.id)).orderBy(desc(interviews.startsAt));
    return rows.filter((r) => has(ctx.viewer, "hiring.manage") || r.i.interviewerIds.includes(ctx.viewer.id)).map((r) => ({ ...r.i, name: r.name, job: r.job }));
  }),
  careers: allow("hiring.manage").query(() => getSetting("careers")),
  saveCareers: allow("hiring.manage").input(z.object({ headline: text.min(3), intro: text.min(10), color: z.string(), perks: z.array(text.min(2)).max(12), published: z.boolean() })).mutation(async ({ input }) => {
    await saveSetting("careers", input);
    return { summary: "Changed the careers page" };
  }),
});

/** Public careers site. Salary is shown only as a range and no internal field leaves the server. */
export const careersRouter = router({
  page: publicProcedure.query(async () => {
    const [site, company, rows] = await Promise.all([getSetting("careers"), getSetting("company"), db.select({ slug: jobs.slug, title: jobs.title, seats: jobs.seats, minExp: jobs.minExp, closesOn: jobs.closesOn, channels: jobs.channels, company: companies.name, department: departments.name, site: sites.name }).from(jobs).innerJoin(companies, eq(jobs.companyId, companies.id)).innerJoin(departments, eq(jobs.departmentId, departments.id)).innerJoin(sites, eq(jobs.siteId, sites.id)).where(eq(jobs.status, "open")).orderBy(desc(jobs.openedOn))]);
    return { ...site, company: company.name, jobs: site.published ? rows.filter((j) => j.channels.includes("Careers page") && (!j.closesOn || j.closesOn >= today())).map(({ channels: _, ...j }) => j) : [] };
  }),
  job: publicProcedure.input(z.object({ slug: z.string().max(200) })).query(async ({ input }) => {
    const [r] = await db.select({ j: jobs, company: companies.name, department: departments.name, site: sites.name, address: sites.address }).from(jobs).innerJoin(companies, eq(jobs.companyId, companies.id)).innerJoin(departments, eq(jobs.departmentId, departments.id)).innerJoin(sites, eq(jobs.siteId, sites.id)).where(and(eq(jobs.slug, input.slug), eq(jobs.status, "open")));
    if (!r || (r.j.closesOn && r.j.closesOn < today())) return fail("This job is closed.", "NOT_FOUND");
    const { j } = r;
    return { slug: j.slug, title: j.title, description: j.description, skills: j.skills, minExp: j.minExp, salaryMin: j.salaryMin, salaryMax: j.salaryMax, seats: j.seats, closesOn: j.closesOn, company: r.company, department: r.department, site: r.site, address: r.address };
  }),
});
export const applied = (name: string, title: string) => notifyHolders("hiring.manage", { kind: "hiring", title: "New application", body: `${name}, ${title}`, href: "/hiring?tab=candidates" });
