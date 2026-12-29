import { boolean, doublePrecision, index, integer, pgTable, primaryKey, real, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { at, day, departments, employees, id, list, now, sites } from "./core";

export type Decision = "pending" | "approved" | "declined" | "cancelled";
const decision = () => ({
  status: text().$type<Decision>().notNull().default("pending"),
  decidedById: uuid().references(() => employees.id),
  decidedAt: at(),
  decisionNote: text().notNull().default(""),
  autoApproved: boolean().notNull().default(false),
  createdAt: now(),
});
const employeeId = () => uuid().notNull().references(() => employees.id);

/* ---------- time off ---------- */
export const leaveTypes = pgTable("leave_types", {
  id: id(),
  key: text().notNull().unique(),
  name: text().notNull(),
  color: text().notNull().default("sky"),
  paid: boolean().notNull().default(true),
  daysPerYear: integer().notNull(),
  /** Factories earn annual leave faster, so they can have their own number. */
  daysPerYearFactory: integer(),
  gender: text().$type<"any" | "F" | "M">().notNull().default("any"),
  minServiceMonths: integer().notNull().default(0),
  maxPerRequest: integer(),
  carryForward: integer().notNull().default(0),
  countsHolidays: boolean().notNull().default(false),
  policy: text().notNull().default(""),
  active: boolean().notNull().default(true),
});

export const leaveRequests = pgTable(
  "leave_requests",
  {
    id: id(),
    employeeId: employeeId(),
    typeId: uuid().notNull().references(() => leaveTypes.id),
    from: day().notNull(),
    to: day().notNull(),
    days: real().notNull(),
    halfDay: boolean().notNull().default(false),
    reason: text().notNull().default(""),
    ...decision(),
  },
  (t) => [index().on(t.employeeId, t.from)],
);

export const leaveAdjustments = pgTable("leave_adjustments", {
  id: id(),
  employeeId: employeeId(),
  typeId: uuid().notNull().references(() => leaveTypes.id),
  year: integer().notNull(),
  days: real().notNull(),
  note: text().notNull().default(""),
  createdAt: now(),
});

export const holidays = pgTable("holidays", { id: id(), date: day().notNull().unique(), name: text().notNull(), moon: boolean().notNull().default(false) });

/* ---------- attendance ---------- */
export const attendanceDays = pgTable(
  "attendance_days",
  {
    id: id(),
    employeeId: employeeId(),
    date: day().notNull(),
    inAt: at(),
    outAt: at(),
    method: text().$type<"web" | "mobile" | "fingerprint" | "face" | "correction">(),
    status: text().$type<"present" | "late" | "absent">().notNull().default("present"),
    lateMin: integer().notNull().default(0),
    workedMin: integer().notNull().default(0),
    /** Null when the device shared no location. */
    onSite: boolean(),
    lateReviewed: text().$type<"excused" | "confirmed">(),
  },
  (t) => [uniqueIndex().on(t.employeeId, t.date), index().on(t.date)],
);

export const attendanceEvents = pgTable("attendance_events", {
  id: id(),
  employeeId: employeeId(),
  at: now(),
  type: text().notNull(),
  detail: text().notNull().default(""),
  lat: doublePrecision(),
  lng: doublePrecision(),
  distanceM: integer(),
});

export const corrections = pgTable("attendance_corrections", {
  id: id(),
  employeeId: employeeId(),
  date: day().notNull(),
  inTime: text(),
  outTime: text(),
  reason: text().notNull(),
  ...decision(),
});

export const overtimeRequests = pgTable("overtime_requests", {
  id: id(),
  employeeId: employeeId(),
  date: day().notNull(),
  hours: real().notNull(),
  reason: text().notNull(),
  ...decision(),
});

export const shifts = pgTable("shifts", {
  id: id(),
  name: text().notNull(),
  code: text().notNull().unique(),
  start: text().notNull(),
  end: text().notNull(),
  color: text().notNull().default("sky"),
  night: boolean().notNull().default(false),
});

export const rotaEntries = pgTable(
  "rota_entries",
  {
    id: id(),
    employeeId: employeeId(),
    date: day().notNull(),
    /** Null means a day off. */
    shiftId: uuid().references(() => shifts.id),
    siteId: uuid().references(() => sites.id),
    published: boolean().notNull().default(false),
  },
  (t) => [uniqueIndex().on(t.employeeId, t.date), index().on(t.date)],
);

/** The smallest number of people each department needs on each shift. */
export const shiftNeeds = pgTable(
  "shift_needs",
  { departmentId: uuid().notNull().references(() => departments.id), shiftId: uuid().notNull().references(() => shifts.id), need: integer().notNull() },
  (t) => [primaryKey({ columns: [t.departmentId, t.shiftId] })],
);

export const timesheetApprovals = pgTable(
  "timesheet_approvals",
  { id: id(), employeeId: employeeId(), weekStart: day().notNull(), approvedById: uuid().references(() => employees.id), approvedAt: now() },
  (t) => [uniqueIndex().on(t.employeeId, t.weekStart)],
);

/* ---------- plants and compliance ---------- */
export const certTypes = pgTable("cert_types", { id: id(), key: text().notNull().unique(), name: text().notNull(), months: integer().notNull().default(12) });
export const areas = pgTable("production_areas", { id: id(), siteId: uuid().notNull().references(() => sites.id), name: text().notNull(), need: integer().notNull().default(1), certKeys: list() });
export const placements = pgTable("area_placements", { areaId: uuid().notNull().references(() => areas.id), employeeId: employeeId() }, (t) => [primaryKey({ columns: [t.areaId, t.employeeId] })]);
export const employeeCerts = pgTable(
  "employee_certs",
  { id: id(), employeeId: employeeId(), certKey: text().notNull(), expiresOn: day().notNull(), renewedAt: now() },
  (t) => [uniqueIndex().on(t.employeeId, t.certKey)],
);
export const licences = pgTable("licences", { id: id(), name: text().notNull(), siteId: uuid().references(() => sites.id), expiresOn: day().notNull(), note: text().notNull().default("") });
