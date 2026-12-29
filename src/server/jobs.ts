import { and, eq, gte, inArray, isNotNull, isNull, lt, lte, ne } from "drizzle-orm";
import { attendanceDays, db, employeeCerts, employees, enrolments, holidays, jobs, leaveRequests, licences, meetings, notifications, payrollRuns, payrollSchedules, policies, reviewCycles, reviewResponses, reviews, rotaEntries, savedReports, sessions, settings, signRecipients, signRequests, sites, surveyInvites, surveys, tasks } from "@/db";
import { addDays, addMonths, daysBetween, fmtDateTime, fmtDay, fmtMonth, monthStart, today, weekday } from "@/lib/dates";
import { emit } from "./automations";
import { refreshKpis } from "./modules/growth";
import { renewCourses } from "./modules/care";
import { deliverOutbox, postToChat } from "./services/delivery";
import { runReport, toCsv } from "./services/reports";
import { holders, notify, notifyHolders, queueEmail } from "./notify";
import { viewerByUser } from "./session";
import { getSetting } from "./settings";

/** True the first time a key is used. It stops a job from repeating itself after a restart. */
const once = async (key: string) => (await db.insert(settings).values({ key: `once:${key}`, value: {} }).onConflictDoNothing().returning()).length > 0;

export async function hourly() {
  const soon = await db.select().from(meetings).where(and(eq(meetings.status, "scheduled"), gte(meetings.startsAt, new Date()), lte(meetings.startsAt, new Date(Date.now() + 24 * 3_600_000))));
  for (const m of soon) {
    const hour = m.startsAt.getTime() - Date.now() <= 3_600_000;
    await notify([m.hostId, ...m.participantIds], { kind: "meeting", title: hour ? "Your 1:1 starts within the hour" : "You have a 1:1 within a day", body: `${m.title}, ${fmtDateTime(m.startsAt)}`, href: "/one-on-ones", dedupe: `meet:${m.id}:${m.startsAt.getTime()}:${hour ? "1h" : "24h"}` });
  }
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await deliverOutbox();
}

/** Marks yesterday as absent for people who were expected and never clocked in. Off until an admin turns it on. */
async function absences(day: string) {
  if (!(await getSetting("attendance")).autoAbsent) return;
  const [people, came, leave, off, places, plan] = await Promise.all([
    db.select().from(employees).where(and(ne(employees.status, "exited"), lte(employees.joinedOn, day))),
    db.select({ id: attendanceDays.employeeId }).from(attendanceDays).where(eq(attendanceDays.date, day)),
    db.select({ id: leaveRequests.employeeId }).from(leaveRequests).where(and(eq(leaveRequests.status, "approved"), lte(leaveRequests.from, day), gte(leaveRequests.to, day))),
    db.select().from(holidays).where(eq(holidays.date, day)),
    db.select().from(sites),
    db.select().from(rotaEntries).where(eq(rotaEntries.date, day)),
  ]);
  const fine = new Set([...came, ...leave].map((x) => x.id));
  for (const p of people) {
    const r = plan.find((x) => x.employeeId === p.id);
    const free = r ? !r.shiftId : off.length > 0 || places.find((s) => s.id === p.siteId)!.weekend.includes(weekday(day));
    if (fine.has(p.id) || free) continue;
    const made = await db.insert(attendanceDays).values({ employeeId: p.id, date: day, status: "absent" }).onConflictDoNothing().returning();
    if (made.length) await emit("attendance.absent", { subject: `${p.name}, ${fmtDay(day)}`, employeeId: p.id, managerId: p.managerId });
  }
}

export async function daily() {
  const day = today();
  await absences(addDays(day, -1));
  const people = await db.select().from(employees).where(ne(employees.status, "exited"));

  for (const p of people) {
    if (p.status === "probation" && p.probationEndsOn && p.probationEndsOn <= addDays(day, 14) && (await once(`probation:${p.id}:${p.probationEndsOn}`))) {
      await notify(p.managerId, { kind: "people", title: `${p.name}'s probation ends ${fmtDay(p.probationEndsOn)}`, body: "Confirm, extend or end it on the profile.", href: `/people/${p.id}` });
      await emit("probation.ending", { subject: p.name, employeeId: p.id, managerId: p.managerId });
    }
    const birthday = p.dob?.slice(5) === day.slice(5);
    const years = Number(day.slice(0, 4)) - Number(p.joinedOn.slice(0, 4));
    const work = p.joinedOn.slice(5) === day.slice(5) && years > 0;
    if ((birthday || work) && (await once(`wish:${p.id}:${day}`))) {
      const title = birthday ? `Happy birthday, ${p.name}` : `${p.name}: ${years} ${years === 1 ? "year" : "years"} with us`;
      await emit("person.anniversary", { subject: title, employeeId: p.id, managerId: p.managerId });
      await postToChat(title, birthday ? "Wish them a great day." : "Thank you for all your work.");
    }
  }
  for (const l of await db.select().from(licences).where(lte(licences.expiresOn, addDays(day, 45)))) if (await once(`licence:${l.id}:${l.expiresOn}`)) {
    await notifyHolders("compliance.manage", { kind: "compliance", title: `${l.name} ${l.expiresOn < day ? "has ended" : "ends soon"}`, body: fmtDay(l.expiresOn), href: "/compliance" });
    await emit("licence.expiring", { subject: `${l.name}, ${fmtDay(l.expiresOn)}` });
  }
  for (const c of await db.select().from(employeeCerts).where(lte(employeeCerts.expiresOn, addDays(day, 14)))) {
    const p = people.find((x) => x.id === c.employeeId);
    if (!p || !(await once(`cert:${c.id}:${c.expiresOn}`))) continue;
    await notify([p.id, p.managerId ?? ""], { kind: "compliance", title: `${p.name}: ${c.certKey} certificate ${c.expiresOn < day ? "has ended" : "ends soon"}`, body: fmtDay(c.expiresOn), href: "/production" });
    await emit("certificate.expiring", { subject: `${p.name}, ${c.certKey}`, employeeId: p.id, managerId: p.managerId });
  }
  for (const t of await db.select().from(tasks).where(and(ne(tasks.status, "done"), isNotNull(tasks.dueOn), lte(tasks.dueOn, addDays(day, 1))))) {
    const late = t.dueOn! < day;
    await notify(t.assigneeId, { kind: "task", title: late ? "A task is overdue" : `Due ${t.dueOn === day ? "today" : "tomorrow"}`, body: t.title, href: "/tasks", dedupe: `task:${t.id}:${t.dueOn}:${late ? "late" : "due"}` });
    if (late && (await once(`task:${t.id}:${t.dueOn}`))) await emit("task.overdue", { subject: t.title, employeeId: t.assigneeId });
  }
  const forms = await db.select({ who: reviewResponses.reviewerId, c: reviewCycles }).from(reviewResponses).innerJoin(reviews, eq(reviewResponses.reviewId, reviews.id)).innerJoin(reviewCycles, eq(reviews.cycleId, reviewCycles.id)).where(and(isNull(reviewResponses.submittedAt), eq(reviewCycles.status, "active"), lte(reviewCycles.dueOn, addDays(day, 7))));
  for (const f of forms) { const left = daysBetween(day, f.c.dueOn); await notify(f.who, { kind: "review", title: left < 0 ? `${f.c.name} is overdue` : `${f.c.name} is due ${fmtDay(f.c.dueOn)}`, href: "/reviews", dedupe: `review:${f.c.id}:${left < 0 ? "late" : left <= 1 ? "1" : "7"}` }); }
  for (const e of await db.select().from(enrolments).where(and(isNull(enrolments.completedAt), isNotNull(enrolments.dueOn), lte(enrolments.dueOn, addDays(day, 3))))) await notify(e.employeeId, { kind: "learning", title: e.dueOn! < day ? "Training is overdue" : "Training is due soon", href: "/learning", dedupe: `course:${e.id}:${e.dueOn}:${e.dueOn! < day ? "late" : "due"}` });
  for (const s of await db.select({ who: signRecipients.employeeId, r: signRequests }).from(signRecipients).innerJoin(signRequests, eq(signRecipients.requestId, signRequests.id)).where(and(eq(signRequests.status, "sent"), inArray(signRecipients.status, ["pending", "viewed"]), lte(signRequests.dueOn, addDays(day, 2))))) await notify(s.who, { kind: "sign", title: `Reminder: sign ${s.r.title}`, href: `/esign/${s.r.id}`, dedupe: `sign:${s.r.id}` });
  for (const s of await db.select().from(surveys).where(and(eq(surveys.status, "live"), isNotNull(surveys.dueOn), lte(surveys.dueOn, addDays(day, 2))))) {
    if (s.dueOn! < day) await db.update(surveys).set({ status: "closed" }).where(eq(surveys.id, s.id));
    else await notify((await db.select().from(surveyInvites).where(and(eq(surveyInvites.surveyId, s.id), eq(surveyInvites.completed, false)))).map((i) => i.employeeId), { kind: "survey", title: `Closing soon: ${s.title}`, href: "/surveys", dedupe: `survey:${s.id}` });
  }
  for (const p of await db.select().from(policies).where(and(eq(policies.status, "published"), isNotNull(policies.reviewOn), lte(policies.reviewOn, addDays(day, 14))))) await notify(p.ownerId, { kind: "document", title: `Time to review: ${p.title}`, body: fmtDay(p.reviewOn), href: "/documents?tab=policies", dedupe: `policy:${p.id}:${p.reviewOn}` });
  for (const p of people.filter((x) => x.exitOn && x.exitOn <= addDays(day, 3))) await notify(await holders("onboarding.manage"), { kind: "people", title: `${p.name}'s last day is ${fmtDay(p.exitOn)}`, body: "Finish the exit checklist and close the file.", href: `/people/${p.id}`, dedupe: `exit:${p.id}` });
  await db.update(jobs).set({ status: "closed" }).where(and(eq(jobs.status, "open"), isNotNull(jobs.closesOn), lt(jobs.closesOn, day)));

  // Payroll reminders: prepare after the cut-off, then pay on time.
  const month = Number(day.slice(8)) >= 20 ? day.slice(0, 7) : addMonths(monthStart(day.slice(0, 7)), -1).slice(0, 7);
  for (const s of await db.select().from(payrollSchedules)) {
    const payOn = `${addMonths(monthStart(month), 1).slice(0, 7)}-${String(s.payDay).padStart(2, "0")}`;
    if (day < addDays(payOn, -s.remindDays) || day > addDays(payOn, 10)) continue;
    const [run] = await db.select().from(payrollRuns).where(and(eq(payrollRuns.companyId, s.companyId), eq(payrollRuns.month, month), eq(payrollRuns.kind, "salary")));
    if (run?.status === "paid" || !people.some((p) => p.companyId === s.companyId)) continue;
    await notifyHolders(run && run.status !== "draft" ? "payroll.approve" : "payroll.manage", { kind: "payroll", title: `Payroll for ${fmtMonth(month)} is due ${fmtDay(payOn)}`, body: run ? `It is ${run.status}.` : "It has not been prepared.", href: "/payroll", dedupe: `payroll:${s.companyId}:${month}:${run?.status ?? "none"}` });
  }

  for (const r of await db.select().from(savedReports).where(ne(savedReports.schedule, "none"))) {
    const due = r.schedule === "weekly" ? weekday(day) === 0 : day.endsWith("-01");
    if (!due || !r.createdById || !(await once(`report:${r.id}:${day}`))) continue;
    // Runs with the owner's current access, so a role change also changes the report.
    const user = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.employeeId, r.createdById!) });
    const v = user && (await viewerByUser(user.id));
    if (!v || !v.permissions.includes("reports.view")) continue;
    const out = await runReport(r.spec, v);
    await queueEmail(v.email, `Report: ${r.name}`, `${out.total} records on ${fmtDay(day)}.\n\n${toCsv(out.columns, out.rows)}`);
    await notify(v.id, { kind: "report", title: `Your report is ready: ${r.name}`, body: `${out.total} records`, href: "/reports?tab=builder" });
    await db.update(savedReports).set({ lastSentAt: new Date() }).where(eq(savedReports.id, r.id));
  }
  await renewCourses();
  await refreshKpis();
  await db.delete(notifications).where(lt(notifications.createdAt, new Date(Date.now() - 180 * 86_400_000)));

}

let started = false;
/** Checks every ten minutes. The database remembers what already ran, so several servers can share the work. */
export function startJobs() {
  if (started) return;
  started = true;
  const tick = async () => {
    const hour = new Date().toISOString().slice(0, 13);
    try {
      if (await once(`hourly:${hour}`)) await hourly();
      if (await once(`daily:${today()}`)) await daily();
      await db.delete(settings).where(and(gte(settings.key, "once:hourly:"), lt(settings.key, `once:hourly:${new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 13)}`)));
    } catch (e) {
      console.error("A background job failed:", e);
    }
  };
  setTimeout(tick, 10_000).unref();
  setInterval(tick, 600_000).unref();
}
