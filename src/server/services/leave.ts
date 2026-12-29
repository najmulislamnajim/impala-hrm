import { and, asc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import { approvalRules, db, employees, holidays, leaveAdjustments, leaveRequests, leaveTypes, sites } from "@/db";
import { addDays, addMonths, eachDay, fmtShort, serviceLength, today, weekday } from "@/lib/dates";
import { plural, sum } from "@/lib/format";
import { emit } from "../automations";
import { notify } from "../notify";
import type { Viewer } from "../session";
import { fail, one } from "../trpc";

type Employee = typeof employees.$inferSelect;
type LeaveType = typeof leaveTypes.$inferSelect;

export const getEmployee = async (id: string) => one(await db.select().from(employees).where(eq(employees.id, id)), "Employee");

/** Days that count: skips the site's weekend and company holidays, unless the policy counts every day. */
export async function countDays(e: Employee, type: LeaveType, from: string, to: string, halfDay = false) {
  if (to < from) fail("The last day is before the first day.");
  if (halfDay) return 0.5;
  if (type.countsHolidays) return eachDay(from, to).length;
  const [site] = await db.select().from(sites).where(eq(sites.id, e.siteId));
  const off = new Set((await db.select().from(holidays).where(and(gte(holidays.date, from), lte(holidays.date, to)))).map((h) => h.date));
  return eachDay(from, to).filter((d) => !site.weekend.includes(weekday(d)) && !off.has(d)).length;
}

export type Balance = { typeId: string; key: string; name: string; color: string; paid: boolean; entitled: number; used: number; pending: number; left: number };

export async function balances(employeeIds: string[], year = Number(today().slice(0, 4))): Promise<Map<string, Balance[]>> {
  const out = new Map<string, Balance[]>();
  if (!employeeIds.length) return out;
  const [types, people, siteRows, requests, extra] = await Promise.all([
    db.select().from(leaveTypes).where(eq(leaveTypes.active, true)).orderBy(asc(leaveTypes.name)),
    db.select().from(employees).where(inArray(employees.id, employeeIds)),
    db.select().from(sites),
    db.select().from(leaveRequests).where(and(inArray(leaveRequests.employeeId, employeeIds), inArray(leaveRequests.status, ["approved", "pending"]), gte(leaveRequests.from, `${year}-01-01`), lte(leaveRequests.from, `${year}-12-31`))),
    db.select().from(leaveAdjustments).where(and(inArray(leaveAdjustments.employeeId, employeeIds), eq(leaveAdjustments.year, year))),
  ]);
  const factory = new Set(siteRows.filter((s) => s.isFactory).map((s) => s.id));
  for (const e of people) {
    out.set(
      e.id,
      types
        .filter((t) => (t.gender === "any" || t.gender === e.gender) && serviceLength(e.joinedOn).total >= t.minServiceMonths)
        .map((t) => {
          const mine = requests.filter((r) => r.employeeId === e.id && r.typeId === t.id);
          const base = factory.has(e.siteId) ? (t.daysPerYearFactory ?? t.daysPerYear) : t.daysPerYear;
          // Someone who joins mid-year gets a proportional share of the yearly days.
          const share = e.joinedOn.startsWith(String(year)) && !t.countsHolidays ? (13 - Number(e.joinedOn.slice(5, 7))) / 12 : 1;
          const entitled = Math.round(base * share) + sum(extra.filter((x) => x.employeeId === e.id && x.typeId === t.id), (x) => x.days);
          const used = sum(mine.filter((r) => r.status === "approved"), (r) => r.days);
          const pending = sum(mine.filter((r) => r.status === "pending"), (r) => r.days);
          return { typeId: t.id, key: t.key, name: t.name, color: t.color, paid: t.paid, entitled, used, pending, left: entitled - used };
        }),
    );
  }
  return out;
}

/** Teammates in the same department who are already off on these days. */
export async function clashes(e: Employee, from: string, to: string) {
  return db
    .select({ employeeId: leaveRequests.employeeId, from: leaveRequests.from, to: leaveRequests.to, status: leaveRequests.status })
    .from(leaveRequests)
    .innerJoin(employees, eq(leaveRequests.employeeId, employees.id))
    .where(and(eq(employees.departmentId, e.departmentId), eq(employees.siteId, e.siteId), ne(employees.id, e.id), inArray(leaveRequests.status, ["approved", "pending"]), lte(leaveRequests.from, to), gte(leaveRequests.to, from)));
}

export type LeaveInput = { typeId: string; from: string; to: string; halfDay?: boolean; reason?: string };

export async function checkLeave(employeeId: string, input: LeaveInput) {
  const e = await getEmployee(employeeId);
  const type = one(await db.select().from(leaveTypes).where(eq(leaveTypes.id, input.typeId)), "Leave type");
  const days = await countDays(e, type, input.from, input.to, input.halfDay);
  const balance = (await balances([e.id], Number(input.from.slice(0, 4)))).get(e.id)?.find((b) => b.typeId === type.id);
  const own = await db.select().from(leaveRequests).where(and(eq(leaveRequests.employeeId, e.id), inArray(leaveRequests.status, ["approved", "pending"]), lte(leaveRequests.from, input.to), gte(leaveRequests.to, input.from)));
  const problems: string[] = [];
  if (!balance) problems.push(`${type.name} is not open to this person yet.`);
  if (!days) problems.push("These days are already weekends or holidays.");
  if (own.length) problems.push(`There is already a request for ${fmtShort(own[0].from)} to ${fmtShort(own[0].to)}.`);
  if (type.maxPerRequest && days > type.maxPerRequest) problems.push(`${type.name} allows at most ${type.maxPerRequest} days at a time.`);
  if (type.paid && balance && days > balance.left - balance.pending) problems.push(`Only ${balance.left - balance.pending} days of ${type.name} are left.`);
  return { employee: e, type, days, left: balance ? balance.left - balance.pending : 0, problems, clashes: await clashes(e, input.from, input.to) };
}

export async function requestLeave(employeeId: string, input: LeaveInput) {
  const c = await checkLeave(employeeId, input);
  if (c.problems.length) fail(c.problems.join(" "));
  const [row] = await db.insert(leaveRequests).values({ employeeId, typeId: input.typeId, from: input.from, to: input.to, halfDay: input.halfDay ?? false, reason: input.reason ?? "", days: c.days }).returning();
  const text = `${c.employee.name}: ${plural(c.days, "day")} of ${c.type.name}, ${fmtShort(input.from)} to ${fmtShort(input.to)}`;
  const rule = await autoApprove("leave", c.days, c.employee.grade);
  if (rule && c.type.paid && !c.clashes.length) {
    await db.update(leaveRequests).set({ status: "approved", autoApproved: true, decidedAt: new Date(), decisionNote: `Approved by rule: ${rule}` }).where(eq(leaveRequests.id, row.id));
    await notify([employeeId, c.employee.managerId ?? ""], { kind: "leave", title: "Time off approved automatically", body: text, href: "/time-off" });
    await emit("leave.approved", { employeeId, subject: text, type: c.type.key });
    return { ...row, status: "approved" as const, summary: `${text}. Approved by rule` };
  }
  await notify(c.employee.managerId, { kind: "leave", title: "Time off to approve", body: text, href: "/time-off?tab=approvals" });
  await emit("leave.requested", { employeeId, subject: text, type: c.type.key });
  return { ...row, summary: text };
}

export async function decideLeave(v: Viewer, id: string, approve: boolean, note = "") {
  const row = one(await db.select().from(leaveRequests).where(eq(leaveRequests.id, id)), "Request");
  // The status check in the update stops two approvers from deciding at the same moment.
  const [done] = await db.update(leaveRequests).set({ status: approve ? "approved" : "declined", decidedById: v.id, decidedAt: new Date(), decisionNote: note }).where(and(eq(leaveRequests.id, id), eq(leaveRequests.status, "pending"))).returning();
  if (!done) fail("This request already has a decision.", "CONFLICT");
  const e = await getEmployee(row.employeeId);
  const text = `${plural(row.days, "day")}, ${fmtShort(row.from)} to ${fmtShort(row.to)}`;
  await notify(row.employeeId, { kind: "leave", title: approve ? "Your time off is approved" : "Your time off was declined", body: note ? `${text}. ${note}` : text, href: "/time-off" });
  if (approve) await emit("leave.approved", { employeeId: e.id, subject: `${e.name}: ${text}` });
  return { id, summary: `${approve ? "Approved" : "Declined"} ${e.name}, ${text}` };
}

/** The name of the first active rule that covers this request, if any. */
export async function autoApprove(entity: "leave" | "expense" | "overtime" | "correction", amount: number, grade: "worker" | "staff") {
  const rules = await db.select().from(approvalRules).where(and(eq(approvalRules.entity, entity), eq(approvalRules.active, true), gte(approvalRules.limit, Math.ceil(amount))));
  const rule = rules.find((r) => r.grade === "any" || r.grade === grade);
  if (rule) await db.update(approvalRules).set({ runs: sql`${approvalRules.runs} + 1` }).where(eq(approvalRules.id, rule.id));
  return rule?.name;
}
export const probationEnd = (joined: string) => addDays(addMonths(joined, 6), -1);
