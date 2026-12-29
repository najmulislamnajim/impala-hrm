import { and, asc, desc, eq, gte, inArray, lt, lte, ne } from "drizzle-orm";
import { z } from "zod";
import { areas, attendanceDays, attendanceEvents, certTypes, corrections, db, employeeCerts, employees, holidays, leaveAdjustments, leaveRequests, leaveTypes, licences, overtimeRequests, placements, rotaEntries, shiftNeeds, shifts, sites, timesheetApprovals } from "@/db";
import { maternity, settlement } from "@/lib/bd-pay";
import { addDays, addMonths, eachDay, fmtDay, instant, monthEnd, monthStart, serviceLength, today, weekday, weekStart } from "@/lib/dates";
import { sum } from "@/lib/format";
import { emit } from "../automations";
import { notify } from "../notify";
import { assertDecider, assertVisible, has, inScope, visibleIds } from "../scope";
import { autoApprove, balances, checkLeave, decideLeave, getEmployee, requestLeave } from "../services/leave";
import { getSetting } from "../settings";
import { allow, authed, fail, one, router } from "../trpc";

const id = z.object({ id: z.uuid() });
const day = z.iso.date();
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time such as 09:00");
const text = z.string().trim().max(500);
const leaveInput = z.object({ typeId: z.uuid(), from: day, to: day, halfDay: z.boolean().default(false), reason: text.default("") });
const decide = z.object({ id: z.uuid(), approve: z.boolean(), note: text.default("") });

export const leaveRouter = router({
  types: authed.query(() => db.select().from(leaveTypes).orderBy(desc(leaveTypes.active), asc(leaveTypes.name))),
  balances: authed.input(z.object({ year: z.number().int().optional() })).query(async ({ ctx, input }) => {
    const ids = await visibleIds(ctx.viewer);
    const people = await db.select({ id: employees.id }).from(employees).where(and(ne(employees.status, "exited"), ids ? inArray(employees.id, ids) : undefined));
    return Object.fromEntries(await balances(people.map((p) => p.id), input.year));
  }),
  requests: authed.input(z.object({ from: day.optional(), to: day.optional() })).query(async ({ ctx, input }) => {
    const rows = await db.select().from(leaveRequests).where(and(await inScope(ctx.viewer, leaveRequests.employeeId), input.from ? gte(leaveRequests.to, input.from) : undefined, input.to ? lte(leaveRequests.from, input.to) : undefined)).orderBy(desc(leaveRequests.createdAt));
    const people = await db.select({ id: employees.id, departmentId: employees.departmentId, siteId: employees.siteId }).from(employees);
    const at = new Map(people.map((p) => [p.id, `${p.departmentId}:${p.siteId}`]));
    const live = rows.filter((r) => r.status === "approved" || r.status === "pending");
    return rows.map((r) => ({ ...r, clashes: r.status === "pending" ? live.filter((x) => x.employeeId !== r.employeeId && at.get(x.employeeId) === at.get(r.employeeId) && x.from <= r.to && x.to >= r.from).map((x) => ({ employeeId: x.employeeId, from: x.from, to: x.to })) : [] }));
  }),
  /** Approved time off for the whole department, without reasons. */
  calendar: authed.input(z.object({ from: day, to: day })).query(async ({ ctx, input }) => {
    const ids = await visibleIds(ctx.viewer);
    const rows = await db.select({ id: leaveRequests.id, employeeId: leaveRequests.employeeId, typeId: leaveRequests.typeId, from: leaveRequests.from, to: leaveRequests.to, status: leaveRequests.status, departmentId: employees.departmentId }).from(leaveRequests).innerJoin(employees, eq(leaveRequests.employeeId, employees.id)).where(and(inArray(leaveRequests.status, ["approved", "pending"]), ne(employees.status, "exited"), lte(leaveRequests.from, input.to), gte(leaveRequests.to, input.from)));
    // Colleagues see that someone is away, not the type of leave.
    return rows.filter((r) => !ids || ids.includes(r.employeeId) || (r.departmentId === ctx.viewer.departmentId && r.status === "approved")).map((r) => ({ ...r, typeId: !ids || ids.includes(r.employeeId) ? r.typeId : null }));
  }),
  check: authed.input(leaveInput.extend({ employeeId: z.uuid().optional() })).query(async ({ ctx, input: { employeeId, ...l } }) => {
    if (employeeId) await assertVisible(ctx.viewer, employeeId);
    const c = await checkLeave(employeeId ?? ctx.viewer.id, l);
    return { days: c.days, left: c.left, problems: c.problems, clashes: c.clashes };
  }),
  request: authed.input(leaveInput.extend({ employeeId: z.uuid().optional() })).mutation(async ({ ctx, input: { employeeId, ...l } }) => {
    if (employeeId && employeeId !== ctx.viewer.id) {
      if (!has(ctx.viewer, "leave.approve")) fail("You can only ask for your own time off.", "FORBIDDEN");
      await assertVisible(ctx.viewer, employeeId);
    }
    return requestLeave(employeeId ?? ctx.viewer.id, l);
  }),
  decide: authed.input(decide).mutation(async ({ ctx, input }) => {
    const r = one(await db.select().from(leaveRequests).where(eq(leaveRequests.id, input.id)), "Request");
    await assertDecider(ctx.viewer, r.employeeId, "leave.approve");
    return decideLeave(ctx.viewer, r.id, input.approve, input.note);
  }),
  cancel: authed.input(id).mutation(async ({ ctx, input }) => {
    const r = one(await db.select().from(leaveRequests).where(eq(leaveRequests.id, input.id)), "Request");
    if (r.employeeId !== ctx.viewer.id) fail("You can only cancel your own request.", "FORBIDDEN");
    if (r.status !== "pending" && !(r.status === "approved" && r.from > today())) fail("Time off that has started can't be cancelled. Ask HR.");
    await db.update(leaveRequests).set({ status: "cancelled" }).where(eq(leaveRequests.id, r.id));
    const e = await getEmployee(r.employeeId);
    await notify(e.managerId, { kind: "leave", title: `${e.name} cancelled time off`, body: `${fmtDay(r.from)} to ${fmtDay(r.to)}`, href: "/time-off" });
    return { id: r.id, summary: `Cancelled ${r.from} to ${r.to}` };
  }),
  saveType: allow("leave.manage").input(z.object({ id: z.uuid().optional(), name: text.min(2), color: z.string(), paid: z.boolean(), daysPerYear: z.number().int().min(0).max(366), daysPerYearFactory: z.number().int().min(0).max(366).nullish(), gender: z.enum(["any", "F", "M"]), minServiceMonths: z.number().int().min(0).max(120), maxPerRequest: z.number().int().min(1).max(366).nullish(), carryForward: z.number().int().min(0).max(120), countsHolidays: z.boolean(), policy: text.default(""), active: z.boolean().default(true) })).mutation(async ({ input: { id: tid, ...t } }) => {
    if (tid) await db.update(leaveTypes).set(t).where(eq(leaveTypes.id, tid));
    else await db.insert(leaveTypes).values({ ...t, key: `${t.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${Date.now().toString(36)}` });
    return { id: tid, summary: `Leave policy: ${t.name}, ${t.daysPerYear} days` };
  }),
  adjust: allow("leave.manage").input(z.object({ employeeId: z.uuid(), typeId: z.uuid(), days: z.number().min(-60).max(60), note: text.min(3, "Say why") })).mutation(async ({ input }) => {
    await db.insert(leaveAdjustments).values({ ...input, year: Number(today().slice(0, 4)) });
    return { id: input.employeeId, summary: `${input.days > 0 ? "+" : ""}${input.days} days for ${(await getEmployee(input.employeeId)).name}: ${input.note}` };
  }),
  holidays: authed.query(() => db.select().from(holidays).orderBy(asc(holidays.date))),
  saveHoliday: allow("leave.manage").input(z.object({ date: day, name: text.min(2), moon: z.boolean().default(false) })).mutation(async ({ input }) => {
    await db.insert(holidays).values(input).onConflictDoUpdate({ target: holidays.date, set: input });
    return { summary: `Holiday: ${input.name}, ${input.date}` };
  }),
  deleteHoliday: allow("leave.manage").input(id).mutation(async ({ input }) => {
    const [h] = await db.delete(holidays).where(eq(holidays.id, input.id)).returning();
    return { summary: `Removed the holiday ${h?.name ?? ""}` };
  }),
});

const distance = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return Math.round(12_742_000 * Math.asin(Math.sqrt(h)));
};
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
/** Minutes late against the person's shift, or the site's opening time when no shift is planned. */
async function lateness(e: typeof employees.$inferSelect, date: string, inAt: Date) {
  const [site] = await db.select().from(sites).where(eq(sites.id, e.siteId));
  const [entry] = await db.select({ start: shifts.start }).from(rotaEntries).innerJoin(shifts, eq(rotaEntries.shiftId, shifts.id)).where(and(eq(rotaEntries.employeeId, e.id), eq(rotaEntries.date, date)));
  const late = Math.round((inAt.getTime() - instant(date, entry?.start ?? site.startTime).getTime()) / 60_000);
  return { late: late > site.graceMin ? late : 0, site };
}
const worked = (a: Date | null, b: Date | null) => (a && b ? Math.max(0, Math.round((b.getTime() - a.getTime()) / 60_000)) : 0);
/** A shift may end after midnight, so an open day from yesterday still counts for 16 hours. */
async function openDay(employeeId: string) {
  const [row] = await db.select().from(attendanceDays).where(and(eq(attendanceDays.employeeId, employeeId), gte(attendanceDays.date, addDays(today(), -1)))).orderBy(desc(attendanceDays.date)).limit(1);
  if (!row?.inAt || row.outAt) return null;
  return row.date === today() || Date.now() - row.inAt.getTime() < 16 * 3_600_000 ? row : null;
}
const overtimeMinutes = (min: number) => Math.max(0, min - 9 * 60);

export const attendanceRouter = router({
  clock: authed.input(z.object({ lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional(), mobile: z.boolean().default(false) })).mutation(async ({ ctx, input }) => {
    const e = await getEmployee(ctx.viewer.id);
    const now = new Date();
    const open = await openDay(e.id);
    const [site] = await db.select().from(sites).where(eq(sites.id, e.siteId));
    const gap = input.lat !== undefined && input.lng !== undefined && site.lat !== null && site.lng !== null ? distance({ lat: input.lat, lng: input.lng }, { lat: site.lat, lng: site.lng }) : null;
    const onSite = gap === null ? null : gap <= site.radiusM;
    const where = gap === null ? "No location shared" : onSite ? `At ${site.name}` : `${gap >= 1000 ? `${(gap / 1000).toFixed(1)} km` : `${gap} m`} from ${site.name}`;
    if (open) {
      await db.update(attendanceDays).set({ outAt: now, workedMin: worked(open.inAt, now) }).where(eq(attendanceDays.id, open.id));
    } else {
      const { late } = await lateness(e, today(), now);
      const made = await db.insert(attendanceDays).values({ employeeId: e.id, date: today(), inAt: now, method: input.mobile ? "mobile" : "web", status: late ? "late" : "present", lateMin: late, onSite }).onConflictDoNothing().returning();
      if (!made.length) {
        const [row] = await db.select().from(attendanceDays).where(and(eq(attendanceDays.employeeId, e.id), eq(attendanceDays.date, today())));
        if (row.inAt) fail("You already finished today. Ask for a correction if that is wrong.");
        await db.update(attendanceDays).set({ inAt: now, status: late ? "late" : "present", lateMin: late, onSite, method: input.mobile ? "mobile" : "web" }).where(eq(attendanceDays.id, row.id));
      }
    }
    await db.insert(attendanceEvents).values({ employeeId: e.id, type: open ? "Clock out" : "Clock in", detail: where, lat: input.lat, lng: input.lng, distanceM: gap });
    return { id: e.id, state: open ? "out" : "in", summary: `${open ? "Clocked out" : "Clocked in"}. ${where}` };
  }),
  status: authed.query(async ({ ctx }) => {
    const open = await openDay(ctx.viewer.id);
    const [row] = await db.select().from(attendanceDays).where(and(eq(attendanceDays.employeeId, ctx.viewer.id), eq(attendanceDays.date, today())));
    return { working: Boolean(open), day: open ?? row ?? null };
  }),
  /** Who is in, late, away or missing on one day. */
  board: authed.input(z.object({ date: day })).query(async ({ ctx, input }) => {
    const ids = await visibleIds(ctx.viewer);
    const people = await db.select().from(employees).where(and(ne(employees.status, "exited"), lte(employees.joinedOn, input.date), ids ? inArray(employees.id, ids) : undefined)).orderBy(asc(employees.name));
    const all = people.map((p) => p.id);
    const [days, leave, rota, siteRows, hol] = await Promise.all([
      db.select().from(attendanceDays).where(and(eq(attendanceDays.date, input.date), inArray(attendanceDays.employeeId, all))),
      db.select({ employeeId: leaveRequests.employeeId, name: leaveTypes.name }).from(leaveRequests).innerJoin(leaveTypes, eq(leaveRequests.typeId, leaveTypes.id)).where(and(eq(leaveRequests.status, "approved"), inArray(leaveRequests.employeeId, all), lte(leaveRequests.from, input.date), gte(leaveRequests.to, input.date))),
      db.select().from(rotaEntries).where(and(eq(rotaEntries.date, input.date), inArray(rotaEntries.employeeId, all))),
      db.select().from(sites),
      db.select().from(holidays).where(eq(holidays.date, input.date)),
    ]);
    return people.map((p) => {
      const d = days.find((x) => x.employeeId === p.id);
      const l = leave.find((x) => x.employeeId === p.id);
      const r = rota.find((x) => x.employeeId === p.id);
      const off = r ? !r.shiftId : hol.length > 0 || siteRows.find((s) => s.id === p.siteId)!.weekend.includes(weekday(input.date));
      const state = d?.inAt ? (d.outAt ? "finished" : "working") : l ? "leave" : d?.status === "absent" ? "absent" : off ? "off" : "not_in";
      return { employeeId: p.id, state: state as "finished" | "working" | "leave" | "absent" | "off" | "not_in", late: d?.status === "late" ? d.lateMin : 0, lateReviewed: d?.lateReviewed ?? null, dayId: d?.id ?? null, inAt: d?.inAt ?? null, outAt: d?.outAt ?? null, workedMin: d?.workedMin ?? 0, method: d?.method ?? null, onSite: d?.onSite ?? null, leave: l?.name ?? null };
    });
  }),
  month: authed.input(z.object({ employeeId: z.uuid().optional(), month: z.string().regex(/^\d{4}-\d\d$/) })).query(async ({ ctx, input }) => {
    const who = input.employeeId ?? ctx.viewer.id;
    await assertVisible(ctx.viewer, who);
    const e = await getEmployee(who);
    const [from, to] = [monthStart(input.month), monthEnd(input.month)];
    const [days, leave, hol, [site], rota] = await Promise.all([
      db.select().from(attendanceDays).where(and(eq(attendanceDays.employeeId, who), gte(attendanceDays.date, from), lte(attendanceDays.date, to))),
      db.select({ from: leaveRequests.from, to: leaveRequests.to, name: leaveTypes.name }).from(leaveRequests).innerJoin(leaveTypes, eq(leaveRequests.typeId, leaveTypes.id)).where(and(eq(leaveRequests.employeeId, who), eq(leaveRequests.status, "approved"), lte(leaveRequests.from, to), gte(leaveRequests.to, from))),
      db.select().from(holidays).where(and(gte(holidays.date, from), lte(holidays.date, to))),
      db.select().from(sites).where(eq(sites.id, e.siteId)),
      db.select().from(rotaEntries).where(and(eq(rotaEntries.employeeId, who), gte(rotaEntries.date, from), lte(rotaEntries.date, to))),
    ]);
    const cells = eachDay(from, to).map((d) => {
      const a = days.find((x) => x.date === d);
      const l = leave.find((x) => x.from <= d && x.to >= d);
      const h = hol.find((x) => x.date === d);
      const r = rota.find((x) => x.date === d);
      const off = r ? !r.shiftId : site.weekend.includes(weekday(d));
      return { date: d, state: a?.inAt ? a.status : l ? "leave" : a?.status === "absent" ? "absent" : h ? "holiday" : off ? "off" : "none", note: l?.name ?? h?.name ?? "", inAt: a?.inAt ?? null, outAt: a?.outAt ?? null, workedMin: a?.workedMin ?? 0, lateMin: a?.lateMin ?? 0 };
    });
    return { cells, totals: { present: days.filter((d) => d.inAt).length, late: days.filter((d) => d.status === "late").length, absent: days.filter((d) => d.status === "absent").length, leave: cells.filter((c) => c.state === "leave").length, workedMin: sum(days, (d) => d.workedMin) } };
  }),
  log: authed.query(async ({ ctx }) => db.select().from(attendanceEvents).where(await inScope(ctx.viewer, attendanceEvents.employeeId)).orderBy(desc(attendanceEvents.at)).limit(200)),
  requests: authed.query(async ({ ctx }) => {
    const [c, o] = await Promise.all([db.select().from(corrections).where(await inScope(ctx.viewer, corrections.employeeId)).orderBy(desc(corrections.createdAt)), db.select().from(overtimeRequests).where(await inScope(ctx.viewer, overtimeRequests.employeeId)).orderBy(desc(overtimeRequests.createdAt))]);
    return { corrections: c, overtime: o, dailyLimit: (await getSetting("pay")).otDailyLimit };
  }),
  requestCorrection: authed.input(z.object({ date: day, inTime: clock.nullish(), outTime: clock.nullish(), reason: text.min(5, "Say what happened") }).refine((c) => c.inTime || c.outTime, "Give a clock-in or clock-out time")).mutation(async ({ ctx, input }) => {
    if (input.date > today()) fail("Choose a day that has passed.");
    const [row] = await db.insert(corrections).values({ ...input, employeeId: ctx.viewer.id }).returning();
    const e = await getEmployee(ctx.viewer.id);
    await notify(e.managerId, { kind: "attendance", title: "Attendance correction to approve", body: `${e.name}, ${fmtDay(input.date)}`, href: "/attendance?tab=requests" });
    return { id: row.id, summary: `Correction for ${input.date}` };
  }),
  decideCorrection: authed.input(decide).mutation(async ({ ctx, input }) => {
    const c = one(await db.select().from(corrections).where(eq(corrections.id, input.id)), "Request");
    await assertDecider(ctx.viewer, c.employeeId, "attendance.approve");
    const [done] = await db.update(corrections).set({ status: input.approve ? "approved" : "declined", decidedById: ctx.viewer.id, decidedAt: new Date(), decisionNote: input.note }).where(and(eq(corrections.id, c.id), eq(corrections.status, "pending"))).returning();
    if (!done) fail("This request already has a decision.", "CONFLICT");
    const e = await getEmployee(c.employeeId);
    if (input.approve) {
      const [old] = await db.select().from(attendanceDays).where(and(eq(attendanceDays.employeeId, c.employeeId), eq(attendanceDays.date, c.date)));
      const inAt = c.inTime ? instant(c.date, c.inTime) : (old?.inAt ?? null);
      // A finish time earlier than the start belongs to the next morning.
      const outAt = c.outTime ? instant(inAt && minutes(c.outTime) < minutes(c.inTime ?? "00:00") ? addDays(c.date, 1) : c.date, c.outTime) : (old?.outAt ?? null);
      const late = inAt ? (await lateness(e, c.date, inAt)).late : 0;
      const values = { inAt, outAt, workedMin: worked(inAt, outAt), status: late ? ("late" as const) : ("present" as const), lateMin: late, method: "correction" as const };
      await db.insert(attendanceDays).values({ employeeId: c.employeeId, date: c.date, ...values }).onConflictDoUpdate({ target: [attendanceDays.employeeId, attendanceDays.date], set: values });
      await db.insert(attendanceEvents).values({ employeeId: c.employeeId, type: "Correction", detail: `${c.date} fixed by ${ctx.viewer.name}` });
    }
    await notify(c.employeeId, { kind: "attendance", title: `Correction ${input.approve ? "approved" : "declined"}`, body: `${fmtDay(c.date)}. ${input.note}`, href: "/attendance" });
    return { id: c.id, summary: `${input.approve ? "Approved" : "Declined"} ${e.name}, ${c.date}` };
  }),
  requestOvertime: authed.input(z.object({ date: day, hours: z.number().min(0.5).max(12), reason: text.min(3) })).mutation(async ({ ctx, input }) => {
    const e = await getEmployee(ctx.viewer.id);
    if (e.grade !== "worker") fail("Overtime is paid to workers only. Talk to your manager about time off instead.");
    const { otDailyLimit } = await getSetting("pay");
    const same = await db.select().from(overtimeRequests).where(and(eq(overtimeRequests.employeeId, e.id), eq(overtimeRequests.date, input.date), inArray(overtimeRequests.status, ["pending", "approved"])));
    if (same.length) fail("You already asked for overtime on this day.");
    const over = input.hours > otDailyLimit;
    const rule = over ? undefined : await autoApprove("overtime", input.hours, e.grade);
    const [row] = await db.insert(overtimeRequests).values({ ...input, employeeId: e.id, ...(rule ? { status: "approved" as const, autoApproved: true, decidedAt: new Date(), decisionNote: `Approved by rule: ${rule}` } : {}) }).returning();
    if (!rule) await notify(e.managerId, { kind: "attendance", title: "Overtime to approve", body: `${e.name}, ${input.hours} h on ${fmtDay(input.date)}`, href: "/attendance?tab=requests" });
    if (over) await emit("overtime.over_limit", { subject: `${e.name}, ${input.hours} h`, employeeId: e.id });
    return { id: row.id, summary: `${input.hours} h on ${input.date}` };
  }),
  decideOvertime: authed.input(decide).mutation(async ({ ctx, input }) => {
    const o = one(await db.select().from(overtimeRequests).where(eq(overtimeRequests.id, input.id)), "Request");
    await assertDecider(ctx.viewer, o.employeeId, "attendance.approve");
    const [done] = await db.update(overtimeRequests).set({ status: input.approve ? "approved" : "declined", decidedById: ctx.viewer.id, decidedAt: new Date(), decisionNote: input.note }).where(and(eq(overtimeRequests.id, o.id), eq(overtimeRequests.status, "pending"))).returning();
    if (!done) fail("This request already has a decision.", "CONFLICT");
    await notify(o.employeeId, { kind: "attendance", title: `Overtime ${input.approve ? "approved" : "declined"}`, body: `${o.hours} h on ${fmtDay(o.date)}`, href: "/attendance" });
    return { id: o.id, summary: `${input.approve ? "Approved" : "Declined"} ${o.hours} h for ${(await getEmployee(o.employeeId)).name}` };
  }),
  reviewLate: authed.input(z.object({ id: z.uuid(), result: z.enum(["excused", "confirmed"]) })).mutation(async ({ ctx, input }) => {
    const d = one(await db.select().from(attendanceDays).where(eq(attendanceDays.id, input.id)), "Day");
    await assertDecider(ctx.viewer, d.employeeId, "attendance.approve");
    await db.update(attendanceDays).set({ lateReviewed: input.result, ...(input.result === "excused" ? { status: "present" as const } : {}) }).where(eq(attendanceDays.id, d.id));
    return { id: d.id, summary: `Late arrival ${input.result}, ${d.date}` };
  }),
  lateList: authed.query(async ({ ctx }) => db.select().from(attendanceDays).where(and(gte(attendanceDays.date, addDays(today(), -30)), gte(attendanceDays.lateMin, 1), await inScope(ctx.viewer, attendanceDays.employeeId))).orderBy(desc(attendanceDays.date))),

  /** Weekly timesheets, built from clock-in data and approved overtime. */
  timesheets: authed.input(z.object({ week: day })).query(async ({ ctx, input }) => {
    const from = weekStart(input.week);
    const to = addDays(from, 6);
    const ids = await visibleIds(ctx.viewer);
    const people = await db.select().from(employees).where(and(ne(employees.status, "exited"), ids ? inArray(employees.id, ids) : undefined)).orderBy(asc(employees.name));
    const all = people.map((p) => p.id);
    const [days, ot, done] = await Promise.all([
      db.select().from(attendanceDays).where(and(gte(attendanceDays.date, from), lte(attendanceDays.date, to), inArray(attendanceDays.employeeId, all))),
      db.select().from(overtimeRequests).where(and(eq(overtimeRequests.status, "approved"), gte(overtimeRequests.date, from), lte(overtimeRequests.date, to), inArray(overtimeRequests.employeeId, all))),
      db.select().from(timesheetApprovals).where(eq(timesheetApprovals.weekStart, from)),
    ]);
    return {
      from,
      days: eachDay(from, to),
      rows: people.map((p) => {
        const mine = days.filter((d) => d.employeeId === p.id);
        const min = eachDay(from, to).map((d) => mine.find((x) => x.date === d)?.workedMin ?? 0);
        return { employeeId: p.id, code: p.code, min, total: sum(min, (x) => x), overtime: sum(ot.filter((o) => o.employeeId === p.id), (o) => o.hours), beyond: sum(min, overtimeMinutes), approved: done.some((x) => x.employeeId === p.id) };
      }),
    };
  }),
  approveTimesheets: allow("attendance.approve").input(z.object({ week: day, employeeIds: z.array(z.uuid()).min(1) })).mutation(async ({ ctx, input }) => {
    const ids = await visibleIds(ctx.viewer);
    const ok = input.employeeIds.filter((x) => x !== ctx.viewer.id && (!ids || ids.includes(x)));
    if (!ok.length) fail("You can't approve your own timesheet.", "FORBIDDEN");
    await db.insert(timesheetApprovals).values(ok.map((employeeId) => ({ employeeId, weekStart: weekStart(input.week), approvedById: ctx.viewer.id }))).onConflictDoNothing();
    return { summary: `Approved ${ok.length} timesheets for the week of ${weekStart(input.week)}` };
  }),
});

/** Problems in one week's plan. */
function rotaIssues(people: (typeof employees.$inferSelect)[], entries: (typeof rotaEntries.$inferSelect)[], shiftRows: (typeof shifts.$inferSelect)[], needs: (typeof shiftNeeds.$inferSelect)[], leave: { employeeId: string; from: string; to: string }[], days: string[]) {
  const out: { level: "conflict" | "gap"; text: string; employeeId?: string; date?: string }[] = [];
  const shift = new Map(shiftRows.map((s) => [s.id, s]));
  for (const p of people) {
    const mine = days.map((d) => entries.find((e) => e.employeeId === p.id && e.date === d));
    if (!mine.some(Boolean)) continue;
    if (!mine.some((e) => !e?.shiftId)) out.push({ level: "conflict", text: `${p.name} has no weekly day off`, employeeId: p.id });
    days.forEach((d, i) => {
      const s = mine[i]?.shiftId ? shift.get(mine[i]!.shiftId!) : null;
      if (!s) return;
      if (leave.some((l) => l.employeeId === p.id && l.from <= d && l.to >= d)) out.push({ level: "conflict", text: `${p.name} is on leave but has a shift`, employeeId: p.id, date: d });
      const next = mine[i + 1]?.shiftId ? shift.get(mine[i + 1]!.shiftId!) : null;
      if (next) {
        const end = minutes(s.end) + (minutes(s.end) <= minutes(s.start) ? 1440 : 0);
        if (1440 + minutes(next.start) - end < 11 * 60) out.push({ level: "conflict", text: `${p.name} gets less than 11 hours of rest`, employeeId: p.id, date: d });
      }
      if (s.night && p.gender === "F") out.push({ level: "conflict", text: `${p.name}: a woman's night shift needs her written consent`, employeeId: p.id, date: d });
    });
  }
  const dept = new Map(people.map((p) => [p.id, p.departmentId]));
  for (const n of needs) {
    if (!people.some((p) => p.departmentId === n.departmentId)) continue;
    for (const d of days) {
      if (weekday(d) === 5) continue;
      const have = entries.filter((e) => e.date === d && e.shiftId === n.shiftId && dept.get(e.employeeId) === n.departmentId).length;
      if (have < n.need) out.push({ level: "gap", text: `${shift.get(n.shiftId)?.name} shift needs ${n.need - have} more|${n.departmentId}`, date: d });
    }
  }
  return out;
}

export const rotaRouter = router({
  week: authed.input(z.object({ week: day, siteId: z.string().default(""), departmentId: z.string().default("") })).query(async ({ ctx, input }) => {
    const from = weekStart(input.week);
    const days = eachDay(from, addDays(from, 6));
    const manage = has(ctx.viewer, "rota.manage");
    const ids = await visibleIds(ctx.viewer);
    const people = await db.select().from(employees).where(and(ne(employees.status, "exited"), ids ? inArray(employees.id, ids) : undefined, input.siteId ? eq(employees.siteId, input.siteId) : undefined, input.departmentId ? eq(employees.departmentId, input.departmentId) : undefined)).orderBy(asc(employees.name));
    const all = people.map((p) => p.id);
    const [entries, shiftRows, needs, leave] = await Promise.all([
      db.select().from(rotaEntries).where(and(gte(rotaEntries.date, days[0]), lte(rotaEntries.date, days[6]), inArray(rotaEntries.employeeId, all), manage ? undefined : eq(rotaEntries.published, true))),
      db.select().from(shifts).orderBy(asc(shifts.start)),
      db.select().from(shiftNeeds),
      db.select({ employeeId: leaveRequests.employeeId, from: leaveRequests.from, to: leaveRequests.to }).from(leaveRequests).where(and(eq(leaveRequests.status, "approved"), inArray(leaveRequests.employeeId, all), lte(leaveRequests.from, days[6]), gte(leaveRequests.to, days[0]))),
    ]);
    return { days, shifts: shiftRows, needs, people: people.map((p) => ({ id: p.id, departmentId: p.departmentId, siteId: p.siteId })), entries, leave, issues: manage ? rotaIssues(people, entries, shiftRows, needs, leave, days) : [], draft: entries.some((e) => !e.published) };
  }),
  set: allow("rota.manage").input(z.object({ employeeId: z.uuid(), date: day, shiftId: z.uuid().nullable(), clear: z.boolean().default(false) })).mutation(async ({ ctx, input }) => {
    await assertVisible(ctx.viewer, input.employeeId);
    const e = await getEmployee(input.employeeId);
    if (input.clear) await db.delete(rotaEntries).where(and(eq(rotaEntries.employeeId, e.id), eq(rotaEntries.date, input.date)));
    else await db.insert(rotaEntries).values({ employeeId: e.id, date: input.date, shiftId: input.shiftId, siteId: e.siteId }).onConflictDoUpdate({ target: [rotaEntries.employeeId, rotaEntries.date], set: { shiftId: input.shiftId, published: false } });
    return { id: e.id, summary: `Shift for ${e.name} on ${input.date}` };
  }),
  copyWeek: allow("rota.manage").input(z.object({ week: day })).mutation(async ({ ctx, input }) => {
    const from = weekStart(input.week);
    const rows = await db.select().from(rotaEntries).where(and(gte(rotaEntries.date, addDays(from, -7)), lt(rotaEntries.date, from), await inScope(ctx.viewer, rotaEntries.employeeId)));
    if (!rows.length) fail("Last week has no plan to copy.");
    const made = await db.insert(rotaEntries).values(rows.map((r) => ({ employeeId: r.employeeId, date: addDays(r.date, 7), shiftId: r.shiftId, siteId: r.siteId }))).onConflictDoNothing().returning();
    return { summary: `Copied ${made.length} shifts to the week of ${from}` };
  }),
  publish: allow("rota.manage").input(z.object({ week: day })).mutation(async ({ ctx, input }) => {
    const from = weekStart(input.week);
    const rows = await db.update(rotaEntries).set({ published: true }).where(and(gte(rotaEntries.date, from), lte(rotaEntries.date, addDays(from, 6)), eq(rotaEntries.published, false), await inScope(ctx.viewer, rotaEntries.employeeId))).returning();
    await notify(rows.map((r) => r.employeeId), { kind: "rota", title: "Your shifts are published", body: `Week of ${fmtDay(from)}`, href: "/rotas" });
    return { summary: `Published ${rows.length} shifts for the week of ${from}` };
  }),
  saveShift: allow("rota.manage").input(z.object({ id: z.uuid().optional(), name: text.min(2), code: z.string().trim().min(1).max(3), start: clock, end: clock, color: z.string(), night: z.boolean().default(false) })).mutation(async ({ input: { id: sid, ...s } }) => {
    if (sid) await db.update(shifts).set(s).where(eq(shifts.id, sid));
    else await db.insert(shifts).values(s);
    return { id: sid, summary: `Shift ${s.name}, ${s.start} to ${s.end}` };
  }),
  setNeed: allow("rota.manage").input(z.object({ departmentId: z.uuid(), shiftId: z.uuid(), need: z.number().int().min(0).max(500) })).mutation(async ({ input }) => {
    if (input.need) await db.insert(shiftNeeds).values(input).onConflictDoUpdate({ target: [shiftNeeds.departmentId, shiftNeeds.shiftId], set: { need: input.need } });
    else await db.delete(shiftNeeds).where(and(eq(shiftNeeds.departmentId, input.departmentId), eq(shiftNeeds.shiftId, input.shiftId)));
    return { summary: `Shift cover set to ${input.need}` };
  }),
});

export const productionRouter = router({
  overview: allow("rota.manage", "compliance.manage").query(async ({ ctx }) => {
    const ids = await visibleIds(ctx.viewer);
    const [a, types, certs, placed, people] = await Promise.all([db.select().from(areas).orderBy(asc(areas.name)), db.select().from(certTypes).orderBy(asc(certTypes.name)), db.select().from(employeeCerts), db.select().from(placements), db.select().from(employees).where(and(ne(employees.status, "exited"), eq(employees.grade, "worker"), ids ? inArray(employees.id, ids) : undefined)).orderBy(asc(employees.name))]);
    const day0 = today();
    const missing = (employeeId: string, keys: string[]) => keys.filter((k) => !certs.some((c) => c.employeeId === employeeId && c.certKey === k && c.expiresOn >= day0));
    const siteIds = new Set(people.map((p) => p.siteId));
    return {
      certTypes: types,
      areas: a.filter((x) => !ids || siteIds.has(x.siteId)).map((x) => {
        const here = placed.filter((p) => p.areaId === x.id).map((p) => ({ employeeId: p.employeeId, missing: missing(p.employeeId, x.certKeys) }));
        const ready = here.filter((h) => !h.missing.length).length;
        return { ...x, placed: here, ready, ok: ready >= x.need, candidates: people.filter((p) => p.siteId === x.siteId && !here.some((h) => h.employeeId === p.id)).map((p) => ({ employeeId: p.id, missing: missing(p.id, x.certKeys) })) };
      }),
      people: people.map((p) => ({ employeeId: p.id, certs: certs.filter((c) => c.employeeId === p.id) })),
    };
  }),
  place: allow("rota.manage").input(z.object({ areaId: z.uuid(), employeeId: z.uuid(), remove: z.boolean().default(false) })).mutation(async ({ ctx, input }) => {
    await assertVisible(ctx.viewer, input.employeeId);
    const a = one(await db.select().from(areas).where(eq(areas.id, input.areaId)), "Area");
    const e = await getEmployee(input.employeeId);
    if (input.remove) await db.delete(placements).where(and(eq(placements.areaId, a.id), eq(placements.employeeId, e.id)));
    else {
      const held = await db.select().from(employeeCerts).where(and(eq(employeeCerts.employeeId, e.id), gte(employeeCerts.expiresOn, today())));
      const lack = a.certKeys.filter((k) => !held.some((c) => c.certKey === k));
      if (lack.length) fail(`${e.name} can't work here yet. Missing or expired: ${lack.join(", ")}.`);
      await db.delete(placements).where(eq(placements.employeeId, e.id));
      await db.insert(placements).values({ areaId: a.id, employeeId: e.id });
    }
    return { id: a.id, summary: `${input.remove ? "Removed" : "Placed"} ${e.name}: ${a.name}` };
  }),
  renew: allow("rota.manage", "compliance.manage").input(z.object({ employeeId: z.uuid(), certKey: z.string(), from: day })).mutation(async ({ ctx, input }) => {
    await assertVisible(ctx.viewer, input.employeeId);
    const t = one(await db.select().from(certTypes).where(eq(certTypes.key, input.certKey)), "Certificate");
    const expiresOn = addMonths(input.from, t.months);
    await db.insert(employeeCerts).values({ employeeId: input.employeeId, certKey: t.key, expiresOn }).onConflictDoUpdate({ target: [employeeCerts.employeeId, employeeCerts.certKey], set: { expiresOn, renewedAt: new Date() } });
    return { id: input.employeeId, summary: `${t.name} renewed for ${(await getEmployee(input.employeeId)).name} until ${expiresOn}` };
  }),
});

export const complianceRouter = router({
  overview: allow("compliance.manage").query(async () => {
    const day0 = today();
    const [people, lic, days, ot, certs, bal, pay] = await Promise.all([
      db.select().from(employees).where(ne(employees.status, "exited")),
      db.select().from(licences).orderBy(asc(licences.expiresOn)),
      db.select().from(rotaEntries).where(and(gte(rotaEntries.date, weekStart(day0)), lte(rotaEntries.date, addDays(weekStart(day0), 6)))),
      db.select().from(overtimeRequests).where(and(eq(overtimeRequests.status, "approved"), gte(overtimeRequests.date, addDays(day0, -30)))),
      db.select().from(employeeCerts).where(lt(employeeCerts.expiresOn, day0)),
      db.select().from(leaveTypes),
      getSetting("pay"),
    ]);
    const planned = [...new Set(days.map((d) => d.employeeId))];
    const noOff = planned.filter((p) => { const mine = days.filter((d) => d.employeeId === p); return mine.length === 7 && mine.every((d) => d.shiftId); });
    const long = ot.filter((o) => o.hours > pay.otDailyLimit);
    const type = (k: string) => bal.find((t) => t.key === k);
    const probation = people.filter((p) => p.status === "probation" && p.probationEndsOn && p.probationEndsOn < day0);
    const check = (title: string, rule: string, bad: string[], good: string) => ({ title, rule, ok: !bad.length, detail: bad.length ? bad.join(", ") : good });
    const name = (x: string) => people.find((p) => p.id === x)?.name ?? "";
    return {
      licences: lic,
      checks: [
        check("Weekly day off", "Everyone gets one full day off each week.", noOff.map(name), "Everyone on the current rota has a day off."),
        check("Daily overtime limit", `Overtime stays within ${pay.otDailyLimit} hours a day.`, long.map((o) => `${name(o.employeeId)}, ${o.hours} h on ${fmtDay(o.date)}`), "No approved overtime went over the limit in the last 30 days."),
        check("Probation decisions", "Probation is confirmed or ended on time.", probation.map((p) => p.name), "No probation is past its end date."),
        check("Sick leave", "At least 14 paid days a year.", (type("sick")?.daysPerYear ?? 0) >= 14 ? [] : ["The sick leave policy gives fewer than 14 days"], "The policy gives 14 or more days."),
        check("Casual leave", "At least 10 paid days a year.", (type("casual")?.daysPerYear ?? 0) >= 10 ? [] : ["The casual leave policy gives fewer than 10 days"], "The policy gives 10 or more days."),
        check("Licences", "Every licence is in date.", lic.filter((l) => l.expiresOn < day0).map((l) => l.name), "All licences are in date."),
        check("Production certificates", "Operators hold valid certificates.", [...new Set(certs.map((c) => name(c.employeeId)))].filter(Boolean), "No operator has an expired certificate."),
      ],
    };
  }),
  settlement: allow("compliance.manage").input(z.object({ employeeId: z.uuid(), end: day, kind: z.enum(["resign", "retrench"]) })).query(async ({ input }) => {
    const e = await getEmployee(input.employeeId);
    const earned = (await balances([e.id], Number(input.end.slice(0, 4)))).get(e.id)?.find((b) => b.key === "earned");
    return { ...settlement(e, input.end, input.kind, Math.max(0, earned?.left ?? 0), await getSetting("pay")), earnedLeft: Math.max(0, earned?.left ?? 0) };
  }),
  maternity: allow("compliance.manage").input(z.object({ employeeId: z.uuid(), due: day })).query(async ({ input }) => {
    const e = await getEmployee(input.employeeId);
    if (e.gender !== "F") fail("Choose a woman employee.");
    return { ...maternity(e.gross, input.due), eligible: serviceLength(e.joinedOn, input.due).total >= 6 };
  }),
  saveLicence: allow("compliance.manage").input(z.object({ id: z.uuid().optional(), name: text.min(2), siteId: z.uuid().nullish(), expiresOn: day, note: text.default("") })).mutation(async ({ input: { id: lid, ...l } }) => {
    if (lid) await db.update(licences).set(l).where(eq(licences.id, lid));
    else await db.insert(licences).values(l);
    return { id: lid, summary: `${l.name}, valid until ${l.expiresOn}` };
  }),
});
