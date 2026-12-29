import { and, asc, desc, eq, gte, ilike, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { approvalRules, auditLog, companies, costBudgets, db, departments, employees, loginDomains, outbox, roles, sessions, sites, teamGroupMembers, teamGroups, users, workforcePlan } from "@/db";
import { structure } from "@/lib/bd-pay";
import { addDays, addMonths, instant, monthEnd, monthOf, monthStart, today } from "@/lib/dates";
import { sum } from "@/lib/format";
import { ALL_PERMISSIONS } from "@/lib/permissions";
import { hashPassword, seal } from "../crypto";
import { getSetting, saveSetting } from "../settings";
import { allow, authed, fail, one, router } from "../trpc";

const text = z.string().trim().max(300);
const id = z.object({ id: z.uuid() });
const settingsAccess = allow("admin.settings");

/** Someone must always be able to edit roles. */
async function assertAdminLeft(tx: Pick<typeof db, "select">) {
  const rows = await tx.select({ p: roles.permissions }).from(users).innerJoin(roles, eq(users.roleId, roles.id)).innerJoin(employees, eq(users.employeeId, employees.id)).where(and(eq(users.active, true), ne(employees.status, "exited")));
  if (!rows.some((r) => r.p.includes("*") || r.p.includes("admin.roles"))) fail("At least one active person must be able to edit roles.");
}

export const adminRouter = router({
  roles: allow("admin.roles").query(async () => {
    const [r, u] = await Promise.all([db.select().from(roles).orderBy(asc(roles.name)), db.select({ id: users.id, email: users.email, roleId: users.roleId, employeeId: users.employeeId, active: users.active, lastLoginAt: users.lastLoginAt, hasPassword: sql<boolean>`${users.passwordHash} is not null` }).from(users)]);
    return { roles: r.map((x) => ({ ...x, permissions: x.permissions.includes("*") ? [...ALL_PERMISSIONS] : x.permissions, full: x.permissions.includes("*") })), users: u };
  }),
  saveRole: allow("admin.roles").input(z.object({ id: z.string().optional(), name: text.min(2), description: text.default(""), scope: z.enum(["all", "team", "self"]), includeIndirect: z.boolean(), permissions: z.array(z.string()) })).mutation(async ({ input: { id: roleId, ...r } }) => {
    const permissions = r.permissions.filter((p) => (ALL_PERMISSIONS as string[]).includes(p));
    if (!roleId) {
      const key = r.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 40);
      const made = await db.insert(roles).values({ id: key, ...r, permissions }).onConflictDoNothing().returning();
      if (!made.length) fail("A role with this name already exists.", "CONFLICT");
      return { id: key, summary: `Created the role ${r.name}` };
    }
    const old = one(await db.select().from(roles).where(eq(roles.id, roleId)), "Role");
    if (old.permissions.includes("*")) fail("The full administrator role can't be changed.");
    await db.transaction(async (tx) => {
      await tx.update(roles).set({ ...r, permissions }).where(eq(roles.id, roleId));
      await assertAdminLeft(tx);
    });
    return { id: roleId, summary: `Updated the role ${r.name}` };
  }),
  deleteRole: allow("admin.roles").input(z.object({ id: z.string() })).mutation(async ({ input }) => {
    const r = one(await db.select().from(roles).where(eq(roles.id, input.id)), "Role");
    if (r.isSystem) fail("Built-in roles can't be deleted.");
    if ((await db.select({ id: users.id }).from(users).where(eq(users.roleId, r.id)).limit(1)).length) fail("Move everyone out of this role first.");
    await db.delete(roles).where(eq(roles.id, r.id));
    return { summary: `Deleted the role ${r.name}` };
  }),
  setAccess: allow("admin.roles").input(z.object({ employeeId: z.uuid(), roleId: z.string(), active: z.boolean(), email: z.email(), password: z.string().min(10).max(200).optional() })).mutation(async ({ input: { password, email, ...rest } }) => {
    const values = { ...rest, email: email.toLowerCase(), ...(password ? { passwordHash: await hashPassword(password) } : {}) };
    await db.transaction(async (tx) => {
      const [u] = await tx.insert(users).values(values).onConflictDoUpdate({ target: users.employeeId, set: values }).returning();
      if (!rest.active || password) await tx.delete(sessions).where(eq(sessions.userId, u.id));
      await assertAdminLeft(tx);
    });
    return { id: rest.employeeId, summary: `Access for ${values.email}: ${rest.roleId}, ${rest.active ? "active" : "blocked"}` };
  }),

  audit: allow("admin.audit").input(z.object({ q: z.string().max(80).default(""), module: z.string().default(""), source: z.string().default(""), from: z.string().default(""), to: z.string().default(""), page: z.number().min(0).default(0) })).query(async ({ input }) => {
    const like = `%${input.q.replace(/[%_\\]/g, "\\$&")}%`;
    const where = and(
      input.q ? or(ilike(auditLog.summary, like), ilike(auditLog.actorName, like), ilike(auditLog.action, like)) : undefined,
      input.module ? eq(auditLog.module, input.module) : undefined,
      input.source ? eq(auditLog.source, input.source as "web") : undefined,
      input.from ? gte(auditLog.at, instant(input.from, "00:00")) : undefined,
      input.to ? lte(auditLog.at, instant(addDays(input.to, 1), "00:00")) : undefined,
    );
    const [rows, [{ n }], modules] = await Promise.all([
      db.select().from(auditLog).where(where).orderBy(desc(auditLog.at)).limit(50).offset(input.page * 50),
      db.select({ n: sql<number>`count(*)::int` }).from(auditLog).where(where),
      db.selectDistinct({ m: auditLog.module }).from(auditLog),
    ]);
    return { rows, total: n, modules: modules.map((m) => m.m).sort() };
  }),

  approvalRules: allow("admin.settings", "leave.manage").query(() => db.select().from(approvalRules).orderBy(asc(approvalRules.entity))),
  saveApprovalRule: allow("admin.settings", "leave.manage").input(z.object({ id: z.uuid().optional(), name: text.min(3), entity: z.enum(["leave", "expense", "overtime", "correction"]), limit: z.number().int().min(0), grade: z.enum(["any", "worker", "staff"]), active: z.boolean().default(true) })).mutation(async ({ input: { id: rid, ...r } }) => {
    if (rid) await db.update(approvalRules).set(r).where(eq(approvalRules.id, rid));
    else await db.insert(approvalRules).values(r);
    return { id: rid, summary: `Approval rule: ${r.name}` };
  }),
  deleteApprovalRule: allow("admin.settings", "leave.manage").input(id).mutation(async ({ input }) => {
    const [r] = await db.delete(approvalRules).where(eq(approvalRules.id, input.id)).returning();
    return { summary: `Deleted the approval rule ${r?.name ?? ""}` };
  }),

  /** Planned seats against real people, plus the pay forecast. */
  planning: allow("reports.view").query(async ({ ctx }) => {
    const money = ctx.viewer.permissions.includes("people.salary");
    const [plan, people, budgets, pay] = await Promise.all([db.select().from(workforcePlan), db.select().from(employees).where(ne(employees.status, "exited")), db.select().from(costBudgets), getSetting("pay")]);
    const rows = plan.map((p) => {
      const actual = people.filter((e) => e.companyId === p.companyId && e.departmentId === p.departmentId && e.title === p.title).length;
      return { ...p, salary: money ? p.salary : null, actual, gap: p.planned - actual };
    });
    const year = Number(today().slice(0, 4));
    const start = monthOf(today());
    // Yearly cost of one person: twelve months, two festival bonuses of one basic each, and the company's PF share.
    const monthly = (e: (typeof people)[number]) => e.gross + (e.pf ? (structure(e.gross, pay).basic * pay.pfPct) / 100 : 0) + structure(e.gross, pay).basic / 6;
    const forecast = !money ? [] : Array.from({ length: 12 }, (_, i) => {
      const month = monthOf(addMonths(monthStart(start), i));
      const current = sum(people.filter((e) => e.joinedOn <= monthEnd(month) && (!e.exitOn || e.exitOn >= monthStart(month))), monthly);
      const hires = sum(rows.filter((r) => r.gap > 0 && (r.neededBy ?? monthEnd(month)) <= monthEnd(month)), (r) => r.gap * (r.salary ?? 0) * 1.1);
      return { month, current: Math.round(current), planned: Math.round(hires) };
    });
    const depts = await db.select().from(departments).orderBy(asc(departments.name));
    return {
      rows, forecast, year,
      budgets: !money ? [] : depts.map((d) => ({ departmentId: d.id, name: d.name, cost: Math.round(sum(people.filter((e) => e.departmentId === d.id), monthly) * 12), budget: budgets.find((b) => b.departmentId === d.id && b.year === year)?.amount ?? 0 })).filter((d) => d.cost || d.budget),
    };
  }),
  savePlan: allow("people.manage").input(z.object({ id: z.uuid().optional(), companyId: z.uuid(), departmentId: z.uuid(), title: text.min(2), planned: z.number().int().min(0).max(5000), salary: z.number().int().min(0), neededBy: z.iso.date().nullish(), note: text.default("") })).mutation(async ({ input: { id: pid, ...p } }) => {
    if (pid) await db.update(workforcePlan).set(p).where(eq(workforcePlan.id, pid));
    else await db.insert(workforcePlan).values(p);
    return { id: pid, summary: `Workforce plan: ${p.planned} × ${p.title}` };
  }),
  deletePlan: allow("people.manage").input(id).mutation(async ({ input }) => {
    await db.delete(workforcePlan).where(eq(workforcePlan.id, input.id));
    return { summary: "Removed a planned role" };
  }),
  saveBudget: allow("payroll.manage", "admin.settings").input(z.object({ departmentId: z.uuid(), amount: z.number().int().min(0).max(2_000_000_000) })).mutation(async ({ input }) => {
    const year = Number(today().slice(0, 4));
    await db.insert(costBudgets).values({ ...input, year }).onConflictDoUpdate({ target: [costBudgets.departmentId, costBudgets.year], set: { amount: input.amount } });
    return { summary: `Pay budget for ${year}` };
  }),

  settings: allow("admin.settings", "payroll.manage").query(async () => {
    const [company, modules, security, tax, pay, siteRows, companyRows, depts, domains, queue] = await Promise.all([getSetting("company"), getSetting("modules"), getSetting("security"), getSetting("tax"), getSetting("pay"), db.select().from(sites).orderBy(asc(sites.name)), db.select().from(companies).orderBy(asc(companies.name)), db.select().from(departments).orderBy(asc(departments.name)), db.select().from(loginDomains), db.select().from(outbox).orderBy(desc(outbox.createdAt)).limit(50)]);
    return { company, modules, security: { ...security, ssoClientSecret: security.ssoClientSecret ? "saved" : "" }, tax, pay, sites: siteRows, companies: companyRows, departments: depts, domains: domains.map((d) => d.domain), outbox: queue, smtp: Boolean(process.env.SMTP_URL) };
  }),
  saveCompany: settingsAccess.input(z.object({ name: text.min(2), tagline: text, address: text, noticeDays: z.number().int().min(0).max(365) })).mutation(async ({ input }) => {
    await saveSetting("company", input);
    return { summary: "Updated company details" };
  }),
  saveModules: settingsAccess.input(z.object({ off: z.array(z.string()) })).mutation(async ({ input }) => {
    await saveSetting("modules", input);
    return { summary: `Modules turned off: ${input.off.join(", ") || "none"}` };
  }),
  savePay: settingsAccess.input(z.object({ basicPct: z.number().min(10).max(90), housePct: z.number().min(0).max(60), medicalPct: z.number().min(0).max(30), pfPct: z.number().min(0).max(20), attendanceBonus: z.number().min(0), otMultiplier: z.number().min(1).max(5), otHoursBase: z.number().min(100).max(300), otDailyLimit: z.number().min(0).max(12) }).refine((p) => p.basicPct + p.housePct + p.medicalPct <= 100, "The shares add up to more than 100%")).mutation(async ({ input }) => {
    await saveSetting("pay", input);
    return { summary: "Updated pay rates" };
  }),
  saveTax: settingsAccess.input(z.object({ freeMale: z.number().min(0), freeFemale: z.number().min(0), exemptCap: z.number().min(0), minimum: z.number().min(0), bands: z.array(z.tuple([z.number().min(0), z.number().min(0).max(60)])).min(1).max(10) })).mutation(async ({ input }) => {
    await saveSetting("tax", input);
    return { summary: "Updated income tax rates" };
  }),
  saveSecurity: settingsAccess.input(z.object({ sessionHours: z.number().int().min(1).max(720), allowedIps: z.array(text), domains: z.array(text), passwordLogin: z.boolean(), ssoIssuer: z.union([z.url(), z.literal("")]), ssoClientId: text, ssoClientSecret: text, ssoLabel: text })).mutation(async ({ ctx, input: { domains, ssoClientSecret, ...s } }) => {
    if (!s.passwordLogin && !(s.ssoIssuer && s.ssoClientId)) fail("Set up SSO before you turn off passwords.");
    if (s.allowedIps.length && !s.allowedIps.includes(ctx.ip)) fail(`Add your own address (${ctx.ip}) or you will be locked out.`);
    if (domains.length && !domains.some((d) => ctx.viewer.email.endsWith(`@${d}`))) fail("Add your own email domain or you will be locked out.");
    await saveSetting("security", { ...s, ...(ssoClientSecret && ssoClientSecret !== "saved" ? { ssoClientSecret: seal(ssoClientSecret) } : {}) });
    await db.transaction(async (tx) => {
      await tx.delete(loginDomains);
      if (domains.length) await tx.insert(loginDomains).values(domains.map((domain) => ({ domain: domain.toLowerCase() })));
    });
    return { summary: "Updated sign-in rules" };
  }),
  saveSite: settingsAccess.input(z.object({ id: z.uuid().optional(), name: text.min(2), address: text.default(""), weekend: z.array(z.number().int().min(0).max(6)).max(6), startTime: z.string().regex(/^\d\d:\d\d$/), endTime: z.string().regex(/^\d\d:\d\d$/), graceMin: z.number().int().min(0).max(120), lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(), radiusM: z.number().int().min(20).max(20_000), isFactory: z.boolean() })).mutation(async ({ input: { id: sid, ...s } }) => {
    if (sid) await db.update(sites).set(s).where(eq(sites.id, sid));
    else await db.insert(sites).values(s);
    return { id: sid, summary: `Saved the site ${s.name}` };
  }),
  saveCompanyRow: settingsAccess.input(z.object({ id: z.uuid().optional(), name: text.min(2), short: text.min(2), work: text.default(""), address: text.default(""), netProfit: z.number().int().min(0).max(2_000_000_000).default(0) })).mutation(async ({ input: { id: cid, ...c } }) => {
    if (cid) await db.update(companies).set(c).where(eq(companies.id, cid));
    else await db.insert(companies).values(c);
    return { id: cid, summary: `Saved the company ${c.name}` };
  }),
  saveDepartment: settingsAccess.input(z.object({ id: z.uuid().optional(), name: text.min(2) })).mutation(async ({ input }) => {
    if (input.id) await db.update(departments).set({ name: input.name }).where(eq(departments.id, input.id));
    else await db.insert(departments).values({ name: input.name });
    return { id: input.id, summary: `Saved the department ${input.name}` };
  }),

  /** Working groups. A private group is visible only to its members and to administrators. */
  groups: authed.query(async ({ ctx }) => {
    const [g, m] = await Promise.all([db.select().from(teamGroups).orderBy(asc(teamGroups.name)), db.select().from(teamGroupMembers)]);
    const admin = ctx.viewer.permissions.includes("admin.settings");
    return g.map((x) => ({ ...x, memberIds: m.filter((y) => y.groupId === x.id).map((y) => y.employeeId) })).filter((x) => !x.private || admin || x.ownerId === ctx.viewer.id || x.memberIds.includes(ctx.viewer.id));
  }),
  saveGroup: authed.input(z.object({ id: z.uuid().optional(), name: text.min(2), private: z.boolean(), memberIds: z.array(z.uuid()) })).mutation(async ({ ctx, input }) => {
    const { id: gid, memberIds, ...g } = input;
    if (gid) {
      const old = one(await db.select().from(teamGroups).where(eq(teamGroups.id, gid)), "Group");
      if (old.ownerId !== ctx.viewer.id && !ctx.viewer.permissions.includes("admin.settings")) fail("Only the owner can change this group.", "FORBIDDEN");
    }
    const saved = await db.transaction(async (tx) => {
      const [row] = gid ? await tx.update(teamGroups).set(g).where(eq(teamGroups.id, gid)).returning() : await tx.insert(teamGroups).values({ ...g, ownerId: ctx.viewer.id }).returning();
      await tx.delete(teamGroupMembers).where(eq(teamGroupMembers.groupId, row.id));
      if (memberIds.length) await tx.insert(teamGroupMembers).values(memberIds.map((employeeId) => ({ groupId: row.id, employeeId })));
      return row;
    });
    return { id: saved.id, summary: `Saved the group ${g.name}` };
  }),
});
