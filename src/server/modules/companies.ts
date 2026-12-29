import { and, asc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { companies, companyDepartments, companySites, db, departments, employees, jobs, sites, type Tx } from "@/db";
import { plural } from "@/lib/format";
import { has } from "../scope";
import { allow, fail, one, router } from "../trpc";

const text = z.string().trim().max(300);
const id = z.object({ id: z.uuid() });
const manage = allow("companies.manage", "admin.settings");
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const companyInput = z.object({
  id: z.uuid().optional(), name: text.min(2), short: text.min(2), work: text.default(""), address: text.default(""), color: text.default("lavender"),
  phone: text.default(""), email: z.union([z.email(), z.literal("")]).default(""), website: text.default(""), tradeLicence: text.default(""), bin: text.default(""), netProfit: z.number().int().min(0).max(2_000_000_000).optional(),
});
const siteInput = z.object({
  id: z.uuid().optional(), companyId: z.uuid().optional(), name: text.min(2), address: text.default(""), weekend: z.array(z.number().int().min(0).max(6)).max(6), startTime: z.string().regex(/^\d\d:\d\d$/), endTime: z.string().regex(/^\d\d:\d\d$/),
  graceMin: z.number().int().min(0).max(120), lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(), radiusM: z.number().int().min(0).max(20_000), isFactory: z.boolean(),
});

const companyOf = async (cid: string) => one(await db.select().from(companies).where(eq(companies.id, cid)), "Company");
/** People still working here, optionally in one department or site. */
const working = (where: Parameters<typeof and>[0]) => db.$count(employees, and(where, ne(employees.status, "exited")));
const openJobs = (where: Parameters<typeof and>[0]) => db.$count(jobs, and(where, ne(jobs.status, "closed")));

/** Postgres refuses to delete a row that another table still uses. */
async function removeUnused(what: string, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (e) {
    const code = (e as { code?: string; cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
    if (code === "23503") fail(what);
    throw e;
  }
}

async function linkSites(tx: Tx, companyId: string, siteIds: string[]) {
  if (siteIds.length) await tx.insert(companySites).values(siteIds.map((siteId) => ({ companyId, siteId }))).onConflictDoNothing();
}

export const companiesRouter = router({
  get: allow("companies.manage", "admin.settings", "people.manage", "reports.view").input(id).query(async ({ ctx, input }) => {
    const c = await companyOf(input.id);
    const [count, jobsOpen] = await Promise.all([db.select({ departmentId: employees.departmentId, siteId: employees.siteId, n: sql<number>`count(*)::int` }).from(employees).where(and(eq(employees.companyId, c.id), ne(employees.status, "exited"))).groupBy(employees.departmentId, employees.siteId), openJobs(eq(jobs.companyId, c.id))]);
    const total = (key: "departmentId" | "siteId", value: string) => count.filter((x) => x[key] === value).reduce((a, x) => a + x.n, 0);
    const [d, s] = await Promise.all([
      db.select({ id: departments.id, name: departments.name }).from(companyDepartments).innerJoin(departments, eq(companyDepartments.departmentId, departments.id)).where(eq(companyDepartments.companyId, c.id)).orderBy(asc(departments.name)),
      db.select({ s: sites }).from(companySites).innerJoin(sites, eq(companySites.siteId, sites.id)).where(eq(companySites.companyId, c.id)).orderBy(asc(sites.name)),
    ]);
    return { company: { ...c, netProfit: has(ctx.viewer, "people.salary") ? c.netProfit : null }, openJobs: jobsOpen, departments: d.map((x) => ({ ...x, people: total("departmentId", x.id) })), sites: s.map((x) => ({ ...x.s, people: total("siteId", x.s.id) })) };
  }),
  save: manage.input(companyInput).mutation(async ({ ctx, input: { id: cid, netProfit, ...c } }) => {
    if ((await db.select({ id: companies.id, name: companies.name }).from(companies)).some((x) => x.id !== cid && same(x.name, c.name))) fail("A company with this name already exists.", "CONFLICT");
    const values = { ...c, ...(has(ctx.viewer, "people.salary") && netProfit !== undefined ? { netProfit } : {}) };
    const [row] = cid ? await db.update(companies).set(values).where(eq(companies.id, cid)).returning() : await db.insert(companies).values(values).returning();
    return { id: one([row].filter(Boolean), "Company").id, summary: `${cid ? "Updated" : "Added"} the company ${c.name}` };
  }),
  /** A closed company stays in every report, but nobody new can join it. */
  setClosed: manage.input(id.extend({ closed: z.boolean() })).mutation(async ({ input }) => {
    const c = await companyOf(input.id);
    if (input.closed) {
      const [people, open] = await Promise.all([working(eq(employees.companyId, c.id)), openJobs(eq(jobs.companyId, c.id))]);
      if (people) fail(`${plural(people, "person", "people")} still work in ${c.name}. Transfer them first.`);
      if (open) fail(`${c.name} still has ${plural(open, "open job")}. Close them first.`);
    }
    await db.update(companies).set({ closed: input.closed }).where(eq(companies.id, c.id));
    return { id: c.id, summary: `${input.closed ? "Closed" : "Opened"} ${c.name}` };
  }),
  remove: manage.input(id).mutation(async ({ input }) => {
    const c = await companyOf(input.id);
    await removeUnused(`${c.name} already has people or records, so it can't be deleted. Close it instead.`, () => db.delete(companies).where(eq(companies.id, c.id)));
    return { id: c.id, summary: `Deleted the company ${c.name}` };
  }),

  /** Gives a company departments: ones that exist, new names, or both. A name that exists is used again. */
  addDepartments: manage.input(z.object({ companyId: z.uuid(), departmentIds: z.array(z.uuid()).max(100).default([]), names: z.array(text.min(2)).max(50).default([]) })).mutation(async ({ input }) => {
    const c = await companyOf(input.companyId);
    if (!input.departmentIds.length && !input.names.length) fail("Choose a department or type a new name.");
    const ids = await db.transaction(async (tx) => {
      const all = await tx.select().from(departments);
      const out = new Set(input.departmentIds);
      for (const name of input.names) {
        let d = all.find((x) => same(x.name, name));
        if (!d) all.push((d = (await tx.insert(departments).values({ name }).returning())[0]));
        out.add(d.id);
      }
      await tx.insert(companyDepartments).values([...out].map((departmentId) => ({ companyId: c.id, departmentId }))).onConflictDoNothing();
      return [...out];
    });
    return { id: c.id, ids, summary: `Added ${plural(ids.length, "department")} to ${c.name}` };
  }),
  removeDepartment: manage.input(z.object({ companyId: z.uuid(), departmentId: z.uuid() })).mutation(async ({ input }) => {
    const [c, [d]] = await Promise.all([companyOf(input.companyId), db.select().from(departments).where(eq(departments.id, input.departmentId))]);
    const [people, open] = await Promise.all([working(and(eq(employees.companyId, c.id), eq(employees.departmentId, input.departmentId))), openJobs(and(eq(jobs.companyId, c.id), eq(jobs.departmentId, input.departmentId)))]);
    if (people) fail(`${plural(people, "person", "people")} in ${c.name} still work in ${d?.name}. Move them first.`);
    if (open) fail(`${d?.name} still has ${plural(open, "open job")} in ${c.name}. Close them first.`);
    await db.delete(companyDepartments).where(and(eq(companyDepartments.companyId, c.id), eq(companyDepartments.departmentId, input.departmentId)));
    return { id: c.id, summary: `Removed ${d?.name} from ${c.name}` };
  }),
  saveDepartment: manage.input(z.object({ id: z.uuid().optional(), name: text.min(2), companyIds: z.array(z.uuid()).default([]) })).mutation(async ({ input }) => {
    if ((await db.select().from(departments)).some((x) => x.id !== input.id && same(x.name, input.name))) fail("A department with this name already exists.", "CONFLICT");
    const did = await db.transaction(async (tx) => {
      const [d] = input.id ? await tx.update(departments).set({ name: input.name }).where(eq(departments.id, input.id)).returning() : await tx.insert(departments).values({ name: input.name }).returning();
      if (input.companyIds.length) await tx.insert(companyDepartments).values(input.companyIds.map((companyId) => ({ companyId, departmentId: d.id }))).onConflictDoNothing();
      return one([d].filter(Boolean), "Department").id;
    });
    return { id: did, summary: `Saved the department ${input.name}` };
  }),
  deleteDepartment: manage.input(id).mutation(async ({ input }) => {
    const d = one(await db.select().from(departments).where(eq(departments.id, input.id)), "Department");
    await removeUnused(`${d.name} already has people or records, so it can't be deleted. Remove it from a company instead.`, () => db.delete(departments).where(eq(departments.id, d.id)));
    return { id: d.id, summary: `Deleted the department ${d.name}` };
  }),

  addSites: manage.input(z.object({ companyId: z.uuid(), siteIds: z.array(z.uuid()).min(1, "Choose a site").max(100) })).mutation(async ({ input }) => {
    const c = await companyOf(input.companyId);
    await linkSites(db, c.id, input.siteIds);
    return { id: c.id, summary: `Added ${plural(input.siteIds.length, "site")} to ${c.name}` };
  }),
  removeSite: manage.input(z.object({ companyId: z.uuid(), siteId: z.uuid() })).mutation(async ({ input }) => {
    const [c, [s]] = await Promise.all([companyOf(input.companyId), db.select().from(sites).where(eq(sites.id, input.siteId))]);
    const [people, open] = await Promise.all([working(and(eq(employees.companyId, c.id), eq(employees.siteId, input.siteId))), openJobs(and(eq(jobs.companyId, c.id), eq(jobs.siteId, input.siteId)))]);
    if (people) fail(`${plural(people, "person", "people")} in ${c.name} still work at ${s?.name}. Move them first.`);
    if (open) fail(`${s?.name} still has ${plural(open, "open job")} in ${c.name}. Close them first.`);
    await db.delete(companySites).where(and(eq(companySites.companyId, c.id), eq(companySites.siteId, input.siteId)));
    return { id: c.id, summary: `Removed ${s?.name} from ${c.name}` };
  }),
  saveSite: manage.input(siteInput).mutation(async ({ input: { id: sid, companyId, ...s } }) => {
    if ((await db.select({ id: sites.id, name: sites.name }).from(sites)).some((x) => x.id !== sid && same(x.name, s.name))) fail("A site with this name already exists.", "CONFLICT");
    const row = await db.transaction(async (tx) => {
      const [r] = sid ? await tx.update(sites).set(s).where(eq(sites.id, sid)).returning() : await tx.insert(sites).values(s).returning();
      if (companyId) await linkSites(tx, companyId, [r.id]);
      return r;
    });
    return { id: one([row].filter(Boolean), "Site").id, summary: `Saved the site ${s.name}` };
  }),
  deleteSite: manage.input(id).mutation(async ({ input }) => {
    const s = one(await db.select().from(sites).where(eq(sites.id, input.id)), "Site");
    await removeUnused(`${s.name} already has people or records, so it can't be deleted. Remove it from a company instead.`, () => db.delete(sites).where(eq(sites.id, s.id)));
    return { id: s.id, summary: `Deleted the site ${s.name}` };
  }),
});
