import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { appAccess, apps, db, deviceEvents, devices, employees, integrations, outbox } from "@/db";
import { addDays, dayOf, today } from "@/lib/dates";
import { sum } from "@/lib/format";
import { INTEGRATIONS, type IntegrationKey } from "@/lib/integrations";
import { seal } from "../crypto";
import { notify, notifyHolders } from "../notify";
import { has } from "../scope";
import { connection, googleToken, microsoftToken } from "../services/calls";
import { deliverOutbox, postWebhook } from "../services/delivery";
import { addEmployee, nextCode } from "../services/people";
import { getEmployee, probationEnd } from "../services/leave";
import { allow, authed, fail, one, router } from "../trpc";

const id = z.object({ id: z.uuid() });
const text = z.string().trim().max(500);
const day = z.iso.date();
const manage = allow("tech.manage");
const log = (deviceId: string, action: string, detail: string, byId: string) => db.insert(deviceEvents).values({ deviceId, action, detail, byId });
const deviceInput = z.object({ id: z.uuid().optional(), tag: text.min(2), name: text.min(2), kind: text.min(2), serial: text.default(""), os: text.default(""), purchasedOn: day.nullish(), warrantyUntil: day.nullish(), value: z.number().int().min(0), diskEncrypted: z.boolean(), screenLock: z.boolean(), osUpdated: z.boolean() });

export const techRouter = router({
  devices: authed.query(async ({ ctx }) => {
    const rows = await db.select().from(devices).where(has(ctx.viewer, "tech.manage") ? undefined : eq(devices.employeeId, ctx.viewer.id)).orderBy(asc(devices.tag));
    const computers = ["Laptop", "Desktop", "Phone", "Tablet"];
    return rows.map((d) => ({ ...d, issues: computers.includes(d.kind) && d.status !== "retired" ? [!d.diskEncrypted && "Disk is not encrypted", !d.screenLock && "No screen lock", !d.osUpdated && "System update is waiting", d.status === "assigned" && d.lastSeenAt && dayOf(d.lastSeenAt) < addDays(today(), -30) && "Not seen for 30 days"].filter((x): x is string => Boolean(x)) : [], warrantySoon: Boolean(d.warrantyUntil && d.warrantyUntil >= today() && d.warrantyUntil <= addDays(today(), 60)) }));
  }),
  device: authed.input(id).query(async ({ ctx, input }) => {
    const d = one(await db.select().from(devices).where(eq(devices.id, input.id)), "Device");
    if (!has(ctx.viewer, "tech.manage") && d.employeeId !== ctx.viewer.id) fail("You can't open this device.", "FORBIDDEN");
    return { ...d, events: await db.select().from(deviceEvents).where(eq(deviceEvents.deviceId, d.id)).orderBy(desc(deviceEvents.at)) };
  }),
  saveDevice: manage.input(deviceInput).mutation(async ({ ctx, input: { id: did, ...d } }) => {
    const same = await db.select({ id: devices.id }).from(devices).where(eq(devices.tag, d.tag));
    if (same.some((s) => s.id !== did)) fail(`The tag ${d.tag} is already used.`);
    const [row] = did ? await db.update(devices).set(d).where(eq(devices.id, did)).returning() : await db.insert(devices).values(d).returning();
    await log(row.id, did ? "Changed" : "Added", "", ctx.viewer.id);
    return { id: row.id, summary: `${d.tag}, ${d.name}` };
  }),
  assignDevice: manage.input(z.object({ id: z.uuid(), employeeId: z.uuid() })).mutation(async ({ ctx, input }) => {
    const e = await getEmployee(input.employeeId);
    if (e.status === "exited") fail("This person has left.");
    const [d] = await db.update(devices).set({ status: "assigned", employeeId: e.id, since: today() }).where(and(eq(devices.id, input.id), eq(devices.status, "in_stock"))).returning();
    if (!d) fail("Only a device in stock can be given out.");
    await log(d.id, "Given out", `To ${e.name}`, ctx.viewer.id);
    await notify(e.id, { kind: "tech", title: "A device was given to you", body: `${d.name}, ${d.tag}`, href: "/devices" });
    return { id: d.id, summary: `${d.tag} to ${e.name}` };
  }),
  setDeviceStatus: manage.input(z.object({ id: z.uuid(), status: z.enum(["in_stock", "repair", "lost", "retired"]), note: text.default("") })).mutation(async ({ ctx, input }) => {
    const d = one(await db.select().from(devices).where(eq(devices.id, input.id)), "Device");
    // A lost device keeps its last holder so the record shows who had it.
    await db.update(devices).set({ status: input.status, ...(input.status === "lost" ? {} : { employeeId: null, since: null }) }).where(eq(devices.id, d.id));
    const holder = d.employeeId ? (await getEmployee(d.employeeId)).name : "";
    await log(d.id, { in_stock: "Returned to stock", repair: "Sent for repair", lost: "Reported lost", retired: "Retired" }[input.status], [holder && `From ${holder}`, input.note].filter(Boolean).join(". "), ctx.viewer.id);
    return { id: d.id, summary: `${d.tag}: ${input.status}` };
  }),
  reportIssue: authed.input(z.object({ id: z.uuid(), note: text.min(5) })).mutation(async ({ ctx, input }) => {
    const d = one(await db.select().from(devices).where(and(eq(devices.id, input.id), eq(devices.employeeId, ctx.viewer.id))), "Device");
    await log(d.id, "Problem reported", input.note, ctx.viewer.id);
    await notifyHolders("tech.manage", { kind: "tech", title: `Problem with ${d.tag}`, body: `${ctx.viewer.name}: ${input.note}`, href: "/devices" });
    return { id: d.id, summary: `Problem with ${d.tag}: ${input.note}` };
  }),

  apps: authed.query(async ({ ctx }) => {
    const admin = has(ctx.viewer, "tech.manage");
    const [rows, access] = await Promise.all([db.select().from(apps).orderBy(asc(apps.name)), db.select().from(appAccess).where(admin ? undefined : eq(appAccess.employeeId, ctx.viewer.id))]);
    return rows.map((a) => {
      const live = access.filter((x) => x.appId === a.id && x.status !== "revoked");
      const idle = live.filter((x) => x.status === "installed" && (!x.lastUsedAt || dayOf(x.lastUsedAt) < addDays(today(), -30)));
      return { ...a, costPerSeat: admin ? a.costPerSeat : 0, used: live.length, installed: live.filter((x) => x.status === "installed").length, outdated: live.filter((x) => x.status === "installed" && x.version !== a.version).length, idle: idle.length, monthly: admin ? a.licences * a.costPerSeat : 0, waste: admin ? Math.max(0, a.licences - live.length + idle.length) * a.costPerSeat : 0, access: admin ? live : [], mine: live.find((x) => x.employeeId === ctx.viewer.id) ?? null };
    }).filter((a) => admin || a.mine);
  }),
  saveApp: manage.input(z.object({ id: z.uuid().optional(), name: text.min(2), vendor: text.default(""), category: text.default(""), version: text.min(1), licences: z.number().int().min(0), costPerSeat: z.number().int().min(0), renewsOn: day.nullish(), departmentIds: z.array(z.uuid()), managerOnly: z.boolean() })).mutation(async ({ input: { id: aid, ...a } }) => {
    if (aid) await db.update(apps).set(a).where(eq(apps.id, aid));
    else await db.insert(apps).values(a);
    return { id: aid, summary: `App: ${a.name} ${a.version}` };
  }),
  grantApp: manage.input(z.object({ id: z.uuid(), employeeIds: z.array(z.uuid()).min(1) })).mutation(async ({ input }) => {
    const a = one(await db.select().from(apps).where(eq(apps.id, input.id)), "App");
    const live = await db.select().from(appAccess).where(eq(appAccess.appId, a.id));
    const fresh = input.employeeIds.filter((e) => !live.some((l) => l.employeeId === e && l.status !== "revoked"));
    if (a.licences && live.filter((l) => l.status !== "revoked").length + fresh.length > a.licences) fail(`Only ${a.licences} licences were bought. Add more or remove someone.`);
    if (fresh.length) await db.insert(appAccess).values(fresh.map((employeeId) => ({ appId: a.id, employeeId }))).onConflictDoUpdate({ target: [appAccess.appId, appAccess.employeeId], set: { status: "queued", version: "", createdAt: new Date() } });
    await notify(fresh, { kind: "tech", title: `You are getting ${a.name}`, href: "/apps" });
    return { id: a.id, summary: `${a.name} for ${fresh.length} people` };
  }),
  setAccess: manage.input(z.object({ ids: z.array(z.uuid()).min(1), status: z.enum(["installed", "revoked"]) })).mutation(async ({ input }) => {
    const rows = await db.select({ a: appAccess, version: apps.version, name: apps.name }).from(appAccess).innerJoin(apps, eq(appAccess.appId, apps.id)).where(inArray(appAccess.id, input.ids));
    for (const r of rows) await db.update(appAccess).set({ status: input.status, ...(input.status === "installed" ? { version: r.version, lastUsedAt: r.a.lastUsedAt ?? new Date() } : {}) }).where(eq(appAccess.id, r.a.id));
    return { summary: `${rows.map((r) => r.name)[0] ?? ""}: ${input.status} for ${rows.length} people` };
  }),

  integrations: manage.query(async () => {
    const [rows, queue] = await Promise.all([db.select().from(integrations), db.select().from(outbox).orderBy(desc(outbox.createdAt)).limit(60)]);
    return {
      // Secrets never leave the server. The page only learns whether one is saved.
      items: Object.entries(INTEGRATIONS).map(([key, d]) => { const r = rows.find((x) => x.key === key); return { key, ...d, status: r?.status ?? ("off" as const), lastResult: r?.lastResult ?? "", lastAt: r?.lastAt ?? null, values: Object.fromEntries(d.fields.map((f) => { const v = r?.config[f.key] ?? ""; return [f.key, f.secret && v ? "" : v]; })), saved: d.fields.filter((f) => f.secret && r?.config[f.key]).map((f) => f.key) }; }),
      outbox: queue, smtp: Boolean(process.env.SMTP_URL),
    };
  }),
  connect: manage.input(z.object({ key: z.enum(Object.keys(INTEGRATIONS) as [IntegrationKey, ...IntegrationKey[]]), values: z.record(z.string(), z.string().trim().max(4000)) })).mutation(async ({ input }) => {
    const def = INTEGRATIONS[input.key];
    const [old] = await db.select().from(integrations).where(eq(integrations.key, input.key));
    const config: Record<string, string> = {};
    for (const f of def.fields) {
      const v = input.values[f.key] ?? "";
      if (!v && f.secret && old?.config[f.key]) config[f.key] = old.config[f.key];
      else if (!v && f.required) fail(`${f.label} is required.`);
      else if (v) config[f.key] = f.secret ? seal(v) : v;
    }
    const base = { key: input.key, name: def.name, category: def.category, description: def.description, config };
    await db.insert(integrations).values({ ...base, status: "connected" }).onConflictDoUpdate({ target: integrations.key, set: { config, status: "connected" } });
    const r = await probe(input.key);
    return { id: input.key, ok: r.ok, message: r.message, summary: `${def.name}: ${r.message}` };
  }),
  test: manage.input(z.object({ key: z.enum(Object.keys(INTEGRATIONS) as [IntegrationKey, ...IntegrationKey[]]) })).mutation(async ({ input }) => {
    const r = await probe(input.key);
    return { id: input.key, ...r, summary: `Tested ${INTEGRATIONS[input.key].name}: ${r.message}` };
  }),
  disconnect: manage.input(z.object({ key: z.string() })).mutation(async ({ input }) => {
    await db.update(integrations).set({ status: "off", config: {}, lastResult: "" }).where(eq(integrations.key, input.key));
    return { id: input.key, summary: `Disconnected ${input.key} and removed its keys` };
  }),
  /** People in Google, Microsoft or Okta who are not employees here yet. */
  directory: manage.input(z.object({ key: z.enum(["google", "entra", "okta"]) })).mutation(async ({ input }) => {
    const found = await directory(input.key);
    const known = new Set((await db.select({ email: employees.email }).from(employees)).map((e) => e.email.toLowerCase()));
    return { people: found.filter((p) => p.email && !known.has(p.email.toLowerCase())).slice(0, 200), total: found.length, summary: `Read ${found.length} people from ${input.key}` };
  }),
  importPeople: manage.input(z.object({ people: z.array(z.object({ name: text.min(2), email: z.email(), title: text.default("") })).min(1).max(200), companyId: z.uuid(), departmentId: z.uuid(), siteId: z.uuid() })).mutation(async ({ ctx, input }) => {
    if (!has(ctx.viewer, "people.manage")) fail("Only HR can add employees.", "FORBIDDEN");
    for (const p of input.people) await addEmployee({ code: await nextCode(), name: p.name, email: p.email, title: p.title || "To be set", gender: "O", companyId: input.companyId, departmentId: input.departmentId, siteId: input.siteId, joinedOn: today(), probationEndsOn: probationEnd(today()), status: "probation" }, ctx.viewer.id);
    return { summary: `Imported ${input.people.length} people` };
  }),
  sendOutbox: manage.mutation(async () => {
    const r = await deliverOutbox();
    return { ...r, summary: `Sent ${r.sent} messages, ${r.failed} failed, ${r.waiting} waiting` };
  }),
  costs: manage.query(async () => {
    const [d, a] = await Promise.all([db.select().from(devices).where(isNull(devices.employeeId)), db.select().from(apps)]);
    return { stockValue: sum(d.filter((x) => x.status === "in_stock"), (x) => x.value), monthlyApps: sum(a, (x) => x.licences * x.costPerSeat) };
  }),
});

type Person = { name: string; email: string; title: string };
async function directory(key: "google" | "entra" | "okta"): Promise<Person[]> {
  const c = (await connection(key)) ?? fail("Connect this service first.");
  const get = async (url: string, authorization: string) => {
    const r = await fetch(url, { headers: { authorization }, signal: AbortSignal.timeout(15_000) }).catch(() => fail("The service can't be reached."));
    if (!r.ok) return fail(`The service answered ${r.status}.`);
    return r.json();
  };
  if (key === "google") {
    const r = (await get("https://admin.googleapis.com/admin/directory/v1/users?customer=my_customer&maxResults=500", `Bearer ${await googleToken(c)}`)) as { users?: { name: { fullName: string }; primaryEmail: string; organizations?: { title?: string }[] }[] };
    return (r.users ?? []).map((u) => ({ name: u.name.fullName, email: u.primaryEmail, title: u.organizations?.[0]?.title ?? "" }));
  }
  if (key === "entra") {
    const r = (await get("https://graph.microsoft.com/v1.0/users?$select=displayName,mail,userPrincipalName,jobTitle&$top=999", `Bearer ${await microsoftToken(c)}`)) as { value: { displayName: string; mail?: string; userPrincipalName: string; jobTitle?: string }[] };
    return r.value.map((u) => ({ name: u.displayName, email: u.mail ?? u.userPrincipalName, title: u.jobTitle ?? "" }));
  }
  const r = (await get(`https://${oktaHost(c.domain)}/api/v1/users?limit=200`, `SSWS ${c.apiToken}`)) as { profile: { firstName: string; lastName: string; email: string; title?: string } }[];
  return r.map((u) => ({ name: `${u.profile.firstName} ${u.profile.lastName}`, email: u.profile.email, title: u.profile.title ?? "" }));
}
/** The token is only ever sent to an Okta address. */
const oktaHost = (d: string) => {
  const host = d.replace(/^https?:\/\//, "").replace(/\/.*$/, "").toLowerCase();
  return /^[a-z0-9-]+\.(okta|oktapreview|okta-emea)\.com$/.test(host) ? host : fail("Use an address such as company.okta.com.");
};

/** Makes one real call with the saved settings and stores the result. */
async function probe(key: IntegrationKey): Promise<{ ok: boolean; message: string }> {
  let ok = true;
  let message = "";
  try {
    const c = (await connection(key)) ?? fail("Not connected.");
    if (key === "slack" || key === "teams") {
      await postWebhook(key, c.webhookUrl, "Impala HRMS is connected", "Notices will arrive here.");
      message = "Test message delivered";
    } else if (key === "google") { await googleToken(c); message = "Signed in to Google"; }
    else if (key === "entra") { await microsoftToken(c); message = "Signed in to Microsoft"; }
    else if (key === "okta") { message = `Read ${(await directory("okta")).length} people`; }
    else message = "Settings saved. This service needs a connector on your network before data can move.";
  } catch (e) {
    ok = false;
    message = e instanceof Error ? e.message : "The test failed.";
  }
  await db.update(integrations).set({ status: ok ? "connected" : "error", lastResult: message, lastAt: new Date() }).where(eq(integrations.key, key));
  return { ok, message };
}
