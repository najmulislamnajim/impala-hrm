/** Every permission in the product. Admin > Roles edits these for each role. */
export const PERMISSIONS = [
  { group: "People", items: [["people.manage", "Add and edit employees"], ["people.salary", "See salaries and tax details"], ["people.transfer", "Move people between companies"], ["companies.manage", "Add and edit companies, departments and sites"]] },
  { group: "Documents", items: [["documents.manage", "Manage documents, policies and links"], ["esign.send", "Send documents for signature"]] },
  { group: "Time", items: [["leave.approve", "Approve time off"], ["leave.manage", "Edit leave policies, balances and holidays"], ["attendance.approve", "Approve corrections, overtime and late arrivals"], ["rota.manage", "Plan shifts and production areas"]] },
  { group: "Work", items: [["tasks.team", "Assign tasks to others"], ["automations.manage", "Edit automations and workflow templates"], ["onboarding.manage", "Run onboarding and exits"]] },
  { group: "Growth", items: [["performance.manage", "Manage company goals, KPIs and review cycles"], ["performance.team", "Review and set goals for the team"], ["surveys.manage", "Build and send surveys"], ["learning.manage", "Build courses and assign training"]] },
  { group: "Hiring", items: [["hiring.manage", "Manage jobs, candidates and offers"], ["hiring.interview", "See candidates and give interview feedback"]] },
  { group: "Money", items: [["payroll.manage", "Prepare payroll"], ["payroll.approve", "Approve and pay payroll"], ["expenses.approve", "Approve expenses and loans"], ["invoices.manage", "Create and manage invoices"], ["benefits.manage", "Manage benefits"]] },
  { group: "Care", items: [["wellbeing.insights", "See group wellbeing figures"], ["trustline.cases", "Open Trustline cases"]] },
  { group: "Company", items: [["reports.view", "See reports and build custom ones"], ["compliance.manage", "Labour law, licences and settlements"], ["tech.manage", "Manage devices, apps and integrations"], ["services.manage", "Work with service partners"], ["ai.manage", "Set up the AI assistant and its knowledge"], ["admin.roles", "Edit roles and user access"], ["admin.audit", "Read the audit trail"], ["admin.settings", "Edit company settings"]] },
] as const satisfies readonly { group: string; items: readonly (readonly [string, string])[] }[];

export type Permission = (typeof PERMISSIONS)[number]["items"][number][0];
export const ALL_PERMISSIONS = PERMISSIONS.flatMap((g) => g.items.map((i) => i[0])) as Permission[];
export const can = (granted: readonly string[], p: Permission) => granted.includes(p);
