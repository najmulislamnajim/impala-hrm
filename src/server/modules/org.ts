import { and, asc, desc, eq, gte, inArray, isNull, lte, ne } from "drizzle-orm";
import { z } from "zod";
import { announcements, attendanceDays, companies, companyDepartments, companySites, corrections, db, departments, employees, expenses, leaveRequests, leaveTypes, licences, loans, meetings, moods, notifications, overtimeRequests, payslips, signRecipients, signRequests, sites, surveyInvites, surveys, tasks } from "@/db";
import { addDays, fmtShort, lastMonths, monthEnd, monthStart, today, weekStart } from "@/lib/dates";
import { avg, label, plural, taka } from "@/lib/format";
import { has, inScope, visibleIds } from "../scope";
import { balances } from "../services/leave";
import { postToChat } from "../services/delivery";
import { getSetting } from "../settings";
import { allow, authed, fail, router } from "../trpc";

export const orgRouter = router({
  /** Names and places every screen needs. Holds no salary or personal data. */
  lookup: authed.query(async () => {
    const [c, s, d, e, company, modules, cd, cs] = await Promise.all([
      db.select().from(companies).orderBy(asc(companies.name)),
      db.select().from(sites).orderBy(asc(sites.name)),
      db.select().from(departments).orderBy(asc(departments.name)),
      db.select({ id: employees.id, code: employees.code, name: employees.name, title: employees.title, companyId: employees.companyId, departmentId: employees.departmentId, siteId: employees.siteId, managerId: employees.managerId, status: employees.status, email: employees.email, grade: employees.grade }).from(employees).orderBy(asc(employees.name)),
      getSetting("company"),
      getSetting("modules"),
      db.select().from(companyDepartments),
      db.select().from(companySites),
    ]);
    return { companies: c.map((x) => ({ id: x.id, name: x.name, short: x.short, color: x.color, work: x.work, closed: x.closed, departmentIds: cd.filter((y) => y.companyId === x.id).map((y) => y.departmentId), siteIds: cs.filter((y) => y.companyId === x.id).map((y) => y.siteId) })), sites: s, departments: d, people: e, company, modulesOff: modules.off };
  }),
  notifications: authed.query(({ ctx }) => db.select().from(notifications).where(eq(notifications.employeeId, ctx.viewer.id)).orderBy(desc(notifications.createdAt)).limit(40)),
  readNotifications: authed.meta({ audit: false }).input(z.object({ id: z.uuid().optional() })).mutation(async ({ ctx, input }) => {
    await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.employeeId, ctx.viewer.id), isNull(notifications.readAt), input.id ? eq(notifications.id, input.id) : undefined));
    return { ok: true };
  }),
  announce: allow("admin.settings", "people.manage").input(z.object({ title: z.string().min(3), body: z.string().min(3) })).mutation(async ({ ctx, input }) => {
    const [row] = await db.insert(announcements).values({ ...input, byId: ctx.viewer.id }).returning();
    await postToChat(input.title, input.body);
    return { id: row.id, summary: input.title };
  }),
  removeAnnouncement: allow("admin.settings", "people.manage").input(z.object({ id: z.uuid() })).mutation(async ({ input }) => {
    await db.delete(announcements).where(eq(announcements.id, input.id));
    return { summary: "Removed a notice" };
  }),

  /** Everything on the home page, already limited to what this person may see. */
  home: authed.query(async ({ ctx }) => {
    const v = ctx.viewer;
    const day = today();
    const ids = await visibleIds(v);
    const team = v.role.scope !== "self";
    const others = ids?.filter((x) => x !== v.id) ?? null;
    const pendingOf = (table: typeof leaveRequests | typeof corrections | typeof overtimeRequests | typeof expenses | typeof loans) => and(eq(table.status, "pending"), ne(table.employeeId, v.id), others ? inArray(table.employeeId, others.length ? others : [v.id]) : undefined);
    const [notices, myTasks, myDay, myBalance, mySign, mySurveys, myMeetings, mood, slip] = await Promise.all([
      db.select().from(announcements).orderBy(desc(announcements.createdAt)).limit(4),
      db.select().from(tasks).where(and(eq(tasks.assigneeId, v.id), ne(tasks.status, "done"))).orderBy(asc(tasks.dueOn)).limit(6),
      db.select().from(attendanceDays).where(and(eq(attendanceDays.employeeId, v.id), eq(attendanceDays.date, day))),
      balances([v.id]).then((m) => m.get(v.id) ?? []),
      db.select({ id: signRequests.id, title: signRequests.title, dueOn: signRequests.dueOn }).from(signRecipients).innerJoin(signRequests, eq(signRecipients.requestId, signRequests.id)).where(and(eq(signRecipients.employeeId, v.id), inArray(signRecipients.status, ["pending", "viewed"]), eq(signRequests.status, "sent"))),
      db.select({ id: surveys.id, title: surveys.title, dueOn: surveys.dueOn }).from(surveyInvites).innerJoin(surveys, eq(surveyInvites.surveyId, surveys.id)).where(and(eq(surveyInvites.employeeId, v.id), eq(surveyInvites.completed, false), eq(surveys.status, "live"))),
      db.select().from(meetings).where(and(eq(meetings.status, "scheduled"), gte(meetings.startsAt, new Date(Date.now() - 3_600_000)), lte(meetings.startsAt, new Date(Date.now() + 14 * 86_400_000)))).orderBy(asc(meetings.startsAt)).then((r) => r.filter((m) => m.hostId === v.id || m.participantIds.includes(v.id)).slice(0, 5)),
      db.select().from(moods).where(and(eq(moods.employeeId, v.id), eq(moods.date, day))),
      db.select({ id: payslips.id, net: payslips.net, sentAt: payslips.sentAt }).from(payslips).where(eq(payslips.employeeId, v.id)).orderBy(desc(payslips.sentAt)).limit(1),
    ]);
    const mine = { tasks: myTasks, day: myDay[0] ?? null, balances: myBalance, sign: mySign, surveys: mySurveys, meetings: myMeetings, mood: mood[0] ?? null, payslip: slip[0]?.sentAt ? slip[0] : null };
    if (!team) return { mine, notices, team: null };

    const scoped = ids ? inArray(employees.id, ids) : undefined;
    const people = await db.select({ id: employees.id, siteId: employees.siteId, departmentId: employees.departmentId, joinedOn: employees.joinedOn, status: employees.status, probationEndsOn: employees.probationEndsOn, exitOn: employees.exitOn }).from(employees).where(scoped);
    const active = people.filter((p) => p.status !== "exited");
    const activeIds = active.map((p) => p.id);
    const months = lastMonths(6);
    const [days, away, soonAway, pLeave, pCorr, pOt, pExp, pLoan, lic, monthDays] = await Promise.all([
      db.select().from(attendanceDays).where(and(eq(attendanceDays.date, day), inArray(attendanceDays.employeeId, activeIds))),
      db.select({ employeeId: leaveRequests.employeeId, from: leaveRequests.from, to: leaveRequests.to, name: leaveTypes.name, color: leaveTypes.color }).from(leaveRequests).innerJoin(leaveTypes, eq(leaveRequests.typeId, leaveTypes.id)).where(and(eq(leaveRequests.status, "approved"), inArray(leaveRequests.employeeId, activeIds), lte(leaveRequests.from, day), gte(leaveRequests.to, day))),
      db.select({ id: leaveRequests.id }).from(leaveRequests).where(and(eq(leaveRequests.status, "approved"), inArray(leaveRequests.employeeId, activeIds), lte(leaveRequests.from, addDays(day, 7)), gte(leaveRequests.to, addDays(day, 1)))),
      has(v, "leave.approve") ? db.select().from(leaveRequests).where(pendingOf(leaveRequests)) : [],
      has(v, "attendance.approve") ? db.select().from(corrections).where(pendingOf(corrections)) : [],
      has(v, "attendance.approve") ? db.select().from(overtimeRequests).where(pendingOf(overtimeRequests)) : [],
      has(v, "expenses.approve") ? db.select().from(expenses).where(pendingOf(expenses)) : [],
      has(v, "expenses.approve") ? db.select().from(loans).where(pendingOf(loans)) : [],
      has(v, "compliance.manage") ? db.select().from(licences).where(lte(licences.expiresOn, addDays(day, 60))).orderBy(asc(licences.expiresOn)) : [],
      db.select({ date: attendanceDays.date, status: attendanceDays.status }).from(attendanceDays).where(and(gte(attendanceDays.date, weekStart(addDays(day, -7))), lte(attendanceDays.date, day), inArray(attendanceDays.employeeId, activeIds))),
    ]);
    const headcount = months.map((m) => ({ month: m, people: people.filter((p) => p.joinedOn <= monthEnd(m) && (!p.exitOn || p.exitOn > monthEnd(m))).length }));
    const joinedThisMonth = active.filter((p) => p.joinedOn >= monthStart(months[5])).length;
    const left = people.filter((p) => p.exitOn && p.exitOn > addDays(day, -365)).length;
    const approvals = [
      ...pLeave.map((r) => ({ kind: "leave" as const, id: r.id, employeeId: r.employeeId, detail: `${plural(r.days, "day")} from ${fmtShort(r.from)}`, at: r.createdAt })),
      ...pCorr.map((r) => ({ kind: "correction" as const, id: r.id, employeeId: r.employeeId, detail: `Fix attendance on ${fmtShort(r.date)}`, at: r.createdAt })),
      ...pOt.map((r) => ({ kind: "overtime" as const, id: r.id, employeeId: r.employeeId, detail: `${r.hours} h on ${fmtShort(r.date)}`, at: r.createdAt })),
      ...pExp.map((r) => ({ kind: "expense" as const, id: r.id, employeeId: r.employeeId, detail: `${r.category}, ${taka(r.amount)}`, at: r.createdAt })),
      ...pLoan.map((r) => ({ kind: "loan" as const, id: r.id, employeeId: r.employeeId, detail: `${label(r.kind)}, ${taka(r.total)}`, at: r.createdAt })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());
    const byDay = [...new Set(monthDays.map((d) => d.date))].sort().map((date) => {
      const rows = monthDays.filter((d) => d.date === date);
      return { date, present: rows.filter((r) => r.status !== "absent").length, late: rows.filter((r) => r.status === "late").length, absent: rows.filter((r) => r.status === "absent").length };
    });
    return {
      mine,
      notices,
      team: {
        active: active.length,
        joinedThisMonth,
        retention: active.length + left ? (active.length / (active.length + left)) * 100 : 100,
        inNow: days.filter((d) => d.inAt && !d.outAt).length,
        seen: days.filter((d) => d.inAt).length,
        late: days.filter((d) => d.status === "late").length,
        away,
        awaySoon: soonAway.length,
        approvals,
        headcount,
        byDay,
        dates: [
          ...lic.map((l) => ({ date: l.expiresOn, title: `${l.name} ends`, href: "/compliance" })),
          ...active.filter((p) => p.status === "probation" && p.probationEndsOn && p.probationEndsOn <= addDays(day, 60)).map((p) => ({ date: p.probationEndsOn!, title: "Probation ends", employeeId: p.id, href: `/people/${p.id}` })),
          ...active.filter((p) => p.exitOn).map((p) => ({ date: p.exitOn!, title: "Last working day", employeeId: p.id, href: `/people/${p.id}` })),
        ].sort((a, b) => a.date.localeCompare(b.date)),
      },
    };
  }),

  search: authed.input(z.object({ q: z.string().min(2).max(60) })).query(async ({ input }) => {
    const q = input.q.toLowerCase();
    const rows = await db.select({ id: employees.id, name: employees.name, code: employees.code, title: employees.title, skills: employees.skills }).from(employees).where(ne(employees.status, "exited"));
    return rows.filter((r) => [r.name, r.code, r.title, ...r.skills].some((s) => s.toLowerCase().includes(q))).slice(0, 8);
  }),

  /** Mood for the home page and wellbeing. Hidden when fewer than five people answered. */
  mood: authed.input(z.object({ weeks: z.number().min(2).max(26).default(8) })).query(async ({ ctx, input }) => {
    if (!has(ctx.viewer, "wellbeing.insights")) fail("Your role does not allow this.", "FORBIDDEN");
    const from = addDays(weekStart(today()), -7 * (input.weeks - 1));
    const rows = await db.select().from(moods).where(and(gte(moods.date, from), await inScope(ctx.viewer, moods.employeeId)));
    return Array.from({ length: input.weeks }, (_, i) => {
      const start = addDays(from, i * 7);
      const week = rows.filter((r) => r.date >= start && r.date <= addDays(start, 6));
      const people = new Set(week.map((r) => r.employeeId)).size;
      return { week: start, people, mood: people >= 5 ? avg(week.map((r) => r.mood)) : null, productivity: people >= 5 ? avg(week.map((r) => r.productivity)) : null };
    });
  }),
});
