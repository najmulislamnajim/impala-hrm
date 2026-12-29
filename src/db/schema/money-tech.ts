import { boolean, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { at, companies, day, departments, employees, files, id, ids, list, now } from "./core";
import type { Decision } from "./time";

const employeeId = () => uuid().notNull().references(() => employees.id);
const person = () => uuid().references(() => employees.id);

/* ---------- payroll ---------- */
export type PayLine = { key: string; label: string; amount: number };
export type RunKind = "salary" | "festival" | "profit_share";
export type RunStatus = "draft" | "checked" | "approved" | "paid";
export type RunTotals = { people: number; gross: number; deductions: number; net: number; employer: number };

export const payrollSchedules = pgTable("payroll_schedules", {
  id: id(),
  companyId: uuid().notNull().unique().references(() => companies.id),
  /** Day of the next month. */
  payDay: integer().notNull().default(5),
  cutoffDay: integer().notNull().default(28),
  remindDays: integer().notNull().default(3),
  checkerRole: text().notNull().default("finance"),
  approverRole: text().notNull().default("hr_admin"),
});
export const payrollRuns = pgTable(
  "payroll_runs",
  {
    id: id(),
    companyId: uuid().notNull().references(() => companies.id),
    month: text().notNull(),
    kind: text().$type<RunKind>().notNull().default("salary"),
    status: text().$type<RunStatus>().notNull().default("draft"),
    payOn: day().notNull(),
    version: integer().notNull().default(1),
    totals: jsonb().$type<RunTotals>().notNull(),
    createdById: person(),
    createdAt: now(),
    paidAt: at(),
  },
  (t) => [uniqueIndex().on(t.companyId, t.month, t.kind)],
);
/** One row for each calculation or approval step, so every change to a run can be traced. */
export const payrollHistory = pgTable("payroll_history", { id: id(), runId: uuid().notNull().references(() => payrollRuns.id, { onDelete: "cascade" }), version: integer().notNull(), action: text().notNull(), totals: jsonb().$type<RunTotals>().notNull(), note: text().notNull().default(""), byId: person(), at: now() });
export const payslips = pgTable(
  "payslips",
  {
    id: id(),
    runId: uuid().notNull().references(() => payrollRuns.id, { onDelete: "cascade" }),
    employeeId: employeeId(),
    earnings: jsonb().$type<PayLine[]>().notNull(),
    deductions: jsonb().$type<PayLine[]>().notNull(),
    employer: jsonb().$type<PayLine[]>().notNull().default([]),
    facts: jsonb().$type<Record<string, number>>().notNull().default({}),
    gross: integer().notNull(),
    net: integer().notNull(),
    sentAt: at(),
  },
  (t) => [uniqueIndex().on(t.runId, t.employeeId), index().on(t.employeeId)],
);

export const expenses = pgTable("expenses", {
  id: id(),
  employeeId: employeeId(),
  category: text().notNull(),
  amount: integer().notNull(),
  date: day().notNull(),
  note: text().notNull().default(""),
  vatReceipt: boolean().notNull().default(false),
  fileId: uuid().references(() => files.id),
  status: text().$type<Decision>().notNull().default("pending"),
  decidedById: person(),
  decidedAt: at(),
  decisionNote: text().notNull().default(""),
  autoApproved: boolean().notNull().default(false),
  /** Set once the claim has been paid with a salary run. */
  paidRunId: uuid().references(() => payrollRuns.id, { onDelete: "set null" }),
  createdAt: now(),
});
export const loans = pgTable("loans", {
  id: id(),
  employeeId: employeeId(),
  kind: text().notNull(),
  total: integer().notNull(),
  paid: integer().notNull().default(0),
  monthly: integer().notNull(),
  reason: text().notNull().default(""),
  status: text().$type<Decision>().notNull().default("pending"),
  decidedById: person(),
  createdAt: now(),
});
export const benefits = pgTable("benefits", { id: id(), name: text().notNull(), kind: text().notNull(), provider: text().notNull().default(""), description: text().notNull().default(""), employerCost: integer().notNull().default(0), employeeCost: integer().notNull().default(0), active: boolean().notNull().default(true) });
export const benefitEnrolments = pgTable("benefit_enrolments", { id: id(), benefitId: uuid().notNull().references(() => benefits.id), employeeId: employeeId(), startOn: day().notNull(), endOn: day() });

export type InvoiceItem = { description: string; qty: number; rate: number };
export const invoices = pgTable("invoices", {
  id: id(),
  number: text().notNull().unique(),
  companyId: uuid().notNull().references(() => companies.id),
  client: text().notNull(),
  clientEmail: text().notNull().default(""),
  clientAddress: text().notNull().default(""),
  issueOn: day().notNull(),
  dueOn: day().notNull(),
  items: jsonb().$type<InvoiceItem[]>().notNull(),
  vatRate: integer().notNull().default(15),
  total: integer().notNull(),
  notes: text().notNull().default(""),
  status: text().$type<"draft" | "sent" | "paid" | "void">().notNull().default("draft"),
  paidOn: day(),
});

/* ---------- tech ---------- */
export const devices = pgTable("devices", {
  id: id(),
  tag: text().notNull().unique(),
  name: text().notNull(),
  kind: text().notNull(),
  serial: text().notNull().default(""),
  os: text().notNull().default(""),
  status: text().$type<"in_stock" | "assigned" | "repair" | "lost" | "retired">().notNull().default("in_stock"),
  employeeId: person(),
  since: day(),
  purchasedOn: day(),
  warrantyUntil: day(),
  value: integer().notNull().default(0),
  diskEncrypted: boolean().notNull().default(false),
  screenLock: boolean().notNull().default(false),
  osUpdated: boolean().notNull().default(false),
  lastSeenAt: at(),
});
export const deviceEvents = pgTable("device_events", { id: id(), deviceId: uuid().notNull().references(() => devices.id, { onDelete: "cascade" }), at: now(), action: text().notNull(), detail: text().notNull().default(""), byId: person() });
export const apps = pgTable("apps", { id: id(), name: text().notNull(), vendor: text().notNull().default(""), category: text().notNull().default(""), version: text().notNull().default("1.0"), licences: integer().notNull().default(0), costPerSeat: integer().notNull().default(0), renewsOn: day(), departmentIds: ids(), managerOnly: boolean().notNull().default(false) });
export const appAccess = pgTable(
  "app_access",
  { id: id(), appId: uuid().notNull().references(() => apps.id, { onDelete: "cascade" }), employeeId: employeeId(), status: text().$type<"queued" | "installed" | "revoked">().notNull().default("queued"), version: text().notNull().default(""), lastUsedAt: at(), createdAt: now() },
  (t) => [uniqueIndex().on(t.appId, t.employeeId)],
);
export const integrations = pgTable("integrations", {
  key: text().primaryKey(),
  name: text().notNull(),
  category: text().notNull(),
  description: text().notNull().default(""),
  /** Secrets are encrypted before they are stored. */
  config: jsonb().$type<Record<string, string>>().notNull().default({}),
  status: text().$type<"off" | "connected" | "error">().notNull().default("off"),
  lastResult: text().notNull().default(""),
  lastAt: at(),
});

/* ---------- AI agent ---------- */
export const aiThreads = pgTable("ai_threads", { id: id(), employeeId: employeeId(), title: text().notNull().default("New chat"), updatedAt: now() });
export type AiCard = { type: "proposal"; actionId: string } | { type: "sources"; items: string[] };
export const aiMessages = pgTable("ai_messages", { id: id(), threadId: uuid().notNull().references(() => aiThreads.id, { onDelete: "cascade" }), role: text().$type<"user" | "assistant">().notNull(), body: text().notNull(), cards: jsonb().$type<AiCard[]>().notNull().default([]), at: now() });
/** Every lookup and change the assistant makes. Changes wait here until the person confirms. */
export const aiActions = pgTable("ai_actions", {
  id: id(),
  threadId: uuid().references(() => aiThreads.id, { onDelete: "set null" }),
  employeeId: employeeId(),
  tool: text().notNull(),
  title: text().notNull(),
  input: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  status: text().$type<"read" | "proposed" | "done" | "dismissed" | "failed">().notNull(),
  result: text().notNull().default(""),
  at: now(),
});
export const knowledge = pgTable("knowledge", { id: id(), title: text().notNull(), kind: text().$type<"faq" | "handbook" | "policy">().notNull().default("faq"), body: text().notNull(), active: boolean().notNull().default(true), updatedAt: now() });

/* ---------- reports ---------- */
export type ReportSpec = { dataset: string; columns: string[]; groupBy: string; measure: string; filters: { field: string; value: string }[]; chart: "table" | "bar" | "line" };
export const savedReports = pgTable("saved_reports", { id: id(), name: text().notNull(), spec: jsonb().$type<ReportSpec>().notNull(), schedule: text().$type<"none" | "weekly" | "monthly">().notNull().default("none"), createdById: person(), createdAt: now(), lastSentAt: at() });
export const loginDomains = pgTable("login_domains", { domain: text().primaryKey(), note: text().notNull().default("") });
export const teamGroups = pgTable("team_groups", { id: id(), name: text().notNull(), private: boolean().notNull().default(false), ownerId: person(), tags: list() });
export const teamGroupMembers = pgTable("team_group_members", { groupId: uuid().notNull().references(() => teamGroups.id, { onDelete: "cascade" }), employeeId: employeeId() }, (t) => [primaryKey({ columns: [t.groupId, t.employeeId] })]);
export const costBudgets = pgTable("cost_budgets", { id: id(), departmentId: uuid().notNull().references(() => departments.id), year: integer().notNull(), amount: integer().notNull() }, (t) => [uniqueIndex().on(t.departmentId, t.year)]);
