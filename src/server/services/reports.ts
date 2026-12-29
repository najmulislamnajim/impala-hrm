import { and, eq, gte } from "drizzle-orm";
import { attendanceDays, candidates, companies, courses, db, departments, employees, enrolments, expenses, hiringStages, jobs, leaveRequests, leaveTypes, sites, type ReportSpec } from "@/db";
import { addDays, dayOf, serviceLength, today } from "@/lib/dates";
import { avg, label, sum } from "@/lib/format";
import { setOf } from "@/lib/report-sets";
import { visibleIds } from "../scope";
import type { Viewer } from "../session";
import { fail } from "../trpc";

export type Cell = string | number | null;
export type ReportRow = Record<string, Cell>;

async function load(set: string, v: Viewer): Promise<ReportRow[]> {
  const def = setOf(set) ?? fail("Unknown data set.");
  if (def.needs && !(v.permissions as string[]).includes(def.needs)) fail("Your role does not allow this data.", "FORBIDDEN");
  const ids = await visibleIds(v);
  const base = await db.select({ e: employees, department: departments.name, company: companies.short, site: sites.name }).from(employees).innerJoin(departments, eq(employees.departmentId, departments.id)).innerJoin(companies, eq(employees.companyId, companies.id)).innerJoin(sites, eq(employees.siteId, sites.id));
  const who = new Map(base.filter((b) => !ids || ids.includes(b.e.id)).map((b) => [b.e.id, { name: b.e.name, department: b.department, company: b.company, site: b.site, e: b.e }]));
  const of = <T extends { employeeId: string }>(rows: T[], f: (r: T) => ReportRow) => rows.flatMap((r) => { const p = who.get(r.employeeId); return p ? [{ name: p.name, department: p.department, company: p.company, site: p.site, ...f(r) }] : []; });
  const gender = { F: "Women", M: "Men", O: "Not stated" };
  switch (set) {
    case "people": return [...who.values()].map(({ e, ...p }) => { const s = serviceLength(e.joinedOn, e.exitOn ?? today()); return { ...p, code: e.code, title: e.title, gender: gender[e.gender], status: label(e.status), employmentType: label(e.employmentType), seniority: label(e.seniority), joinedOn: e.joinedOn, years: Math.round((s.total / 12) * 10) / 10 }; });
    case "pay": return [...who.values()].filter((p) => p.e.status !== "exited").map(({ e, ...p }) => ({ ...p, seniority: label(e.seniority), gender: gender[e.gender], gross: e.gross }));
    case "leave": return of(await db.select({ employeeId: leaveRequests.employeeId, type: leaveTypes.name, status: leaveRequests.status, from: leaveRequests.from, to: leaveRequests.to, days: leaveRequests.days }).from(leaveRequests).innerJoin(leaveTypes, eq(leaveRequests.typeId, leaveTypes.id)), (r) => ({ type: r.type, status: label(r.status), from: r.from, to: r.to, days: r.days, month: r.from.slice(0, 7) }));
    case "attendance": return of(await db.select().from(attendanceDays).where(gte(attendanceDays.date, addDays(today(), -90))), (r) => ({ date: r.date, month: r.date.slice(0, 7), status: label(r.status), lateMin: r.lateMin, hours: Math.round(r.workedMin / 6) / 10 }));
    case "expenses": return of(await db.select().from(expenses), (r) => ({ category: r.category, status: label(r.status), date: r.date, month: r.date.slice(0, 7), amount: r.amount }));
    case "training": return of(await db.select({ employeeId: enrolments.employeeId, course: courses.title, dueOn: enrolments.dueOn, progress: enrolments.progress, done: enrolments.completedAt }).from(enrolments).innerJoin(courses, eq(enrolments.courseId, courses.id)), (r) => ({ course: r.course, dueOn: r.dueOn, progress: r.progress, state: r.done ? "Finished" : r.dueOn && r.dueOn < today() ? "Overdue" : r.progress ? "Started" : "Not started" }));
    default: return (await db.select({ c: candidates, job: jobs.title, stage: hiringStages.name }).from(candidates).innerJoin(jobs, eq(candidates.jobId, jobs.id)).leftJoin(hiringStages, and(eq(candidates.stageKey, hiringStages.key)))).map(({ c, job, stage }) => ({ name: c.name, job, stage: stage ?? "", source: c.source, status: label(c.status), month: dayOf(c.createdAt).slice(0, 7), score: c.score, experience: c.experience }));
  }
}

/** Runs a saved or unsaved report. Only fields the data set declares are ever returned. */
export async function runReport(spec: ReportSpec, v: Viewer): Promise<{ columns: string[]; rows: ReportRow[]; total: number }> {
  const def = setOf(spec.dataset) ?? fail("Unknown data set.");
  const known = (k: string) => k in def.fields;
  const filters = spec.filters.filter((f) => known(f.field) && f.value.trim());
  const rows = (await load(spec.dataset, v)).filter((r) => filters.every((f) => String(r[f.field] ?? "").toLowerCase().includes(f.value.trim().toLowerCase())));
  if (!spec.groupBy || !known(spec.groupBy)) {
    const columns = spec.columns.filter(known);
    return { columns, rows: rows.slice(0, 2000).map((r) => Object.fromEntries(columns.map((c) => [c, r[c] ?? null]))), total: rows.length };
  }
  const [fn, field] = spec.measure.split(":");
  const value = (xs: ReportRow[]) => { const n = xs.flatMap((x) => (typeof x[field] === "number" ? [x[field] as number] : [])); return fn === "sum" ? sum(n, (x) => x) : fn === "avg" ? Math.round(avg(n) * 10) / 10 : xs.length; };
  const groups = [...new Set(rows.map((r) => String(r[spec.groupBy] ?? "Not set")))].map((g) => ({ [spec.groupBy]: g, value: value(rows.filter((r) => String(r[spec.groupBy] ?? "Not set") === g)) }));
  const time = /^\d{4}-\d\d/.test(String(groups[0]?.[spec.groupBy] ?? ""));
  groups.sort((a, b) => (time ? String(a[spec.groupBy]).localeCompare(String(b[spec.groupBy])) : Number(b.value) - Number(a.value)));
  return { columns: [spec.groupBy, "value"], rows: groups, total: rows.length };
}
export const toCsv = (columns: string[], rows: ReportRow[]) => [columns, ...rows.map((r) => columns.map((c) => r[c] ?? ""))].map((l) => l.map((x) => { const s = String(x); const safe = /^[=+\-@\t]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe; }).join(",")).join("\n");
