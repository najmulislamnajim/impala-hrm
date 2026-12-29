import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { appAccess, apps, companies, companyDepartments, companySites, courses, db, departments, employeeEvents, employees, enrolments, learningPaths, meetings, questionTemplates, signEvents, signRecipients, signRequests, signTemplates, sites, tasks, users, workflowRuns, workflowTemplates, type StepOwner } from "@/db";
import { addDays, fmtDay, instant, today, weekday } from "@/lib/dates";
import { taka } from "@/lib/format";
import { structure } from "@/lib/bd-pay";
import { holders, notify } from "../notify";
import { getSetting } from "../settings";
import { fail, one } from "../trpc";
import { getEmployee } from "./leave";

type Employee = typeof employees.$inferSelect;
export const departmentHeadOf = async (name: string) => {
  const rows = await db.select({ id: employees.id, seniority: employees.seniority }).from(employees).innerJoin(departments, eq(employees.departmentId, departments.id)).where(and(eq(departments.name, name), ne(employees.status, "exited")));
  const rank = { lead: 3, senior: 2, mid: 1, junior: 0 };
  return rows.sort((a, b) => rank[b.seniority] - rank[a.seniority])[0]?.id ?? null;
};
const ownerId = async (owner: StepOwner, e: Employee) => {
  if (owner === "employee") return e.id;
  if (owner === "manager") return e.managerId;
  return departmentHeadOf({ hr: "Human Resources", it: "IT", finance: "Finance" }[owner]);
};

/** Turns a workflow template into real tasks with owners and dates. A level-specific template wins. */
export async function startWorkflow(employeeId: string, kind: "onboarding" | "offboarding", startOn: string, templateId?: string) {
  const e = await getEmployee(employeeId);
  const all = await db.select().from(workflowTemplates).where(eq(workflowTemplates.kind, kind));
  const t = templateId ? all.find((x) => x.id === templateId) : (all.find((x) => x.seniority === e.seniority) ?? all.find((x) => !x.seniority) ?? all[0]);
  if (!t) return fail(`There is no ${kind} template yet.`);
  const running = await db.select().from(workflowRuns).where(and(eq(workflowRuns.employeeId, employeeId), eq(workflowRuns.kind, kind)));
  if (running.length) return fail(`${e.name} already has an ${kind} checklist.`, "CONFLICT");
  const [run] = await db.insert(workflowRuns).values({ templateId: t.id, name: t.name, kind, employeeId, startOn }).returning();
  const rows = await Promise.all(
    t.steps.map(async (s) => ({ title: s.title, description: `${t.name} for ${e.name}`, workflowRunId: run.id, assigneeId: await ownerId(s.owner, e), dueOn: addDays(startOn, s.offsetDays), priority: "high" as const, source: "workflow", estimateHours: 1 })),
  );
  if (rows.length) await db.insert(tasks).values(rows);
  await notify(rows.map((r) => r.assigneeId ?? ""), { kind: "task", title: `New ${kind} tasks for ${e.name}`, body: t.name, href: "/onboarding" });
  return { run, count: rows.length };
}

/** Required courses plus the learning path for the department. */
export async function enrolRequired(employeeId: string, assignedById?: string | null) {
  const e = await getEmployee(employeeId);
  const required = (await db.select({ id: courses.id }).from(courses).where(and(eq(courses.required, true), eq(courses.published, true)))).map((c) => c.id);
  const paths = (await db.select().from(learningPaths)).filter((p) => p.departmentIds.includes(e.departmentId)).flatMap((p) => p.courseIds);
  const courseIds = [...new Set([...required, ...paths])];
  if (!courseIds.length) return 0;
  const rows = await db.insert(enrolments).values(courseIds.map((courseId) => ({ courseId, employeeId, assignedById, dueOn: addDays(today(), 30) }))).onConflictDoNothing().returning();
  if (rows.length) await notify(employeeId, { kind: "learning", title: `${rows.length} courses to finish`, body: "Your required training is ready.", href: "/learning" });
  return rows.length;
}

/** Gives a person the apps their department uses. */
export async function deployApps(employeeId: string) {
  const e = await getEmployee(employeeId);
  const hasReports = (await db.select({ id: employees.id }).from(employees).where(eq(employees.managerId, e.id)).limit(1)).length > 0;
  const mine = (await db.select().from(apps)).filter((a) => (!a.departmentIds.length || a.departmentIds.includes(e.departmentId)) && (!a.managerOnly || hasReports));
  if (!mine.length) return 0;
  return (await db.insert(appAccess).values(mine.map((a) => ({ appId: a.id, employeeId }))).onConflictDoNothing().returning()).length;
}

/** Probation check-ins at one, three and five months. */
export async function scheduleCheckins(employeeId: string) {
  const e = await getEmployee(employeeId);
  if (!e.managerId) return 0;
  const [t] = await db.select().from(questionTemplates).where(and(eq(questionTemplates.kind, "one_on_one"), eq(questionTemplates.name, "Probation check-in")));
  const days = [30, 90, 150].map((n) => addDays(e.joinedOn, n)).filter((d) => d > today()).map((d) => (weekday(d) === 5 ? addDays(d, 2) : weekday(d) === 6 ? addDays(d, 1) : d));
  if (!days.length) return 0;
  await db.insert(meetings).values(days.map((d, i) => ({ title: `Probation check-in ${i + 1}: ${e.name}`, hostId: e.managerId!, participantIds: [e.id], startsAt: instant(d, "11:00"), agenda: (t?.questions ?? []).map((q) => ({ q, a: "" })) })));
  await notify([e.managerId, e.id], { kind: "meeting", title: "Probation check-ins are booked", body: days.map(fmtDay).join(", "), href: "/one-on-ones" });
  return days.length;
}

/** Values a letter template can use, such as {{name}} or {{salary}}. */
export async function mergeFields(employeeId: string, extra: Record<string, string> = {}) {
  const e = await getEmployee(employeeId);
  const [[company], [dept], [site], manager, pay] = await Promise.all([
    db.select().from(companies).where(eq(companies.id, e.companyId)),
    db.select().from(departments).where(eq(departments.id, e.departmentId)),
    db.select().from(sites).where(eq(sites.id, e.siteId)),
    e.managerId ? getEmployee(e.managerId) : null,
    getSetting("pay"),
  ]);
  return {
    name: e.name, employee_id: e.code, title: e.title, department: dept.name, company: company.name, company_address: company.address, site: site.name, manager: manager?.name ?? "", email: e.email,
    joining_date: fmtDay(e.joinedOn), probation_end: fmtDay(e.probationEndsOn), salary: taka(e.gross), basic: taka(structure(e.gross, pay).basic), today: fmtDay(today()), ...extra,
  } as Record<string, string>;
}
export const fill = (body: string, values: Record<string, string>) => body.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, key: string) => values[key] ?? all);

export async function sendLetter(templateName: string, employeeId: string, senderId: string | null, extra: Record<string, string> = {}, subject = "", sentAt = new Date()) {
  const t = one(await db.select().from(signTemplates).where(eq(signTemplates.name, templateName)), `Template "${templateName}"`);
  const values = await mergeFields(employeeId, extra);
  const { sha256 } = await import("../crypto");
  const body = fill(t.body, values);
  const [r] = await db.insert(signRequests).values({ templateId: t.id, title: `${t.name}: ${values.name}`, subject: subject || `Please sign: ${t.name}`, message: "Please read the document and sign it.", body, aboutId: employeeId, createdById: senderId, status: "sent", createdAt: sentAt, sentAt, dueOn: addDays(today(), 7), hash: sha256(body) }).returning();
  await db.insert(signRecipients).values({ requestId: r.id, employeeId, name: values.name, email: values.email, status: "pending" });
  await db.insert(signEvents).values({ requestId: r.id, at: sentAt, actor: senderId ? (await getEmployee(senderId)).name : "Automation", action: "Sent", detail: `To ${values.name}` });
  await notify(employeeId, { kind: "sign", title: `Please sign: ${t.name}`, body: `Due ${fmtDay(r.dueOn)}`, href: `/esign/${r.id}` });
  return r;
}

export const logCareer = (employeeId: string, type: string, title: string, detail = "", byId: string | null = null, date = today()) => db.insert(employeeEvents).values({ employeeId, type, title, detail, byId, date });

export async function nextCode() {
  const [last] = await db.select({ code: employees.code }).from(employees).orderBy(desc(employees.code)).limit(1);
  return `RG-${String(Number(last?.code.slice(3) ?? 0) + 1).padStart(3, "0")}`;
}

/** Refuses a closed company. */
export async function assertOpen(companyId: string) {
  const c = one(await db.select().from(companies).where(eq(companies.id, companyId)), "Company");
  if (c.closed) fail(`${c.name} is closed. Open it on the Companies page first.`);
}
/** Refuses a department or site that the company does not use. */
export async function assertPlace(companyId: string, departmentId?: string, siteId?: string) {
  const [d, s] = await Promise.all([
    departmentId ? db.$count(companyDepartments, and(eq(companyDepartments.companyId, companyId), eq(companyDepartments.departmentId, departmentId))) : 1,
    siteId ? db.$count(companySites, and(eq(companySites.companyId, companyId), eq(companySites.siteId, siteId))) : 1,
  ]);
  if (!d) fail("This company does not have that department. Add it on the Companies page first.");
  if (!s) fail("This company does not use that site. Add it on the Companies page first.");
}

/** Creates the employee and a login that waits for a password. */
export async function addEmployee(values: typeof employees.$inferInsert, byId: string | null) {
  await assertOpen(values.companyId);
  await assertPlace(values.companyId, values.departmentId, values.siteId);
  const [e] = await db.insert(employees).values(values).returning();
  await logCareer(e.id, "joined", `Joined as ${e.title}`, "", byId, e.joinedOn);
  if (e.email) await db.insert(users).values({ email: e.email.toLowerCase(), roleId: "employee", employeeId: e.id }).onConflictDoNothing();
  return e;
}

export async function createTask(t: { title: string; assigneeId: string | null; dueOn: string; description?: string; source?: string; priority?: "low" | "medium" | "high" | "urgent" }) {
  const [row] = await db.insert(tasks).values({ source: "automation", ...t }).returning();
  await notify(t.assigneeId, { kind: "task", title: "New task for you", body: t.title, href: "/tasks" });
  return row;
}
export const hrTeam = () => holders("people.manage");
export const activePeople = (ids?: string[]) => db.select().from(employees).where(and(ne(employees.status, "exited"), ids ? inArray(employees.id, ids) : undefined));
export const newId = randomUUID;
