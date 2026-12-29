import { desc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { aiActions, attendanceDays, auditLog, costBudgets, db, departments, employees, enrolments, leaveRequests, payrollRuns, payslips, savedReports } from "@/db";
import { addDays, dayOf, instant, lastMonths, monthEnd, monthStart, serviceLength, today } from "@/lib/dates";
import { avg, pct, sum } from "@/lib/format";
import { has, visibleIds } from "../scope";
import { runReport } from "../services/reports";
import { getSetting } from "../settings";
import { allow, fail, router } from "../trpc";

const spec = z.object({ dataset: z.string(), columns: z.array(z.string()).max(30), groupBy: z.string(), measure: z.string().regex(/^(count|sum:\w+|avg:\w+)$/), filters: z.array(z.object({ field: z.string(), value: z.string().max(100) })).max(8), chart: z.enum(["table", "bar", "line"]) });
const view = allow("reports.view");

export const reportsRouter = router({
  insights: view.input(z.object({ companyId: z.string().default("") })).query(async ({ ctx, input }) => {
    const ids = await visibleIds(ctx.viewer);
    const day = today();
    const all = (await db.select().from(employees)).filter((e) => (!ids || ids.includes(e.id)) && (!input.companyId || e.companyId === input.companyId));
    const active = all.filter((e) => e.status !== "exited");
    const inSet = new Set(all.map((e) => e.id));
    const year = addDays(day, -365);
    const money = has(ctx.viewer, "people.salary");
    const [deps, days, leave, train, slips, budgets] = await Promise.all([db.select().from(departments), db.select().from(attendanceDays).where(gte(attendanceDays.date, monthStart(lastMonths(6)[0]))), db.select().from(leaveRequests).where(eq(leaveRequests.status, "approved")), db.select().from(enrolments), money ? db.select({ net: payslips.net, gross: payslips.gross, employeeId: payslips.employeeId, month: payrollRuns.month, status: payrollRuns.status }).from(payslips).innerJoin(payrollRuns, eq(payslips.runId, payrollRuns.id)) : [], money ? db.select().from(costBudgets).where(eq(costBudgets.year, Number(day.slice(0, 4)))) : []]);
    const left = all.filter((e) => e.exitOn && e.exitOn > year && e.exitOn <= day);
    const here = (d: string) => all.filter((p) => p.joinedOn <= d && (!p.exitOn || p.exitOn > d)).length;
    const seen = days.filter((d) => inSet.has(d.employeeId));
    const years = (e: (typeof all)[number]) => serviceLength(e.joinedOn).years;
    return {
      headcount: active.length, joined: all.filter((e) => e.joinedOn > year && e.joinedOn <= day).length, left: left.length, turnover: ((left.length / Math.max(1, (here(year) + here(day)) / 2)) * 100),
      tenure: avg(active.map((e) => serviceLength(e.joinedOn).total / 12)), women: pct(active.filter((e) => e.gender === "F").length, active.length),
      trend: lastMonths(12).map((m) => ({ month: m, people: here(monthEnd(m) < day ? monthEnd(m) : day), joined: all.filter((p) => p.joinedOn.startsWith(m)).length, left: all.filter((p) => p.exitOn?.startsWith(m)).length })),
      absence: lastMonths(6).map((m) => { const r = seen.filter((d) => d.date.startsWith(m)); return { month: m, absent: r.length ? (r.filter((d) => d.status === "absent").length / r.length) * 100 : 0, late: r.length ? (r.filter((d) => d.status === "late").length / r.length) * 100 : 0 }; }),
      departments: deps.map((d) => { const mine = active.filter((e) => e.departmentId === d.id); return { id: d.id, name: d.name, people: mine.length, cost: money ? sum(mine, (e) => e.gross) : null, budget: budgets.find((b) => b.departmentId === d.id)?.amount ?? null }; }).filter((d) => d.people).sort((a, b) => b.people - a.people),
      tenureBands: [["Under 1 year", 0, 1], ["1 to 3 years", 1, 3], ["3 to 5 years", 3, 5], ["5 to 10 years", 5, 10], ["10 years or more", 10, 99]].map(([name, a, b]) => ({ name: name as string, people: active.filter((e) => years(e) >= Number(a) && years(e) < Number(b)).length })),
      payroll: money ? lastMonths(6).map((m) => ({ month: m, net: sum(slips.filter((s) => s.month === m && s.status === "paid" && inSet.has(s.employeeId)), (s) => s.net) })) : [],
      leaveDays: sum(leave.filter((l) => inSet.has(l.employeeId) && l.from.startsWith(day.slice(0, 4))), (l) => l.days),
      training: pct(train.filter((t) => inSet.has(t.employeeId) && t.completedAt).length, train.filter((t) => inSet.has(t.employeeId)).length),
    };
  }),
  /** How the company uses the platform and the assistant. */
  adoption: view.query(async ({ ctx }) => {
    if (ctx.viewer.role.scope !== "all") return null;
    const since = instant(addDays(today(), -84), "00:00");
    const [acts, logs, cfg] = await Promise.all([db.select().from(aiActions).where(gte(aiActions.at, since)), db.select({ at: auditLog.at, module: auditLog.module, actorId: auditLog.actorId, source: auditLog.source }).from(auditLog).where(gte(auditLog.at, since)), getSetting("insights")]);
    const useful = acts.filter((a) => a.status === "done" || a.status === "read");
    const weeks = Array.from({ length: 12 }, (_, i) => addDays(today(), -83 + i * 7));
    return {
      actions: useful.length, people: new Set(acts.map((a) => a.employeeId)).size, minutes: useful.length * cfg.minutesPerAiAction, perAction: cfg.minutesPerAiAction,
      weekly: weeks.map((w) => ({ week: w, actions: useful.filter((a) => dayOf(a.at) >= w && dayOf(a.at) < addDays(w, 7)).length })),
      tools: [...new Set(useful.map((a) => a.tool))].map((t) => ({ tool: t, count: useful.filter((a) => a.tool === t).length })).sort((a, b) => b.count - a.count).slice(0, 8),
      modules: [...new Set(logs.map((l) => l.module))].map((m) => ({ module: m, changes: logs.filter((l) => l.module === m).length })).sort((a, b) => b.changes - a.changes).slice(0, 10),
      automated: logs.filter((l) => l.source === "automation").length, activePeople: new Set(logs.filter((l) => l.actorId && l.at > new Date(Date.now() - 30 * 86_400_000)).map((l) => l.actorId)).size,
    };
  }),
  run: view.input(spec).query(({ ctx, input }) => runReport(input, ctx.viewer)),
  saved: view.query(({ ctx }) => db.select().from(savedReports).where(eq(savedReports.createdById, ctx.viewer.id)).orderBy(desc(savedReports.createdAt))),
  save: view.input(z.object({ id: z.uuid().optional(), name: z.string().trim().min(2).max(100), spec, schedule: z.enum(["none", "weekly", "monthly"]) })).mutation(async ({ ctx, input: { id, ...r } }) => {
    await runReport(r.spec, ctx.viewer);
    if (id) {
      const [row] = await db.select().from(savedReports).where(eq(savedReports.id, id));
      if (row?.createdById !== ctx.viewer.id) fail("You can only change your own reports.", "FORBIDDEN");
      await db.update(savedReports).set(r).where(eq(savedReports.id, id));
    } else await db.insert(savedReports).values({ ...r, createdById: ctx.viewer.id });
    return { id, summary: `Report: ${r.name}` };
  }),
  remove: view.input(z.object({ id: z.uuid() })).mutation(async ({ ctx, input }) => {
    const [row] = await db.select().from(savedReports).where(eq(savedReports.id, input.id));
    if (row?.createdById !== ctx.viewer.id) fail("You can only delete your own reports.", "FORBIDDEN");
    await db.delete(savedReports).where(eq(savedReports.id, input.id));
    return { summary: `Deleted the report ${row.name}` };
  }),
});
