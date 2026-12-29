import { and, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { attendanceDays, benefitEnrolments, benefits, companies, db, employees, expenses, leaveRequests, leaveTypes, loans, overtimeRequests, payrollHistory, payrollRuns, payslips, type RunKind, type RunTotals } from "@/db";
import { festivalBonus, payslip, profitShare, type MonthFacts } from "@/lib/bd-pay";
import { addMonths, daysBetween, fmtMonth, monthEnd, monthStart, today } from "@/lib/dates";
import { sum } from "@/lib/format";
import { emit } from "../automations";
import { notify } from "../notify";
import { getSetting } from "../settings";
import { fail, one } from "../trpc";
import { countDays } from "./leave";

type Slip = Omit<typeof payslips.$inferInsert, "runId">;
type Run = typeof payrollRuns.$inferSelect;

/** Works out every payslip for one company and month from attendance, leave, overtime, claims, loans and benefits. */
export async function calculate(companyId: string, month: string, kind: RunKind): Promise<Slip[]> {
  const [from, to] = [monthStart(month), monthEnd(month)];
  const [pay, tax] = await Promise.all([getSetting("pay"), getSetting("tax")]);
  const people = (await db.select().from(employees).where(and(eq(employees.companyId, companyId), lte(employees.joinedOn, to), or(ne(employees.status, "exited"), gte(employees.exitOn, from))))).filter((e) => !e.exitOn || e.exitOn >= from);
  const line = (key: string, label: string, amount: number) => ({ earnings: [{ key, label, amount }], deductions: [], employer: [], facts: {}, gross: amount, net: amount });

  if (kind === "festival") return people.flatMap((e) => { const amount = festivalBonus(e, to, pay); return amount ? [{ employeeId: e.id, ...line("festival", "Festival bonus", amount) }] : []; });
  if (kind === "profit_share") {
    const c = one(await db.select().from(companies).where(eq(companies.id, companyId)), "Company");
    // Workers with nine months of service share the cash part equally.
    const members = people.filter((e) => e.employmentType !== "hourly" && addMonths(e.joinedOn, 9) <= to);
    const { each } = profitShare(c.netProfit, members.length);
    return each > 0 ? members.map((e) => ({ employeeId: e.id, ...line("profit", "Workers' profit share", each) })) : [];
  }

  const ids = people.map((p) => p.id);
  if (!ids.length) return [];
  const [days, unpaid, ot, claims, loanRows, cover] = await Promise.all([
    db.select().from(attendanceDays).where(and(inArray(attendanceDays.employeeId, ids), gte(attendanceDays.date, from), lte(attendanceDays.date, to))),
    db.select({ r: leaveRequests, t: leaveTypes }).from(leaveRequests).innerJoin(leaveTypes, eq(leaveRequests.typeId, leaveTypes.id)).where(and(eq(leaveTypes.paid, false), eq(leaveRequests.status, "approved"), inArray(leaveRequests.employeeId, ids), lte(leaveRequests.from, to), gte(leaveRequests.to, from))),
    db.select().from(overtimeRequests).where(and(eq(overtimeRequests.status, "approved"), inArray(overtimeRequests.employeeId, ids), gte(overtimeRequests.date, from), lte(overtimeRequests.date, to))),
    db.select().from(expenses).where(and(eq(expenses.status, "approved"), isNull(expenses.paidRunId), inArray(expenses.employeeId, ids), lte(expenses.date, to))),
    db.select().from(loans).where(and(eq(loans.status, "approved"), inArray(loans.employeeId, ids))),
    db.select({ e: benefitEnrolments, b: benefits }).from(benefitEnrolments).innerJoin(benefits, eq(benefitEnrolments.benefitId, benefits.id)).where(and(eq(benefits.active, true), inArray(benefitEnrolments.employeeId, ids), lte(benefitEnrolments.startOn, to), or(isNull(benefitEnrolments.endOn), gte(benefitEnrolments.endOn, from)))),
  ]);
  const length = daysBetween(from, to) + 1;
  return Promise.all(
    people.map(async (e) => {
      const start = e.joinedOn > from ? e.joinedOn : from;
      const end = e.exitOn && e.exitOn < to ? e.exitOn : to;
      const mine = days.filter((d) => d.employeeId === e.id);
      let unpaidDays = 0;
      for (const u of unpaid.filter((x) => x.r.employeeId === e.id)) unpaidDays += await countDays(e, u.t, u.r.from < from ? from : u.r.from, u.r.to > to ? to : u.r.to, u.r.halfDay);
      const facts: MonthFacts = {
        share: Math.max(0, (daysBetween(start, end) + 1) / length),
        absentDays: mine.filter((d) => d.status === "absent").length,
        unpaidDays,
        lateDays: mine.filter((d) => d.status === "late").length,
        otHours: sum(ot.filter((o) => o.employeeId === e.id), (o) => o.hours),
        workedHours: Math.round(sum(mine, (d) => d.workedMin) / 6) / 10,
        claims: sum(claims.filter((c) => c.employeeId === e.id), (c) => c.amount),
        loan: sum(loanRows.filter((l) => l.employeeId === e.id), (l) => Math.min(l.monthly, l.total - l.paid)),
        benefits: cover.filter((c) => c.e.employeeId === e.id).map(({ b }) => ({ label: b.name, employee: b.employeeCost, employer: b.employerCost })),
      };
      const { benefits: _, ...rest } = facts;
      return { employeeId: e.id, ...payslip(e, facts, pay, tax), facts: { ...rest, share: Math.round(rest.share * 1000) / 1000 } };
    }),
  );
}

export const totalsOf = (slips: Slip[]): RunTotals => ({ people: slips.length, gross: sum(slips, (s) => s.gross), deductions: sum(slips, (s) => sum(s.deductions, (l) => l.amount)), net: sum(slips, (s) => s.net), employer: sum(slips, (s) => sum(s.employer ?? [], (l) => l.amount)) });

export const RUN_NAMES: Record<RunKind, string> = { salary: "Salary", festival: "Festival bonus", profit_share: "Profit share" };

/** Creates a draft, or works it out again. Checked and approved runs go back to draft when recalculated. */
export async function saveRun(input: { companyId: string; month: string; kind: RunKind; payOn: string }, byId: string | null, note = "") {
  // Claims decided after this moment wait for the next run.
  const createdAt = new Date();
  const slips = await calculate(input.companyId, input.month, input.kind);
  if (!slips.length) return fail("Nobody in this company has pay for this run.");
  const totals = totalsOf(slips);
  return db.transaction(async (tx) => {
    const [old] = await tx.select().from(payrollRuns).where(and(eq(payrollRuns.companyId, input.companyId), eq(payrollRuns.month, input.month), eq(payrollRuns.kind, input.kind))).for("update");
    if (old?.status === "paid") return fail("This payroll is already paid and can't change.");
    const [run] = old
      ? await tx.update(payrollRuns).set({ totals, version: old.version + 1, status: "draft", payOn: input.payOn, createdById: byId, createdAt }).where(eq(payrollRuns.id, old.id)).returning()
      : await tx.insert(payrollRuns).values({ ...input, totals, createdById: byId, createdAt }).returning();
    await tx.delete(payslips).where(eq(payslips.runId, run.id));
    await tx.insert(payslips).values(slips.map((s) => ({ ...s, runId: run.id })));
    await tx.insert(payrollHistory).values({ runId: run.id, version: run.version, action: old ? "Recalculated" : "Created", totals, note, byId });
    return run;
  });
}

/** Marks a run as paid once. Claims and loan instalments are settled in the same transaction. */
export async function payRun(run: Run, byId: string | null) {
  const slips = await db.select().from(payslips).where(eq(payslips.runId, run.id));
  await db.transaction(async (tx) => {
    const [done] = await tx.update(payrollRuns).set({ status: "paid", paidAt: new Date() }).where(and(eq(payrollRuns.id, run.id), eq(payrollRuns.status, "approved"))).returning();
    if (!done) fail("This payroll has to be approved before it is paid.", "CONFLICT");
    if (run.kind === "salary") {
      for (const s of slips) {
        if (s.facts.claims) await tx.update(expenses).set({ paidRunId: run.id }).where(and(eq(expenses.employeeId, s.employeeId), eq(expenses.status, "approved"), isNull(expenses.paidRunId), lte(expenses.date, monthEnd(run.month)), lte(expenses.decidedAt, run.createdAt)));
        if (s.facts.loan) await tx.update(loans).set({ paid: sql`least(${loans.total}, ${loans.paid} + ${loans.monthly})` }).where(and(eq(loans.employeeId, s.employeeId), eq(loans.status, "approved")));
      }
    }
    await tx.update(payslips).set({ sentAt: new Date() }).where(eq(payslips.runId, run.id));
    await tx.insert(payrollHistory).values({ runId: run.id, version: run.version, action: "Paid", totals: run.totals, byId });
  });
  await notify(slips.map((s) => s.employeeId), { kind: "payroll", title: `Your ${RUN_NAMES[run.kind].toLowerCase()} payslip is ready`, body: fmtMonth(run.month), href: "/payslips" });
  await emit("payroll.paid", { subject: `${RUN_NAMES[run.kind]}, ${fmtMonth(run.month)}` });
}
export const payOnFor = (month: string, payDay: number) => `${addMonths(monthStart(month), 1).slice(0, 7)}-${String(Math.min(payDay, 28)).padStart(2, "0")}`;
/** Reasons a run needs a second look before it is approved. */
export async function runWarnings(run: Run) {
  const slips = await db.select({ s: payslips, name: employees.name, account: employees.payAccount }).from(payslips).innerJoin(employees, eq(payslips.employeeId, employees.id)).where(eq(payslips.runId, run.id));
  const [last] = await db.select().from(payrollRuns).where(and(eq(payrollRuns.companyId, run.companyId), eq(payrollRuns.kind, run.kind), eq(payrollRuns.month, addMonths(monthStart(run.month), -1).slice(0, 7))));
  const before = last ? await db.select().from(payslips).where(eq(payslips.runId, last.id)) : [];
  const out: string[] = [];
  for (const { s, name, account } of slips) {
    if (s.net <= 0) out.push(`${name} has nothing to be paid`);
    if (!account) out.push(`${name} has no bank or mobile account`);
    const old = before.find((b) => b.employeeId === s.employeeId);
    if (old && old.net > 0 && Math.abs(s.net - old.net) / old.net > 0.25) out.push(`${name}: net pay changed by ${Math.round(((s.net - old.net) / old.net) * 100)}% since last month`);
    if ((s.facts.absentDays ?? 0) >= 5) out.push(`${name} was absent for ${s.facts.absentDays} days`);
  }
  if (run.month >= today().slice(0, 7) && run.kind === "salary") out.push("The month has not ended, so later attendance is not included");
  return out;
}
