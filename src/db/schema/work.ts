import { boolean, index, integer, jsonb, pgTable, primaryKey, real, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { at, day, departments, employees, files, id, ids, list, now } from "./core";

const employeeId = () => uuid().notNull().references(() => employees.id);
const person = () => uuid().references(() => employees.id);

/* ---------- tasks and workflows ---------- */
export const projects = pgTable("projects", {
  id: id(),
  name: text().notNull(),
  description: text().notNull().default(""),
  ownerId: person(),
  color: text().notNull().default("violet"),
  dueOn: day(),
  status: text().$type<"active" | "done" | "on_hold">().notNull().default("active"),
});

export const milestones = pgTable("milestones", {
  id: id(),
  projectId: uuid().notNull().references(() => projects.id, { onDelete: "cascade" }),
  title: text().notNull(),
  dueOn: day(),
  doneAt: at(),
});

export type StepOwner = "hr" | "manager" | "it" | "finance" | "employee";
export type WorkflowStep = { title: string; owner: StepOwner; offsetDays: number };

export const workflowTemplates = pgTable("workflow_templates", {
  id: id(),
  name: text().notNull(),
  kind: text().$type<"onboarding" | "offboarding">().notNull(),
  /** Null works for every level. */
  seniority: text().$type<"junior" | "mid" | "senior" | "lead">(),
  steps: jsonb().$type<WorkflowStep[]>().notNull().default([]),
});

export const workflowRuns = pgTable("workflow_runs", {
  id: id(),
  templateId: uuid().references(() => workflowTemplates.id),
  name: text().notNull(),
  kind: text().$type<"onboarding" | "offboarding">().notNull(),
  employeeId: employeeId(),
  startOn: day().notNull(),
  createdAt: now(),
});

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    title: text().notNull(),
    description: text().notNull().default(""),
    projectId: uuid().references(() => projects.id),
    milestoneId: uuid().references(() => milestones.id),
    workflowRunId: uuid().references(() => workflowRuns.id),
    goalId: uuid(),
    assigneeId: person(),
    createdById: person(),
    priority: text().$type<"low" | "medium" | "high" | "urgent">().notNull().default("medium"),
    status: text().$type<"todo" | "in_progress" | "blocked" | "done">().notNull().default("todo"),
    blocker: text().notNull().default(""),
    dueOn: day(),
    estimateHours: real().notNull().default(2),
    source: text().notNull().default("manual"),
    createdAt: now(),
    completedAt: at(),
  },
  (t) => [index().on(t.assigneeId, t.status)],
);

export const taskComments = pgTable("task_comments", {
  id: id(),
  taskId: uuid().notNull().references(() => tasks.id, { onDelete: "cascade" }),
  authorId: person(),
  kind: text().$type<"comment" | "note" | "feedback">().notNull().default("comment"),
  body: text().notNull(),
  createdAt: now(),
});

/* ---------- automations ---------- */
export type AutomationAction = { type: string; params: Record<string, string> };
export const automationRules = pgTable("automation_rules", {
  id: id(),
  name: text().notNull(),
  trigger: text().notNull(),
  /** Every filled field must match the event payload. */
  conditions: jsonb().$type<Record<string, string>>().notNull().default({}),
  actions: jsonb().$type<AutomationAction[]>().notNull().default([]),
  active: boolean().notNull().default(true),
  runs: integer().notNull().default(0),
  lastRunAt: at(),
});
export const automationRuns = pgTable("automation_runs", {
  id: id(),
  ruleId: uuid().references(() => automationRules.id, { onDelete: "cascade" }),
  trigger: text().notNull(),
  subject: text().notNull().default(""),
  status: text().$type<"ok" | "failed">().notNull(),
  log: jsonb().$type<string[]>().notNull().default([]),
  at: now(),
});

/* ---------- documents, policies and links ---------- */
export const docFolders = pgTable("doc_folders", { id: id(), name: text().notNull().unique(), color: text().notNull().default("violet") });
export type DocAccess = "all" | "managers" | "hr" | "departments" | "people";
export const documents = pgTable("documents", {
  id: id(),
  title: text().notNull(),
  folderId: uuid().notNull().references(() => docFolders.id),
  description: text().notNull().default(""),
  tags: list(),
  access: text().$type<DocAccess>().notNull().default("all"),
  accessIds: ids(),
  /** Set when the document belongs to one employee's file. */
  employeeId: person(),
  ownerId: person(),
  version: integer().notNull().default(1),
  archivedAt: at(),
  createdAt: now(),
  updatedAt: now(),
});
export const documentVersions = pgTable("document_versions", {
  id: id(),
  documentId: uuid().notNull().references(() => documents.id, { onDelete: "cascade" }),
  version: integer().notNull(),
  fileId: uuid().notNull().references(() => files.id),
  note: text().notNull().default(""),
  text: text().notNull().default(""),
  byId: person(),
  createdAt: now(),
});
export const policies = pgTable("policies", {
  id: id(),
  title: text().notNull(),
  category: text().notNull().default("General"),
  body: text().notNull().default(""),
  status: text().$type<"draft" | "review" | "published">().notNull().default("draft"),
  version: integer().notNull().default(1),
  ownerId: person(),
  requiresAck: boolean().notNull().default(true),
  reviewOn: day(),
  publishedAt: at(),
  updatedAt: now(),
});
export const policyVersions = pgTable("policy_versions", {
  id: id(),
  policyId: uuid().notNull().references(() => policies.id, { onDelete: "cascade" }),
  version: integer().notNull(),
  body: text().notNull(),
  byId: person(),
  createdAt: now(),
});
export const policyAcks = pgTable("policy_acks", { policyId: uuid().notNull().references(() => policies.id, { onDelete: "cascade" }), version: integer().notNull(), employeeId: employeeId(), at: now() }, (t) => [
  primaryKey({ columns: [t.policyId, t.version, t.employeeId] }),
]);
export const usefulLinks = pgTable("useful_links", { id: id(), title: text().notNull(), url: text().notNull(), category: text().notNull().default("General"), description: text().notNull().default(""), pinned: boolean().notNull().default(false) });

/* ---------- eSignatures ---------- */
export const signTemplates = pgTable("sign_templates", { id: id(), name: text().notNull(), category: text().notNull().default("General"), body: text().notNull(), builtin: boolean().notNull().default(false), updatedAt: now() });
export const signRequests = pgTable("sign_requests", {
  id: id(),
  templateId: uuid().references(() => signTemplates.id, { onDelete: "set null" }),
  title: text().notNull(),
  subject: text().notNull().default(""),
  message: text().notNull().default(""),
  body: text().notNull(),
  /** The employee whose details fill the letter. */
  aboutId: person(),
  createdById: person(),
  status: text().$type<"draft" | "sent" | "completed" | "declined" | "cancelled">().notNull().default("draft"),
  dueOn: day(),
  hash: text(),
  createdAt: now(),
  updatedAt: now(),
  sentAt: at(),
  completedAt: at(),
});
export const signRecipients = pgTable("sign_recipients", {
  id: id(),
  requestId: uuid().notNull().references(() => signRequests.id, { onDelete: "cascade" }),
  /** Null for people outside the company, who sign through a private link. */
  employeeId: person(),
  name: text().notNull(),
  email: text().notNull().default(""),
  sort: integer().notNull().default(1),
  status: text().$type<"waiting" | "pending" | "viewed" | "signed" | "declined">().notNull().default("waiting"),
  tokenHash: text(),
  signature: text(),
  signedName: text(),
  signedAt: at(),
  ip: text(),
});
export const signEvents = pgTable("sign_events", {
  id: id(),
  requestId: uuid().notNull().references(() => signRequests.id, { onDelete: "cascade" }),
  at: now(),
  actor: text().notNull(),
  action: text().notNull(),
  detail: text().notNull().default(""),
});

/* ---------- 1:1 meetings ---------- */
export const questionTemplates = pgTable("question_templates", {
  id: id(),
  name: text().notNull(),
  kind: text().$type<"one_on_one" | "review">().notNull(),
  questions: jsonb().$type<string[]>().notNull().default([]),
  /** Scored on a 1 to 5 scale. Used by reviews. */
  criteria: jsonb().$type<{ name: string; weight: number }[]>().notNull().default([]),
  builtin: boolean().notNull().default(false),
});
export const meetings = pgTable(
  "meetings",
  {
    id: id(),
    seriesId: uuid(),
    title: text().notNull(),
    hostId: employeeId(),
    participantIds: ids(),
    startsAt: at().notNull(),
    durationMin: integer().notNull().default(30),
    repeatDays: integer().notNull().default(0),
    status: text().$type<"scheduled" | "completed" | "cancelled">().notNull().default("scheduled"),
    provider: text().$type<"in_person" | "meet" | "teams">().notNull().default("in_person"),
    joinUrl: text().notNull().default(""),
    agenda: jsonb().$type<{ q: string; a: string }[]>().notNull().default([]),
    notes: text().notNull().default(""),
    createdAt: now(),
  },
  (t) => [index().on(t.startsAt)],
);
export const meetingActions = pgTable("meeting_actions", {
  id: id(),
  meetingId: uuid().notNull().references(() => meetings.id, { onDelete: "cascade" }),
  text: text().notNull(),
  ownerId: person(),
  dueOn: day(),
  done: boolean().notNull().default(false),
});

/* ---------- performance ---------- */
export type GoalStatus = "on_track" | "at_risk" | "achieved";
export const goals = pgTable("goals", {
  id: id(),
  title: text().notNull(),
  description: text().notNull().default(""),
  level: text().$type<"company" | "department" | "team" | "individual">().notNull(),
  parentId: uuid(),
  ownerId: person(),
  departmentId: uuid().references(() => departments.id),
  metric: text().notNull().default("Progress"),
  unit: text().notNull().default("%"),
  startValue: real().notNull().default(0),
  target: real().notNull().default(100),
  current: real().notNull().default(0),
  /** Share of the parent goal, used in the roll-up. */
  weight: integer().notNull().default(1),
  status: text().$type<GoalStatus>().notNull().default("on_track"),
  timeframe: text().$type<"Q1" | "Q2" | "Q3" | "Q4" | "Annual">().notNull().default("Annual"),
  year: integer().notNull(),
  dueOn: day(),
  createdAt: now(),
});
export const goalUpdates = pgTable("goal_updates", { id: id(), goalId: uuid().notNull().references(() => goals.id, { onDelete: "cascade" }), value: real().notNull(), note: text().notNull().default(""), byId: person(), at: now() });

export const kpis = pgTable("kpis", {
  id: id(),
  name: text().notNull(),
  description: text().notNull().default(""),
  kind: text().$type<"quantitative" | "qualitative">().notNull().default("quantitative"),
  unit: text().notNull().default(""),
  target: real().notNull(),
  higherIsBetter: boolean().notNull().default(true),
  frequency: text().$type<"weekly" | "monthly" | "quarterly">().notNull().default("monthly"),
  /** An automatic KPI reads this live source. Null means values are typed in. */
  source: text(),
  ownerId: person(),
  departmentId: uuid().references(() => departments.id),
  industryAverage: real(),
  alertBelow: real(),
  alertAbove: real(),
});
export const kpiValues = pgTable("kpi_values", { id: id(), kpiId: uuid().notNull().references(() => kpis.id, { onDelete: "cascade" }), period: day().notNull(), value: real().notNull(), note: text().notNull().default("") }, (t) => [uniqueIndex().on(t.kpiId, t.period)]);

export const reviewCycles = pgTable("review_cycles", {
  id: id(),
  name: text().notNull(),
  type: text().$type<"quarterly" | "mid_year" | "annual" | "probation">().notNull(),
  templateId: uuid().notNull().references(() => questionTemplates.id),
  startsOn: day().notNull(),
  dueOn: day().notNull(),
  peers: boolean().notNull().default(true),
  status: text().$type<"active" | "closed">().notNull().default("active"),
});
export const reviews = pgTable("reviews", {
  id: id(),
  cycleId: uuid().notNull().references(() => reviewCycles.id, { onDelete: "cascade" }),
  employeeId: employeeId(),
  managerId: person(),
  status: text().$type<"open" | "completed">().notNull().default("open"),
  score: real(),
  strengths: text().notNull().default(""),
  growth: text().notNull().default(""),
  summary: text().notNull().default(""),
  goalIds: ids(),
  kpiIds: ids(),
  completedAt: at(),
});
export const reviewResponses = pgTable("review_responses", {
  id: id(),
  reviewId: uuid().notNull().references(() => reviews.id, { onDelete: "cascade" }),
  reviewerId: employeeId(),
  relation: text().$type<"self" | "manager" | "peer" | "report">().notNull(),
  ratings: jsonb().$type<Record<string, number>>().notNull().default({}),
  answers: jsonb().$type<Record<string, string>>().notNull().default({}),
  submittedAt: at(),
});

export type SurveyQuestion = { id: string; type: "rating" | "choice" | "text"; text: string; options?: string[] };
export type Audience = { type: "all" | "departments" | "team"; ids: string[] };
export const surveys = pgTable("surveys", {
  id: id(),
  title: text().notNull(),
  description: text().notNull().default(""),
  kind: text().$type<"survey" | "pulse">().notNull().default("survey"),
  /** Surveys that share a series can be compared cycle by cycle. */
  series: text(),
  questions: jsonb().$type<SurveyQuestion[]>().notNull().default([]),
  anonymous: boolean().notNull().default(true),
  audience: jsonb().$type<Audience>().notNull().default({ type: "all", ids: [] }),
  status: text().$type<"draft" | "live" | "closed" | "template">().notNull().default("draft"),
  dueOn: day(),
  createdById: person(),
  launchedAt: at(),
  createdAt: now(),
});
export const surveyInvites = pgTable("survey_invites", { surveyId: uuid().notNull().references(() => surveys.id, { onDelete: "cascade" }), employeeId: employeeId(), completed: boolean().notNull().default(false) }, (t) => [primaryKey({ columns: [t.surveyId, t.employeeId] })]);
export const surveyResponses = pgTable("survey_responses", {
  id: id(),
  surveyId: uuid().notNull().references(() => surveys.id, { onDelete: "cascade" }),
  /** Always null when the survey is anonymous. */
  employeeId: person(),
  departmentId: uuid().references(() => departments.id),
  answers: jsonb().$type<Record<string, string | number>>().notNull(),
});
