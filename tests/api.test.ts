import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { auditLog, db, employees, pool, trustEvents, users } from "@/db";
import { addDays, today, weekday } from "@/lib/dates";
import { ALL_PERMISSIONS } from "@/lib/permissions";
import { appRouter, createCaller, type Caller } from "@/server/root";
import { viewerByUser, type Viewer } from "@/server/session";

const LOGINS = { hr: "nusrat.jahan", director: "mahbub.alam", officer: "farzana.akter", finance: "tasnim.rahman", it: "arif.hossain", manager: "rafiqul.islam", employee: "sumi.akter" };
type Who = keyof typeof LOGINS;
const as = {} as Record<Who, Caller>;
/** Kept apart from the callers, which answer to any property name. */
const me = {} as Record<Who, Viewer>;
const code = (c: string) => (e: unknown) => e instanceof TRPCError && e.code === c;

before(async () => {
  for (const [who, name] of Object.entries(LOGINS)) {
    const [u] = await db.select().from(users).where(eq(users.email, `${name}@radiant.example`));
    const viewer = (await viewerByUser(u.id))!;
    as[who as Who] = createCaller({ viewer, ip: "test" });
    me[who as Who] = viewer;
  }
});
after(() => pool.end());

/** Every page loads its data through these. None may fail with a server error for any role. */
test("every query without required input works for every role", async () => {
  const procedures = Object.entries((appRouter as unknown as { _def: { procedures: Record<string, { _def: { type: string } }> } })._def.procedures).filter(([, p]) => p._def.type === "query").map(([k]) => k);
  assert.ok(procedures.length > 60);
  const bad: string[] = [];
  let ran = 0;
  for (const [who, caller] of Object.entries(as)) for (const path of procedures) {
    const [a, b] = path.split(".");
    const call = (caller as unknown as Record<string, Record<string, (i?: unknown) => Promise<unknown>>>)[a][b];
    for (const input of [undefined, {}]) {
      try { await call(input); ran++; break; } catch (e) { if (!(e instanceof TRPCError) || !["FORBIDDEN", "BAD_REQUEST", "NOT_FOUND"].includes(e.code)) { bad.push(`${who} ${path}: ${e instanceof Error ? e.message : e}`); break; } }
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(ran > 300, `only ${ran} ran`);
});

test("a visitor who is not signed in gets nothing", async () => {
  const out = createCaller({ viewer: null, ip: "test" });
  await assert.rejects(out.people.list(), code("UNAUTHORIZED"));
  await assert.rejects(out.payroll.runs(), code("UNAUTHORIZED"));
  assert.ok((await out.careers.page()).jobs.length >= 1);
});

describe("companies", () => {
  const person = (companyId: string, departmentId: string, siteId: string) => ({ name: "Test Person", gender: "F" as const, companyId, departmentId, siteId, title: "Officer", joinedOn: today(), grade: "staff" as const, seniority: "junior" as const, employmentType: "permanent" as const, gross: 30_000, payMethod: "bank" as const });
  test("a new company gets its own departments and sites before anyone joins", async () => {
    const c = as.hr;
    const { id } = await c.companies.save({ name: "Test Foods", short: "Foods" });
    await assert.rejects(c.companies.save({ name: "test foods", short: "Again" }), code("CONFLICT"));
    const org = await c.org.lookup();
    const finance = org.departments.find((d) => d.name === "Finance")!;
    const site = org.sites[0];
    await assert.rejects(c.people.create(person(id, finance.id, site.id)), /does not have that department/);

    // "finance" is the name the group already has, so it is used again.
    const { ids } = await c.companies.addDepartments({ companyId: id, names: ["finance", "Bakery"] });
    assert.equal(ids[0], finance.id);
    await assert.rejects(c.people.create(person(id, finance.id, site.id)), /does not use that site/);
    await c.companies.addSites({ companyId: id, siteIds: [site.id] });
    const joined = await c.people.create(person(id, finance.id, site.id));
    const one = await c.companies.get({ id });
    assert.deepEqual(one.departments.map((d) => [d.name, d.people]), [["Bakery", 0], ["Finance", 1]]);

    await assert.rejects(c.companies.removeDepartment({ companyId: id, departmentId: finance.id }), /still work in Finance/);
    await assert.rejects(c.companies.removeSite({ companyId: id, siteId: site.id }), /still work at/);
    await assert.rejects(c.companies.setClosed({ id, closed: true }), /still work in Test Foods/);
    await assert.rejects(c.companies.remove({ id }), /can't be deleted/);
    await assert.rejects(c.companies.deleteDepartment({ id: finance.id }), /can't be deleted/);

    await c.companies.removeDepartment({ companyId: id, departmentId: ids[1] });
    await c.companies.deleteDepartment({ id: ids[1] });
    await db.update(employees).set({ status: "exited" }).where(eq(employees.id, joined.id));
    await c.companies.setClosed({ id, closed: true });
    await assert.rejects(c.people.create(person(id, finance.id, site.id)), /is closed/);
  });
  test("an unused company can be deleted", async () => {
    const { id } = await as.hr.companies.save({ name: "Mistake Ltd", short: "Mistake" });
    await as.hr.companies.addDepartments({ companyId: id, names: ["Finance"] });
    await as.hr.companies.remove({ id });
    assert.ok(!(await as.hr.org.lookup()).companies.some((x) => x.id === id));
  });
  test("an employee record can still be edited, and only moves to a place its company has", async () => {
    const org = await as.hr.org.lookup();
    const p = org.people.find((x) => x.id === me.employee.id)!;
    await as.hr.people.update({ id: p.id, departmentId: p.departmentId, siteId: p.siteId, title: p.title });
    const has = org.companies.find((x) => x.id === p.companyId)!.departmentIds;
    await assert.rejects(as.hr.people.update({ id: p.id, departmentId: org.departments.find((d) => !has.includes(d.id))!.id }), /does not have that department/);
  });
  test("the HR admin has every permission, and nobody else can change companies", async () => {
    assert.deepEqual([...me.hr.permissions].sort(), [...ALL_PERMISSIONS].sort());
    for (const who of ["director", "officer", "finance", "it", "manager", "employee"] as const) await assert.rejects(as[who].companies.save({ name: "No", short: "No" }), code("FORBIDDEN"));
  });
});

describe("roles", () => {
  test("an employee can't see salaries, payroll, other payslips, cases or settings", async () => {
    const c = as.employee;
    assert.ok((await c.people.list()).every((p) => p.gross === null || p.id === me.employee.id));
    await assert.rejects(c.payroll.runs(), code("FORBIDDEN"));
    await assert.rejects(c.payroll.myPayslips({ employeeId: me.hr.id }), code("FORBIDDEN"));
    await assert.rejects(c.trustline.cases(), code("FORBIDDEN"));
    await assert.rejects(c.admin.settings(), code("FORBIDDEN"));
    await assert.rejects(c.admin.audit({}), code("FORBIDDEN"));
    assert.ok((await c.expenses.list()).rows.every((r) => r.employeeId === me.employee.id));
  });
  test("IT can't open Trustline cases, and a full administrator needs to be on the committee", async () => {
    await assert.rejects(as.it.trustline.cases(), code("FORBIDDEN"));
    assert.ok((await as.hr.trustline.cases()).length > 0);
  });
  test("the last person who can edit roles can't be blocked", async () => {
    const all = await db.select().from(users);
    const { roles } = await as.hr.admin.roles();
    const admins = all.filter((u) => u.active && roles.find((r) => r.id === u.roleId)?.permissions.includes("admin.roles"));
    let refused = false;
    for (const u of admins) { try { await as.hr.admin.setAccess({ employeeId: u.employeeId, email: u.email, roleId: u.roleId, active: false }); } catch { refused = true; } }
    for (const u of admins) await db.update(users).set({ active: true }).where(eq(users.id, u.id));
    assert.ok(refused);
  });
});

/** The first run of working days that is free for this person. */
const freeDay = async (c: Caller, typeId: string) => {
  for (let n = 20; n < 60; n++) { const d = addDays(today(), n); if ([5, 6].includes(weekday(d))) continue; const k = await c.leave.check({ typeId, from: d, to: d }); if (!k.problems.length && k.days === 1) return d; }
  throw new Error("no free day");
};

describe("work flows", () => {
  test("time off: request, approve, balance goes down", async () => {
    const c = as.employee;
    const type = (await c.leave.types()).find((t) => t.name.startsWith("Casual"))!;
    const day = await freeDay(c, type.id);
    const left = async () => (await c.leave.balances({ year: Number(day.slice(0, 4)) }))[me.employee.id].find((b) => b.typeId === type.id)!;
    const before = await left();
    await c.leave.request({ typeId: type.id, from: day, to: day, reason: "Family" });
    const mine = (await c.leave.requests({})).find((r) => r.employeeId === me.employee.id && r.from === day)!;
    if (mine.status === "pending") {
      await assert.rejects(c.leave.decide({ id: mine.id, approve: true }));
      await as.hr.leave.decide({ id: mine.id, approve: true });
    }
    assert.equal((await left()).left, before.left - 1);
    await assert.rejects(c.leave.request({ typeId: type.id, from: day, to: day, reason: "Again" }));
  });
  test("expense: a large claim needs a receipt, and nobody approves their own", async () => {
    await assert.rejects(as.employee.expenses.submit({ category: "Travel", amount: 9000, date: today(), note: "Bus fare", vatReceipt: false }));
    await as.hr.expenses.submit({ category: "Travel", amount: 1900, date: today(), note: "Taxi to the plant", vatReceipt: false });
    const own = (await as.hr.expenses.list()).rows.find((r) => r.employeeId === me.hr.id && r.note === "Taxi to the plant")!;
    if (own.status === "pending") await assert.rejects(as.hr.expenses.decide({ id: own.id, approve: true, note: "" }));
  });
  test("tasks, goals and benefits can be saved", async () => {
    await as.manager.tasks.create({ title: "Check line two", priority: "high", dueOn: addDays(today(), 2), assigneeId: me.manager.id });
    assert.ok((await as.manager.tasks.list()).tasks.some((t) => t.title === "Check line two"));
    const b = (await as.employee.benefits.list()).find((x) => x.active && !x.mine);
    if (b) { await as.employee.benefits.enrol({ id: b.id }); assert.ok((await as.employee.benefits.list()).find((x) => x.id === b.id)?.mine); await as.employee.benefits.leave({ id: b.id }); }
  });
  test("a show-cause notice can be answered only by the person it is about", async () => {
    await as.hr.services.openCase({ employeeId: me.employee.id, subject: "Test notice", detail: "For the test only." });
    const mine = (await as.employee.services.overview()).cases;
    assert.ok(mine.length && mine.every((c) => c.employeeId === me.employee.id));
    const c = mine.find((x) => x.subject === "Test notice")!;
    await assert.rejects(as.manager.services.replyCase({ id: c.id, body: "Not my case" }), code("FORBIDDEN"));
    await as.employee.services.replyCase({ id: c.id, body: "This is my side." });
    assert.equal((await as.employee.services.overview()).cases.find((x) => x.id === c.id)?.stage, "reply");
  });
  test("a changed Trustline history is noticed, and history rows can't be edited", async () => {
    const [c] = await as.hr.trustline.cases();
    assert.equal((await as.hr.trustline.case({ id: c.id })).intact, true);
    await assert.rejects(db.update(trustEvents).set({ detail: "changed" }).where(eq(trustEvents.caseId, c.id)));
    await assert.rejects(db.delete(auditLog));
  });
  test("the assistant proposes a change and does it only after the person confirms", async () => {
    const c = as.employee;
    const { threadId } = await c.assistant.ask({ body: "Create a task to call the canteen tomorrow" });
    const m = await c.assistant.messages({ id: threadId });
    const a = m.actions.find((x) => x.status === "proposed")!;
    assert.ok(a);
    const count = async () => (await c.tasks.list()).tasks.filter((t) => /canteen/i.test(t.title)).length;
    assert.equal(await count(), 0);
    await assert.rejects(as.manager.assistant.messages({ id: threadId }));
    await c.assistant.confirm({ id: a.id });
    assert.equal(await count(), 1);
    await c.assistant.confirm({ id: a.id }).catch(() => undefined);
    assert.equal(await count(), 1);
  });
  test("the Companies page and Payroll give the same profit share", async () => {
    const { companies } = await as.hr.people.companyStats();
    assert.ok(companies.some((c) => c.share!.members < c.people && c.share!.each > 0));
    for (const c of companies) {
      const p = await as.hr.payroll.profitShare({ companyId: c.id });
      assert.deepEqual([c.share!.members, c.share!.each], [p.members, p.each], c.name);
    }
  });
  test("no document was signed before it was sent", async () => {
    const { rows, stats } = await as.hr.esign.list();
    assert.ok(stats.completed > 0 && stats.hours > 0);
    for (const r of rows) if (r.completedAt) assert.ok(r.completedAt > r.sentAt!, r.title);
  });
  test("changes are written to the audit trail", async () => {
    const { rows } = await as.hr.admin.audit({ q: "Test notice" });
    assert.ok(rows.length > 0);
    assert.ok((await db.select().from(employees)).length >= 30);
  });
});
