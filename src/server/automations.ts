import { eq, sql } from "drizzle-orm";
import { announcements, automationRules, automationRuns, db, type AutomationAction } from "@/db";
import { addDays, today } from "@/lib/dates";
import { ACTION_NAMES, TRIGGER_NAMES, type Trigger } from "@/lib/automation-options";
import { audit } from "./audit";
import { notify, notifyDepartment, notifyHolders, queueEmail } from "./notify";

export type Payload = { subject: string; employeeId?: string | null; managerId?: string | null; startOn?: string } & Record<string, unknown>;

/** Runs every active rule for an event. A failed step is logged and never breaks the change that raised it. */
export async function emit(trigger: Trigger, payload: Payload) {
  const rules = await db.select().from(automationRules).where(eq(automationRules.trigger, trigger));
  for (const rule of rules) {
    if (!rule.active || !Object.entries(rule.conditions).every(([k, v]) => !v || String(payload[k] ?? "") === v)) continue;
    const log: string[] = [];
    let status: "ok" | "failed" = "ok";
    for (const action of rule.actions) {
      try {
        log.push(await perform(action, payload));
      } catch (e) {
        status = "failed";
        log.push(`${ACTION_NAMES[action.type as keyof typeof ACTION_NAMES] ?? action.type}: ${e instanceof Error ? e.message : "failed"}`);
      }
    }
    await db.insert(automationRuns).values({ ruleId: rule.id, trigger, subject: payload.subject, status, log });
    await db.update(automationRules).set({ runs: sql`${automationRules.runs} + 1`, lastRunAt: new Date() }).where(eq(automationRules.id, rule.id));
    await audit({ actorName: "Automation", source: "automation", module: "automations", action: rule.name, summary: `${TRIGGER_NAMES[trigger]}: ${payload.subject}`, entityId: rule.id });
  }
}

async function perform({ type, params }: AutomationAction, p: Payload): Promise<string> {
  // Loaded here because these services raise events themselves.
  const people = await import("./services/people");
  const person = p.employeeId ? (await people.activePeople([p.employeeId]))[0] : undefined;
  const text = (s = "") => s.replaceAll("{{subject}}", p.subject).replaceAll("{{name}}", person?.name ?? p.subject);
  const need = () => {
    if (!person) throw new Error("no employee is linked to this event");
    return person;
  };
  const note = { kind: "automation", title: text(params.title) || p.subject, body: text(params.body) || p.subject, href: params.href || "/" };
  switch (type) {
    case "notify_employee":
      return `Told ${need().name}: ${await notify(need().id, note)} sent`;
    case "notify_manager":
      return `Told the manager: ${await notify(p.managerId ?? person?.managerId, note)} sent`;
    case "notify_department":
      return `Told ${params.department}: ${await notifyDepartment(params.department, note)} sent`;
    case "notify_permission":
      return `Told ${await notifyHolders(params.permission, note)} people`;
    case "start_onboarding":
      return `Created ${(await people.startWorkflow(need().id, "onboarding", p.startOn ?? need().joinedOn)).count} onboarding tasks`;
    case "start_offboarding":
      return `Created ${(await people.startWorkflow(need().id, "offboarding", p.startOn ?? today())).count} exit tasks`;
    case "enrol_training":
      return `Enrolled in ${await people.enrolRequired(need().id)} courses`;
    case "send_letter":
      await people.sendLetter(params.template, need().id, null);
      return `Sent ${params.template} for signature`;
    case "schedule_checkins":
      return `Booked ${await people.scheduleCheckins(need().id)} probation check-ins`;
    case "deploy_apps":
      return `Queued ${await people.deployApps(need().id)} apps`;
    case "create_task": {
      const assignee = params.owner === "manager" ? (p.managerId ?? person?.managerId ?? null) : params.owner === "employee" ? (person?.id ?? null) : await people.departmentHeadOf(params.owner || "Human Resources");
      const t = await people.createTask({ title: text(params.title) || p.subject, assigneeId: assignee, dueOn: addDays(today(), Number(params.days) || 3) });
      return `Created task "${t.title}"`;
    }
    case "queue_email":
      await queueEmail(need().email, note.title, note.body);
      return `Queued an email to ${need().email || "nobody, no email address"}`;
    case "announce":
      await db.insert(announcements).values({ title: note.title, body: note.body });
      return "Posted on the notice board";
    default:
      throw new Error("unknown action");
  }
}
