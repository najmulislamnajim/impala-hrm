import { sql } from "drizzle-orm";
import { type AnyPgColumn, boolean, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/* Column helpers shared by every schema file. Money is stored as whole taka. */
export const id = () => uuid().primaryKey().defaultRandom();
export const at = () => timestamp({ withTimezone: true });
export const now = () => timestamp({ withTimezone: true }).notNull().defaultNow();
export const day = () => date({ mode: "string" });
export const list = () => text().array().notNull().default(sql`'{}'::text[]`);
export const ids = () => uuid().array().notNull().default(sql`'{}'::uuid[]`);

export const companies = pgTable("companies", {
  id: id(),
  name: text().notNull(),
  short: text().notNull(),
  work: text().notNull().default(""),
  address: text().notNull().default(""),
  color: text().notNull().default("violet"),
  netProfit: integer().notNull().default(0),
  phone: text().notNull().default(""),
  email: text().notNull().default(""),
  website: text().notNull().default(""),
  tradeLicence: text().notNull().default(""),
  /** VAT registration (BIN). */
  bin: text().notNull().default(""),
  /** A closed company takes no new people. Its history stays. */
  closed: boolean().notNull().default(false),
});

export const sites = pgTable("sites", {
  id: id(),
  name: text().notNull(),
  address: text().notNull().default(""),
  weekend: integer().array().notNull().default(sql`'{5}'::int[]`),
  startTime: text().notNull().default("09:00"),
  endTime: text().notNull().default("18:00"),
  graceMin: integer().notNull().default(15),
  lat: doublePrecision(),
  lng: doublePrecision(),
  radiusM: integer().notNull().default(200),
  isFactory: boolean().notNull().default(false),
});

/** One shared list of names, so a department can be compared across companies. */
export const departments = pgTable("departments", { id: id(), name: text().notNull().unique() });

/** The departments and sites each company uses. */
export const companyDepartments = pgTable(
  "company_departments",
  { companyId: uuid().notNull().references(() => companies.id, { onDelete: "cascade" }), departmentId: uuid().notNull().references(() => departments.id, { onDelete: "cascade" }) },
  (t) => [primaryKey({ columns: [t.companyId, t.departmentId] })],
);
export const companySites = pgTable(
  "company_sites",
  { companyId: uuid().notNull().references(() => companies.id, { onDelete: "cascade" }), siteId: uuid().notNull().references(() => sites.id, { onDelete: "cascade" }) },
  (t) => [primaryKey({ columns: [t.companyId, t.siteId] })],
);

export const roles = pgTable("roles", {
  id: text().primaryKey(),
  name: text().notNull(),
  description: text().notNull().default(""),
  /** Whose records the role can open: everyone, own team, or only their own. */
  scope: text().$type<"all" | "team" | "self">().notNull().default("self"),
  includeIndirect: boolean().notNull().default(false),
  permissions: jsonb().$type<string[]>().notNull().default([]),
  isSystem: boolean().notNull().default(false),
});

export const employees = pgTable(
  "employees",
  {
    id: id(),
    code: text().notNull().unique(),
    name: text().notNull(),
    nameBn: text().notNull().default(""),
    gender: text().$type<"F" | "M" | "O">().notNull(),
    companyId: uuid().notNull().references(() => companies.id),
    departmentId: uuid().notNull().references(() => departments.id),
    siteId: uuid().notNull().references(() => sites.id),
    title: text().notNull(),
    titleBn: text().notNull().default(""),
    managerId: uuid().references((): AnyPgColumn => employees.id),
    joinedOn: day().notNull(),
    probationEndsOn: day(),
    exitOn: day(),
    exitReason: text(),
    /** Only workers earn overtime and the attendance bonus. */
    grade: text().$type<"worker" | "staff">().notNull().default("staff"),
    seniority: text().$type<"junior" | "mid" | "senior" | "lead">().notNull().default("mid"),
    employmentType: text().$type<"permanent" | "contract" | "hourly">().notNull().default("permanent"),
    gross: integer().notNull().default(0),
    hourlyRate: integer().notNull().default(0),
    payMethod: text().$type<"bank" | "bkash" | "nagad">().notNull().default("bank"),
    payAccount: text().notNull().default(""),
    email: text().notNull().default(""),
    phone: text().notNull().default(""),
    dob: day(),
    blood: text().notNull().default(""),
    nid: text().notNull().default(""),
    tin: text().notNull().default(""),
    address: text().notNull().default(""),
    emergencyName: text().notNull().default(""),
    emergencyPhone: text().notNull().default(""),
    skills: list(),
    languages: list(),
    interests: list(),
    pf: boolean().notNull().default(false),
    taxInvestment: integer().notNull().default(0),
    status: text().$type<"active" | "probation" | "exited">().notNull().default("active"),
    bio: text().notNull().default(""),
    createdAt: now(),
  },
  (t) => [index().on(t.managerId), index().on(t.companyId), index().on(t.departmentId)],
);

/** Career history: joining, transfers, promotions, increments and exits. */
export const employeeEvents = pgTable("employee_events", {
  id: id(),
  employeeId: uuid().notNull().references(() => employees.id),
  date: day().notNull(),
  type: text().notNull(),
  title: text().notNull(),
  detail: text().notNull().default(""),
  byId: uuid().references(() => employees.id),
});

export const users = pgTable("users", {
  id: id(),
  email: text().notNull().unique(),
  passwordHash: text(),
  roleId: text().notNull().references(() => roles.id),
  employeeId: uuid().notNull().unique().references(() => employees.id),
  active: boolean().notNull().default(true),
  failedLogins: integer().notNull().default(0),
  lockedUntil: at(),
  lastLoginAt: at(),
});

export const sessions = pgTable("sessions", {
  /** SHA-256 of the cookie token. The token itself is never stored. */
  id: text().primaryKey(),
  userId: uuid().notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: now(),
  expiresAt: at().notNull(),
  ip: text().notNull().default(""),
  userAgent: text().notNull().default(""),
});

/** Append-only. A database trigger rejects updates and deletes. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    at: now(),
    actorId: uuid(),
    actorName: text().notNull().default("System"),
    source: text().$type<"web" | "ai" | "automation" | "system">().notNull().default("web"),
    module: text().notNull(),
    action: text().notNull(),
    summary: text().notNull().default(""),
    entityId: text(),
    meta: jsonb().$type<Record<string, unknown>>(),
  },
  (t) => [index().on(t.at), index().on(t.module)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    employeeId: uuid().notNull().references(() => employees.id),
    kind: text().notNull().default("info"),
    title: text().notNull(),
    body: text().notNull().default(""),
    href: text().notNull().default("/"),
    readAt: at(),
    createdAt: now(),
    /** Stops a scheduled reminder from being sent twice. */
    dedupe: text(),
  },
  (t) => [index().on(t.employeeId, t.createdAt), uniqueIndex().on(t.employeeId, t.dedupe)],
);

/** Messages for outside channels. They stay queued until that channel has working settings. */
export const outbox = pgTable("outbox", {
  id: id(),
  channel: text().$type<"email" | "slack" | "teams">().notNull(),
  recipient: text().notNull(),
  subject: text().notNull().default(""),
  body: text().notNull(),
  status: text().$type<"queued" | "sent" | "failed">().notNull().default("queued"),
  error: text(),
  createdAt: now(),
  sentAt: at(),
});

export const files = pgTable("files", {
  id: id(),
  name: text().notNull(),
  mime: text().notNull(),
  size: integer().notNull(),
  path: text().notNull(),
  scope: text().notNull().default("general"),
  uploadedById: uuid().references(() => employees.id),
  createdAt: now(),
});

export const settings = pgTable("settings", { key: text().primaryKey(), value: jsonb().$type<Record<string, unknown>>().notNull() });

export const announcements = pgTable("announcements", {
  id: id(),
  title: text().notNull(),
  body: text().notNull(),
  byId: uuid().references(() => employees.id),
  createdAt: now(),
});

export const approvalRules = pgTable("approval_rules", {
  id: id(),
  name: text().notNull(),
  entity: text().$type<"leave" | "expense" | "overtime" | "correction">().notNull(),
  /** Approve automatically at or below this many days, taka or hours. */
  limit: integer().notNull(),
  grade: text().$type<"any" | "worker" | "staff">().notNull().default("any"),
  active: boolean().notNull().default(true),
  runs: integer().notNull().default(0),
});

export const workforcePlan = pgTable("workforce_plan", {
  id: id(),
  companyId: uuid().notNull().references(() => companies.id),
  departmentId: uuid().notNull().references(() => departments.id),
  title: text().notNull(),
  planned: integer().notNull(),
  salary: integer().notNull().default(0),
  neededBy: day(),
  note: text().notNull().default(""),
});
