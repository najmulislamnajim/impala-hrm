import { and, asc, desc, eq, ne, or } from "drizzle-orm";
import { z } from "zod";
import { appAccess, apps, companies, db, devices, documents, employeeEvents, employees, goals, meetings, reviews, users } from "@/db";
import { profitShare, sharesProfit, structure, yearlyTax } from "@/lib/bd-pay";
import { addDays, fmtDay, today } from "@/lib/dates";
import { taka } from "@/lib/format";
import { emit } from "../automations";
import { notify } from "../notify";
import { assertVisible, has, visibleIds } from "../scope";
import { balances, getEmployee, probationEnd } from "../services/leave";
import { addEmployee, assertOpen, assertPlace, logCareer, nextCode, sendLetter } from "../services/people";
import { getSetting } from "../settings";
import { allow, authed, fail, router } from "../trpc";

const day = z.iso.date();
const text = z.string().trim().max(400);
export const personInput = z.object({
  name: text.min(2), nameBn: text.default(""), gender: z.enum(["F", "M", "O"]), companyId: z.uuid(), departmentId: z.uuid(), siteId: z.uuid(), title: text.min(2), managerId: z.uuid().nullish(), joinedOn: day,
  grade: z.enum(["worker", "staff"]), seniority: z.enum(["junior", "mid", "senior", "lead"]), employmentType: z.enum(["permanent", "contract", "hourly"]), gross: z.number().int().min(0).max(5_000_000), hourlyRate: z.number().int().min(0).max(20_000).default(0),
  payMethod: z.enum(["bank", "bkash", "nagad"]), payAccount: text.default(""), email: z.union([z.email(), z.literal("")]).default(""), phone: text.default(""), dob: day.nullish(), blood: text.default(""), nid: text.default(""), tin: text.default(""), pf: z.boolean().default(false), taxInvestment: z.number().int().min(0).default(0),
  skills: z.array(text).default([]), languages: z.array(text).default([]),
});
/** Fields people may change on their own record. */
const selfInput = z.object({ phone: text, address: text, emergencyName: text, emergencyPhone: text, bio: text, blood: text, skills: z.array(text).max(30), languages: z.array(text).max(15), interests: z.array(text).max(30), dob: day.nullish() }).partial();

export const peopleRouter = router({
  list: authed.query(async ({ ctx }) => {
    const ids = await visibleIds(ctx.viewer);
    const money = has(ctx.viewer, "people.salary");
    const rows = await db.select().from(employees).orderBy(asc(employees.name));
    // Everyone can search the directory. Contact and pay details stay with those who may open the record.
    return rows.map((e) => {
      const open = !ids || ids.includes(e.id);
      return { id: e.id, code: e.code, name: e.name, gender: e.gender, title: e.title, companyId: e.companyId, departmentId: e.departmentId, siteId: e.siteId, managerId: e.managerId, joinedOn: e.joinedOn, status: e.status, grade: e.grade, seniority: e.seniority, employmentType: e.employmentType, skills: e.skills, interests: e.interests, languages: e.languages, email: e.email, phone: open ? e.phone : "", gross: money && open ? e.gross : null, payMethod: money && open ? e.payMethod : null, open };
    });
  }),
  get: authed.input(z.object({ id: z.uuid() })).query(async ({ ctx, input }) => {
    const v = ctx.viewer;
    const e = await getEmployee(input.id);
    const ids = await visibleIds(v);
    const open = !ids || ids.includes(e.id);
    const self = e.id === v.id;
    const basic = { id: e.id, code: e.code, name: e.name, nameBn: e.nameBn, title: e.title, titleBn: e.titleBn, companyId: e.companyId, departmentId: e.departmentId, siteId: e.siteId, managerId: e.managerId, status: e.status, joinedOn: e.joinedOn, email: e.email, skills: e.skills, languages: e.languages, interests: e.interests, bio: e.bio, seniority: e.seniority, grade: e.grade, gender: e.gender, employmentType: e.employmentType };
    if (!open) return { basic, detail: null, pay: null };
    const [history, docs, gear, access, theirGoals, theirReviews, meets, bal, login] = await Promise.all([
      db.select().from(employeeEvents).where(eq(employeeEvents.employeeId, e.id)).orderBy(desc(employeeEvents.date)),
      self || has(v, "documents.manage") ? db.select().from(documents).where(eq(documents.employeeId, e.id)).orderBy(desc(documents.updatedAt)) : [],
      db.select().from(devices).where(eq(devices.employeeId, e.id)),
      db.select({ id: appAccess.id, name: apps.name, status: appAccess.status }).from(appAccess).innerJoin(apps, eq(appAccess.appId, apps.id)).where(eq(appAccess.employeeId, e.id)),
      db.select().from(goals).where(eq(goals.ownerId, e.id)).orderBy(desc(goals.createdAt)),
      db.select().from(reviews).where(and(eq(reviews.employeeId, e.id), eq(reviews.status, "completed"))).orderBy(desc(reviews.completedAt)),
      db.select().from(meetings).orderBy(desc(meetings.startsAt)).then((r) => r.filter((m) => [m.hostId, ...m.participantIds].includes(e.id) && [m.hostId, ...m.participantIds].includes(v.id)).slice(0, 8)),
      balances([e.id]).then((m) => m.get(e.id) ?? []),
      db.select({ roleId: users.roleId, active: users.active, lastLoginAt: users.lastLoginAt, hasPassword: users.passwordHash }).from(users).where(eq(users.employeeId, e.id)),
    ]);
    const showPay = self || has(v, "people.salary");
    const [payRates, taxRates] = await Promise.all([getSetting("pay"), getSetting("tax")]);
    return {
      basic,
      detail: { phone: e.phone, dob: e.dob, blood: e.blood, address: e.address, emergencyName: e.emergencyName, emergencyPhone: e.emergencyPhone, probationEndsOn: e.probationEndsOn, exitOn: e.exitOn, exitReason: e.exitReason, nid: showPay ? e.nid : "", history: history.filter((h) => showPay || h.type !== "increment"), docs, gear, apps: access, goals: theirGoals, reviews: theirReviews, meetings: meets, balances: bal, login: has(v, "admin.roles") && login[0] ? { ...login[0], hasPassword: Boolean(login[0].hasPassword) } : null },
      pay: showPay ? { gross: e.gross, hourlyRate: e.hourlyRate, payMethod: e.payMethod, payAccount: e.payAccount, tin: e.tin, pf: e.pf, taxInvestment: e.taxInvestment, structure: structure(e.gross, payRates), tax: yearlyTax(e, payRates, taxRates) } : null,
    };
  }),
  create: allow("people.manage").input(personInput).mutation(async ({ ctx, input }) => {
    const onProbation = input.joinedOn > addDays(today(), -180);
    const e = await addEmployee({ ...input, code: await nextCode(), status: onProbation ? "probation" : "active", probationEndsOn: onProbation ? probationEnd(input.joinedOn) : null }, ctx.viewer.id);
    await emit("employee.joined", { subject: e.name, employeeId: e.id, startOn: e.joinedOn, seniority: e.seniority, grade: e.grade });
    return { id: e.id, summary: `Added ${e.name} as ${e.title}` };
  }),
  update: allow("people.manage").input(personInput.partial().extend({ id: z.uuid() })).mutation(async ({ ctx, input: { id, ...patch } }) => {
    const before = await getEmployee(id);
    if (!has(ctx.viewer, "people.salary")) for (const k of ["gross", "hourlyRate", "payMethod", "payAccount", "tin", "nid", "pf", "taxInvestment"] as const) delete patch[k];
    if (patch.companyId && patch.companyId !== before.companyId) fail("Use Transfer to move someone to another company.");
    if (patch.managerId) await assertNoLoop(id, patch.managerId);
    // Only a changed place is checked, so an older record can still be edited.
    await assertPlace(before.companyId, patch.departmentId !== before.departmentId ? patch.departmentId : undefined, patch.siteId !== before.siteId ? patch.siteId : undefined);
    const [e] = await db.update(employees).set(patch).where(eq(employees.id, id)).returning();
    if (e.gross !== before.gross) {
      await logCareer(id, "increment", `Salary changed from ${taka(before.gross)} to ${taka(e.gross)}`, "", ctx.viewer.id);
      await emit("salary.changed", { subject: e.name, employeeId: id });
    }
    if (e.title !== before.title) await logCareer(id, "promotion", `${before.title} to ${e.title}`, "", ctx.viewer.id);
    const changed = Object.keys(patch).filter((k) => JSON.stringify(before[k as keyof typeof before]) !== JSON.stringify(e[k as keyof typeof e]));
    return { id, summary: `Updated ${e.name}: ${changed.join(", ") || "no changes"}` };
  }),
  updateSelf: authed.input(selfInput).mutation(async ({ ctx, input }) => {
    await db.update(employees).set(input).where(eq(employees.id, ctx.viewer.id));
    return { id: ctx.viewer.id, summary: `Updated their profile: ${Object.keys(input).join(", ")}` };
  }),
  confirm: allow("people.manage", "performance.team").input(z.object({ id: z.uuid() })).mutation(async ({ ctx, input }) => {
    await assertVisible(ctx.viewer, input.id);
    const e = await getEmployee(input.id);
    if (e.status !== "probation" || e.id === ctx.viewer.id) fail("This person is not on probation.");
    await db.update(employees).set({ status: "active", probationEndsOn: null }).where(eq(employees.id, e.id));
    await logCareer(e.id, "confirmed", "Confirmed after probation", "", ctx.viewer.id);
    await notify(e.id, { title: "Your job is confirmed", body: "Congratulations on finishing your probation.", href: `/people/${e.id}` });
    return { id: e.id, summary: `Confirmed ${e.name}` };
  }),
  transfer: allow("people.transfer").input(z.object({ id: z.uuid(), companyId: z.uuid(), siteId: z.uuid(), departmentId: z.uuid(), managerId: z.uuid(), title: text.min(2), on: day, letter: z.boolean().default(true) })).mutation(async ({ ctx, input }) => {
    const e = await getEmployee(input.id);
    if (e.companyId === input.companyId) fail("Choose a different company.");
    await assertNoLoop(e.id, input.managerId);
    await assertOpen(input.companyId);
    await assertPlace(input.companyId, input.departmentId, input.siteId);
    const rows = await db.select().from(companies).where(or(eq(companies.id, e.companyId), eq(companies.id, input.companyId)));
    const [from, to] = [rows.find((c) => c.id === e.companyId)!, rows.find((c) => c.id === input.companyId)!];
    // Service years, leave and provident fund follow the person because the record itself does not change.
    await db.update(employees).set({ companyId: input.companyId, siteId: input.siteId, departmentId: input.departmentId, managerId: input.managerId, title: input.title }).where(eq(employees.id, e.id));
    await logCareer(e.id, "transfer", `${from.name} to ${to.name}`, `Service since ${fmtDay(e.joinedOn)}, leave and provident fund carried over`, ctx.viewer.id, input.on);
    if (input.letter) await sendLetter("Transfer letter", e.id, ctx.viewer.id, { from_company: from.name, to_company: to.name, transfer_date: fmtDay(input.on) });
    return { id: e.id, summary: `Moved ${e.name} from ${from.short} to ${to.short}` };
  }),
  startExit: allow("onboarding.manage").input(z.object({ id: z.uuid(), exitOn: day, reason: text.min(2) })).mutation(async ({ ctx, input }) => {
    const e = await getEmployee(input.id);
    if (e.id === ctx.viewer.id) fail("Someone else in HR has to process your own exit.", "FORBIDDEN");
    if (e.status === "exited") fail("This person has already left.");
    await db.update(employees).set({ exitOn: input.exitOn, exitReason: input.reason }).where(eq(employees.id, e.id));
    await logCareer(e.id, "exit", `Last working day ${fmtDay(input.exitOn)}`, input.reason, ctx.viewer.id);
    await emit("employee.exiting", { subject: e.name, employeeId: e.id, startOn: today(), exitOn: input.exitOn });
    return { id: e.id, summary: `Exit for ${e.name} on ${input.exitOn}` };
  }),
  finishExit: allow("onboarding.manage").input(z.object({ id: z.uuid() })).mutation(async ({ ctx, input }) => {
    const e = await getEmployee(input.id);
    if (!e.exitOn || e.id === ctx.viewer.id) return fail("Set an exit date first.");
    const [{ length: reports }] = [await db.select({ id: employees.id }).from(employees).where(and(eq(employees.managerId, e.id), ne(employees.status, "exited")))];
    if (reports) fail(`${reports} people still report to ${e.name}. Give them a new manager first.`);
    await db.transaction(async (tx) => {
      await tx.update(employees).set({ status: "exited" }).where(eq(employees.id, e.id));
      await tx.update(users).set({ active: false }).where(eq(users.employeeId, e.id));
      await tx.update(appAccess).set({ status: "revoked" }).where(eq(appAccess.employeeId, e.id));
    });
    return { id: e.id, summary: `${e.name} has left. Login and apps are closed` };
  }),
  /** Yearly profit split for the group page. */
  companyStats: allow("reports.view", "people.manage", "companies.manage", "admin.settings").query(async ({ ctx }) => {
    const [cos, people] = await Promise.all([db.select().from(companies).orderBy(asc(companies.name)), db.select().from(employees).where(ne(employees.status, "exited"))]);
    const money = has(ctx.viewer, "people.salary");
    const byId = new Map(people.map((p) => [p.id, p]));
    return {
      companies: cos.map((c) => {
        const mine = people.filter((p) => p.companyId === c.id);
        const members = mine.filter((p) => sharesProfit(p, today())).length;
        return { id: c.id, name: c.name, short: c.short, work: c.work, color: c.color, address: c.address, closed: c.closed, people: mine.length, women: mine.filter((p) => p.gender === "F").length, monthly: money ? mine.reduce((a, p) => a + p.gross, 0) : null, netProfit: money ? c.netProfit : null, share: money ? { members, ...profitShare(c.netProfit, members) } : null };
      }),
      crossCompany: people.filter((p) => p.managerId && byId.get(p.managerId)?.companyId !== p.companyId).map((p) => ({ employeeId: p.id, managerId: p.managerId!, companyId: p.companyId })),
    };
  }),
});

/** Refuses a manager who already reports, directly or not, to this person. */
async function assertNoLoop(id: string, managerId: string) {
  let at: string | null = managerId;
  for (let i = 0; at && i < 30; i++) {
    if (at === id) fail("This would make a loop in the reporting line.");
    at = (await getEmployee(at)).managerId;
  }
}
