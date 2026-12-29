import { boolean, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { at, companies, day, departments, employees, files, id, ids, list, now, sites } from "./core";
import { signRequests } from "./work";

const employeeId = () => uuid().notNull().references(() => employees.id);
const person = () => uuid().references(() => employees.id);

/* ---------- wellbeing ---------- */
export const practitioners = pgTable("practitioners", {
  id: id(),
  name: text().notNull(),
  kind: text().$type<"therapist" | "coach">().notNull(),
  field: text().notNull(),
  bio: text().notNull().default(""),
  languages: list(),
  /** Weekly free hours, such as "1-18:00" for Monday at 6 PM. */
  slots: list(),
  active: boolean().notNull().default(true),
});
export const sessionBookings = pgTable(
  "wellbeing_sessions",
  {
    id: id(),
    practitionerId: uuid().notNull().references(() => practitioners.id),
    employeeId: employeeId(),
    startsAt: at().notNull(),
    mode: text().$type<"video" | "phone" | "in_person">().notNull(),
    status: text().$type<"booked" | "cancelled" | "done">().notNull().default("booked"),
    createdAt: now(),
  },
  (t) => [index().on(t.practitionerId, t.startsAt)],
);
export const moods = pgTable("moods", { id: id(), employeeId: employeeId(), date: day().notNull(), mood: integer().notNull(), productivity: integer().notNull(), note: text().notNull().default("") }, (t) => [uniqueIndex().on(t.employeeId, t.date)]);
export const resources = pgTable("wellbeing_resources", {
  id: id(),
  title: text().notNull(),
  kind: text().$type<"meditation" | "soundscape" | "article" | "event">().notNull(),
  minutes: integer().notNull().default(5),
  body: text().notNull().default(""),
  sound: text(),
  startsAt: at(),
  joinUrl: text().notNull().default(""),
});
export const resourceUse = pgTable("wellbeing_resource_use", { id: id(), resourceId: uuid().notNull().references(() => resources.id, { onDelete: "cascade" }), employeeId: employeeId(), kind: text().$type<"opened" | "rsvp">().notNull().default("opened"), at: now() });
/** Private to the employee. No admin screen reads this table. */
export const companionMessages = pgTable("companion_messages", { id: id(), employeeId: employeeId(), role: text().$type<"user" | "assistant">().notNull(), body: text().notNull(), at: now() });

/* ---------- learning ---------- */
export const courses = pgTable("courses", {
  id: id(),
  title: text().notNull(),
  description: text().notNull().default(""),
  category: text().notNull(),
  minutes: integer().notNull().default(20),
  language: text().notNull().default("English"),
  required: boolean().notNull().default(false),
  renewMonths: integer(),
  color: text().notNull().default("violet"),
  published: boolean().notNull().default(true),
  createdById: person(),
  updatedAt: now(),
});
export type Quiz = { q: string; options: string[]; answer: number }[];
export const lessons = pgTable("lessons", {
  id: id(),
  courseId: uuid().notNull().references(() => courses.id, { onDelete: "cascade" }),
  title: text().notNull(),
  kind: text().$type<"text" | "video" | "quiz">().notNull().default("text"),
  body: text().notNull().default(""),
  videoUrl: text().notNull().default(""),
  quiz: jsonb().$type<Quiz>().notNull().default([]),
  sort: integer().notNull().default(0),
});
export const enrolments = pgTable(
  "enrolments",
  {
    id: id(),
    courseId: uuid().notNull().references(() => courses.id, { onDelete: "cascade" }),
    employeeId: employeeId(),
    assignedById: person(),
    dueOn: day(),
    doneLessonIds: ids(),
    progress: integer().notNull().default(0),
    score: integer(),
    lastActiveAt: at(),
    completedAt: at(),
    createdAt: now(),
  },
  (t) => [uniqueIndex().on(t.courseId, t.employeeId)],
);
export const learningPaths = pgTable("learning_paths", { id: id(), name: text().notNull(), description: text().notNull().default(""), departmentIds: ids(), courseIds: ids() });

/* ---------- hiring ---------- */
export const jobs = pgTable("jobs", {
  id: id(),
  slug: text().notNull().unique(),
  title: text().notNull(),
  companyId: uuid().notNull().references(() => companies.id),
  departmentId: uuid().notNull().references(() => departments.id),
  siteId: uuid().notNull().references(() => sites.id),
  managerId: person(),
  grade: text().$type<"worker" | "staff">().notNull().default("staff"),
  seniority: text().$type<"junior" | "mid" | "senior" | "lead">().notNull().default("mid"),
  seats: integer().notNull().default(1),
  skills: list(),
  minExp: integer().notNull().default(0),
  salaryMin: integer().notNull().default(0),
  salaryMax: integer().notNull().default(0),
  description: text().notNull().default(""),
  status: text().$type<"draft" | "open" | "paused" | "closed">().notNull().default("draft"),
  channels: list(),
  openedOn: day(),
  closesOn: day(),
  createdAt: now(),
});
export const hiringStages = pgTable("hiring_stages", { id: id(), key: text().notNull().unique(), name: text().notNull(), color: text().notNull().default("violet"), sort: integer().notNull() });
export const candidates = pgTable(
  "candidates",
  {
    id: id(),
    jobId: uuid().notNull().references(() => jobs.id),
    stageKey: text().notNull(),
    name: text().notNull(),
    email: text().notNull().default(""),
    phone: text().notNull().default(""),
    gender: text().$type<"F" | "M" | "O">().notNull().default("O"),
    location: text().notNull().default(""),
    experience: integer().notNull().default(0),
    expectedSalary: integer().notNull().default(0),
    skills: list(),
    source: text().notNull().default("Careers page"),
    ownerId: person(),
    cvFileId: uuid().references(() => files.id),
    cvText: text().notNull().default(""),
    score: integer(),
    scoreNotes: list(),
    status: text().$type<"active" | "rejected" | "hired">().notNull().default("active"),
    employeeId: person(),
    createdAt: now(),
    movedAt: now(),
  },
  (t) => [index().on(t.jobId, t.stageKey)],
);
export const candidateEvents = pgTable("candidate_events", {
  id: id(),
  candidateId: uuid().notNull().references(() => candidates.id, { onDelete: "cascade" }),
  type: text().notNull(),
  body: text().notNull().default(""),
  fromStage: text(),
  toStage: text(),
  byId: person(),
  at: now(),
});
export const interviews = pgTable("interviews", {
  id: id(),
  candidateId: uuid().notNull().references(() => candidates.id, { onDelete: "cascade" }),
  startsAt: at().notNull(),
  durationMin: integer().notNull().default(45),
  interviewerIds: ids(),
  mode: text().$type<"in_person" | "meet" | "teams" | "phone">().notNull().default("in_person"),
  joinUrl: text().notNull().default(""),
  status: text().$type<"scheduled" | "done" | "cancelled">().notNull().default("scheduled"),
  rating: integer(),
  feedback: text().notNull().default(""),
});
export const offers = pgTable("offers", {
  id: id(),
  candidateId: uuid().notNull().references(() => candidates.id, { onDelete: "cascade" }),
  salary: integer().notNull(),
  startOn: day().notNull(),
  status: text().$type<"sent" | "accepted" | "declined">().notNull().default("sent"),
  signRequestId: uuid().references(() => signRequests.id),
  note: text().notNull().default(""),
  createdAt: now(),
});

/* ---------- Trustline: the server only ever holds ciphertext ---------- */
export const trustCases = pgTable("trust_cases", {
  id: id(),
  ref: text().notNull().unique(),
  category: text().notNull(),
  siteId: uuid().references(() => sites.id),
  anonymous: boolean().notNull().default(true),
  /** Hash of the reporter's secret code. It finds the case without revealing the reporter. */
  codeHash: text().notNull().unique(),
  /** The case key, wrapped for the committee and for the reporter's code. */
  committeeKey: text().notNull(),
  reporterKey: text().notNull(),
  stage: text().$type<"new" | "review" | "investigation" | "closed">().notNull().default("new"),
  severity: text().$type<"low" | "medium" | "high">().notNull().default("medium"),
  escalated: boolean().notNull().default(false),
  ownerId: person(),
  outcome: text().notNull().default(""),
  createdOn: day().notNull(),
});
export const trustMessages = pgTable("trust_messages", {
  id: id(),
  caseId: uuid().notNull().references(() => trustCases.id),
  sender: text().$type<"reporter" | "committee">().notNull(),
  /** Internal notes are never returned to the reporter. */
  internal: boolean().notNull().default(false),
  byId: person(),
  cipher: text().notNull(),
  fileCipher: text(),
  at: now(),
});
/** Append-only and hash-chained. A database trigger rejects updates and deletes. */
export const trustEvents = pgTable("trust_events", {
  id: id(),
  caseId: uuid().notNull().references(() => trustCases.id),
  seq: integer().notNull(),
  at: at().notNull(),
  actor: text().notNull(),
  action: text().notNull(),
  detail: text().notNull().default(""),
  prevHash: text().notNull(),
  hash: text().notNull(),
}, (t) => [uniqueIndex().on(t.caseId, t.seq)]);

/* ---------- managed services ---------- */
export type ServiceKey = "wellbeing" | "payroll" | "hr";
export const servicePartners = pgTable("service_partners", { id: id(), service: text().$type<ServiceKey>().notNull(), name: text().notNull(), title: text().notNull(), email: text().notNull().default(""), phone: text().notNull().default(""), bio: text().notNull().default("") });
export const serviceItems = pgTable("service_items", {
  id: id(),
  service: text().$type<ServiceKey>().notNull(),
  kind: text().notNull(),
  title: text().notNull(),
  detail: text().notNull().default(""),
  status: text().$type<"planned" | "in_progress" | "done">().notNull().default("planned"),
  dueOn: day(),
  requestedById: person(),
  reply: text().notNull().default(""),
  createdAt: now(),
});
export const stressAssessments = pgTable("stress_assessments", { id: id(), departmentId: uuid().notNull().references(() => departments.id), scores: jsonb().$type<Record<string, number>>().notNull(), actions: text().notNull().default(""), byId: person(), date: day().notNull() });
export const disciplinaryCases = pgTable("disciplinary_cases", {
  id: id(),
  employeeId: employeeId(),
  subject: text().notNull(),
  detail: text().notNull().default(""),
  stage: text().$type<"show_cause" | "reply" | "hearing" | "decision" | "closed">().notNull().default("show_cause"),
  outcome: text().notNull().default(""),
  replyDueOn: day(),
  history: jsonb().$type<{ at: string; by: string; text: string }[]>().notNull().default([]),
  createdAt: now(),
});
export const eventRsvps = pgTable("event_rsvps", { resourceId: uuid().notNull().references(() => resources.id, { onDelete: "cascade" }), employeeId: employeeId() }, (t) => [primaryKey({ columns: [t.resourceId, t.employeeId] })]);
