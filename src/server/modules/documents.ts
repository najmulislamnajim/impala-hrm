import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { db, docFolders, documents, documentVersions, employees, files, policies, policyAcks, policyVersions, signEvents, signRecipients, signRequests, signTemplates, usefulLinks } from "@/db";
import { addDays, addMonths, fmtDay, today } from "@/lib/dates";
import { avg, pct } from "@/lib/format";
import { autoTags, autoFolder } from "@/lib/tagging";
import { emit } from "../automations";
import { newToken, sha256 } from "../crypto";
import { notify, queueEmail } from "../notify";
import { has, visibleIds } from "../scope";
import type { Viewer } from "../session";
import { fill, mergeFields } from "../services/people";
import { allow, authed, fail, one, publicProcedure, router } from "../trpc";

const id = z.object({ id: z.uuid() });
const text = z.string().trim().max(300);
const access = z.enum(["all", "managers", "hr", "departments", "people"]);

export function canRead(v: Viewer, d: typeof documents.$inferSelect) {
  if (has(v, "documents.manage") || d.ownerId === v.id) return true;
  if (d.employeeId) return d.employeeId === v.id;
  if (d.access === "all") return true;
  if (d.access === "managers") return v.role.scope !== "self";
  if (d.access === "departments") return d.accessIds.includes(v.departmentId);
  if (d.access === "people") return d.accessIds.includes(v.id);
  return false;
}
/** Text inside plain files, so search can read it. */
export async function newVersion(documentId: string, fileId: string, version: number, byId: string, note: string, body = "") {
  await db.insert(documentVersions).values({ documentId, fileId, version, byId, note, text: body.slice(0, 200_000) });
}

export const documentsRouter = router({
  list: authed.query(async ({ ctx }) => {
    const [folders, docs, versions, links] = await Promise.all([
      db.select().from(docFolders).orderBy(asc(docFolders.name)),
      db.select().from(documents).where(isNull(documents.archivedAt)).orderBy(desc(documents.updatedAt)),
      db.select({ documentId: documentVersions.documentId, version: documentVersions.version, fileId: documentVersions.fileId, text: documentVersions.text, name: files.name, size: files.size, mime: files.mime }).from(documentVersions).innerJoin(files, eq(documentVersions.fileId, files.id)),
      db.select().from(usefulLinks).orderBy(desc(usefulLinks.pinned), asc(usefulLinks.title)),
    ]);
    const mine = docs.filter((d) => canRead(ctx.viewer, d)).map((d) => {
      const f = versions.find((x) => x.documentId === d.id && x.version === d.version);
      return { ...d, file: f ? { id: f.fileId, name: f.name, size: f.size, mime: f.mime } : null, text: f?.text.slice(0, 4000) ?? "" };
    });
    return { folders: folders.map((f) => ({ ...f, count: mine.filter((d) => d.folderId === f.id).length })), documents: mine, links };
  }),
  versions: authed.input(id).query(async ({ ctx, input }) => {
    const d = one(await db.select().from(documents).where(eq(documents.id, input.id)), "Document");
    if (!canRead(ctx.viewer, d)) fail("You can't open this document.", "FORBIDDEN");
    return db.select({ id: documentVersions.id, version: documentVersions.version, note: documentVersions.note, byId: documentVersions.byId, createdAt: documentVersions.createdAt, fileId: documentVersions.fileId, name: files.name, size: files.size }).from(documentVersions).innerJoin(files, eq(documentVersions.fileId, files.id)).where(eq(documentVersions.documentId, d.id)).orderBy(desc(documentVersions.version));
  }),
  /** Files a freshly uploaded document. Folder and tags are worked out from its name and text when left empty. */
  create: allow("documents.manage").input(z.object({ fileId: z.uuid(), title: text.min(1), folderId: z.uuid().nullish(), tags: z.array(text).default([]), description: text.default(""), access, accessIds: z.array(z.uuid()).default([]), employeeId: z.uuid().nullish(), text: z.string().default("") })).mutation(async ({ ctx, input: { fileId, text: body, ...d } }) => {
    const f = one(await db.select().from(files).where(eq(files.id, fileId)), "File");
    const folders = await db.select().from(docFolders);
    const guess = autoFolder(`${d.title} ${f.name} ${body}`);
    const folderId = d.folderId ?? folders.find((x) => x.name === guess)?.id ?? folders[0]?.id ?? fail("Create a folder first.");
    const tags = [...new Set([...d.tags, ...autoTags(`${d.title} ${f.name} ${body}`)])];
    const [row] = await db.insert(documents).values({ ...d, folderId, tags, ownerId: ctx.viewer.id }).returning();
    await newVersion(row.id, fileId, 1, ctx.viewer.id, "First version", body);
    if (d.employeeId) await notify(d.employeeId, { kind: "document", title: "New document in your file", body: d.title, href: "/documents" });
    return { id: row.id, folder: folders.find((x) => x.id === folderId)?.name, tags, summary: `Filed "${d.title}" in ${folders.find((x) => x.id === folderId)?.name}` };
  }),
  addVersion: allow("documents.manage").input(z.object({ id: z.uuid(), fileId: z.uuid(), note: text.default(""), text: z.string().default("") })).mutation(async ({ ctx, input }) => {
    const d = one(await db.select().from(documents).where(eq(documents.id, input.id)), "Document");
    await newVersion(d.id, input.fileId, d.version + 1, ctx.viewer.id, input.note, input.text);
    await db.update(documents).set({ version: d.version + 1, updatedAt: new Date() }).where(eq(documents.id, d.id));
    return { id: d.id, summary: `${d.title}, version ${d.version + 1}` };
  }),
  update: allow("documents.manage").input(z.object({ id: z.uuid(), title: text.min(1), folderId: z.uuid(), tags: z.array(text), description: text.default(""), access, accessIds: z.array(z.uuid()).default([]) })).mutation(async ({ input: { id: did, ...d } }) => {
    await db.update(documents).set({ ...d, updatedAt: new Date() }).where(eq(documents.id, did));
    return { id: did, summary: `Updated ${d.title}` };
  }),
  archive: allow("documents.manage").input(id).mutation(async ({ input }) => {
    const [d] = await db.update(documents).set({ archivedAt: new Date() }).where(eq(documents.id, input.id)).returning();
    return { id: input.id, summary: `Archived ${d?.title}` };
  }),
  saveFolder: allow("documents.manage").input(z.object({ id: z.uuid().optional(), name: text.min(2), color: z.string().default("violet") })).mutation(async ({ input: { id: fid, ...f } }) => {
    if (fid) await db.update(docFolders).set(f).where(eq(docFolders.id, fid));
    else await db.insert(docFolders).values(f);
    return { id: fid, summary: `Folder ${f.name}` };
  }),
  saveLink: allow("documents.manage").input(z.object({ id: z.uuid().optional(), title: text.min(2), url: z.url({ protocol: /^https?$/ }), category: text.default("General"), description: text.default(""), pinned: z.boolean().default(false) })).mutation(async ({ input: { id: lid, ...l } }) => {
    if (lid) await db.update(usefulLinks).set(l).where(eq(usefulLinks.id, lid));
    else await db.insert(usefulLinks).values(l);
    return { id: lid, summary: `Link: ${l.title}` };
  }),
  deleteLink: allow("documents.manage").input(id).mutation(async ({ input }) => {
    await db.delete(usefulLinks).where(eq(usefulLinks.id, input.id));
    return { summary: "Removed a link" };
  }),
});

export const policiesRouter = router({
  list: authed.query(async ({ ctx }) => {
    const manage = has(ctx.viewer, "documents.manage");
    const [rows, acks, people] = await Promise.all([db.select().from(policies).orderBy(asc(policies.title)), db.select().from(policyAcks), db.select({ id: employees.id }).from(employees).where(ne(employees.status, "exited"))]);
    const active = new Set(people.map((p) => p.id));
    return rows.filter((p) => manage || p.status === "published").map((p) => {
      const signed = acks.filter((a) => a.policyId === p.id && a.version === p.version && active.has(a.employeeId));
      return { ...p, acked: signed.some((a) => a.employeeId === ctx.viewer.id), ackPct: manage ? pct(signed.length, people.length) : null, missing: manage ? people.filter((x) => !signed.some((a) => a.employeeId === x.id)).map((x) => x.id) : [] };
    });
  }),
  history: allow("documents.manage").input(id).query(({ input }) => db.select().from(policyVersions).where(eq(policyVersions.policyId, input.id)).orderBy(desc(policyVersions.version))),
  save: allow("documents.manage").input(z.object({ id: z.uuid().optional(), title: text.min(3), category: text.default("General"), body: z.string().min(10).max(100_000), requiresAck: z.boolean().default(true), reviewOn: z.iso.date().nullish() })).mutation(async ({ ctx, input: { id: pid, ...p } }) => {
    if (!pid) {
      const [row] = await db.insert(policies).values({ ...p, ownerId: ctx.viewer.id }).returning();
      return { id: row.id, summary: `Drafted ${p.title}` };
    }
    const old = one(await db.select().from(policies).where(eq(policies.id, pid)), "Policy");
    // Changing a published policy starts a new draft version. People keep their earlier acknowledgement on record.
    const next = old.status === "published" && old.body !== p.body ? { version: old.version + 1, status: "draft" as const } : {};
    await db.update(policies).set({ ...p, ...next, updatedAt: new Date() }).where(eq(policies.id, pid));
    return { id: pid, summary: `Edited ${p.title}` };
  }),
  setStatus: allow("documents.manage").input(z.object({ id: z.uuid(), status: z.enum(["draft", "review", "published"]) })).mutation(async ({ ctx, input }) => {
    const p = one(await db.select().from(policies).where(eq(policies.id, input.id)), "Policy");
    const publish = input.status === "published" && p.status !== "published";
    await db.update(policies).set({ status: input.status, updatedAt: new Date(), ...(publish ? { publishedAt: new Date(), reviewOn: p.reviewOn && p.reviewOn > today() ? p.reviewOn : addMonths(today(), 12) } : {}) }).where(eq(policies.id, p.id));
    if (publish) {
      await db.insert(policyVersions).values({ policyId: p.id, version: p.version, body: p.body, byId: ctx.viewer.id });
      if (p.requiresAck) await notify((await db.select({ id: employees.id }).from(employees).where(ne(employees.status, "exited"))).map((e) => e.id), { kind: "document", title: `Please read: ${p.title}`, body: `Version ${p.version} is published.`, href: "/documents?tab=policies" });
      await emit("policy.published", { subject: p.title });
    }
    return { id: p.id, summary: `${p.title}: ${input.status}` };
  }),
  ack: authed.input(id).mutation(async ({ ctx, input }) => {
    const p = one(await db.select().from(policies).where(and(eq(policies.id, input.id), eq(policies.status, "published"))), "Policy");
    await db.insert(policyAcks).values({ policyId: p.id, version: p.version, employeeId: ctx.viewer.id }).onConflictDoNothing();
    return { id: p.id, summary: `Read and accepted ${p.title}, version ${p.version}` };
  }),
  remind: allow("documents.manage").input(z.object({ id: z.uuid(), employeeIds: z.array(z.uuid()) })).mutation(async ({ input }) => {
    const p = one(await db.select().from(policies).where(eq(policies.id, input.id)), "Policy");
    const n = await notify(input.employeeIds, { kind: "document", title: `Reminder: read ${p.title}`, body: "Please open it and accept.", href: "/documents?tab=policies" });
    return { summary: `Reminded ${n} people about ${p.title}` };
  }),
});

const recipient = z.object({ employeeId: z.uuid().nullish(), name: text.min(2), email: z.union([z.email(), z.literal("")]).default("") });
const draftInput = z.object({ id: z.uuid().optional(), templateId: z.uuid().nullish(), title: text.min(2), subject: text.default(""), message: z.string().max(2000).default(""), body: z.string().min(1).max(50_000), aboutId: z.uuid().nullish(), dueOn: z.iso.date().nullish(), recipients: z.array(recipient).max(8) });

async function advance(requestId: string) {
  const all = await db.select().from(signRecipients).where(eq(signRecipients.requestId, requestId)).orderBy(asc(signRecipients.sort));
  const r = one(await db.select().from(signRequests).where(eq(signRequests.id, requestId)), "Request");
  const next = all.find((x) => x.status === "waiting");
  if (all.some((x) => x.status === "pending" || x.status === "viewed")) return;
  if (!next) {
    await db.update(signRequests).set({ status: "completed", completedAt: new Date() }).where(eq(signRequests.id, requestId));
    await db.insert(signEvents).values({ requestId, actor: "System", action: "Completed", detail: `Document fingerprint ${r.hash?.slice(0, 16)}` });
    await notify(r.createdById, { kind: "sign", title: "Everyone has signed", body: r.title, href: `/esign/${requestId}` });
    await emit("document.signed", { subject: r.title, employeeId: r.aboutId });
    return;
  }
  // People outside the company get a private link. Only its hash is stored.
  const token = next.employeeId ? null : newToken();
  await db.update(signRecipients).set({ status: "pending", tokenHash: token ? sha256(token) : null }).where(eq(signRecipients.id, next.id));
  await notify(next.employeeId, { kind: "sign", title: r.subject || `Please sign: ${r.title}`, body: r.dueOn ? `Due ${fmtDay(r.dueOn)}` : r.message, href: `/esign/${requestId}` });
  if (token) await queueEmail(next.email, r.subject || `Please sign: ${r.title}`, `${r.message}\n\nOpen and sign: ${process.env.APP_URL ?? "http://localhost:3000"}/sign/${token}`);
}

async function sign(rec: typeof signRecipients.$inferSelect, input: { signedName: string; signature: string; decline: boolean; reason: string }, ip: string) {
  const r = one(await db.select().from(signRequests).where(eq(signRequests.id, rec.requestId)), "Request");
  if (r.status !== "sent" || !["pending", "viewed"].includes(rec.status)) return fail("This document is not waiting for your signature.");
  if (r.hash !== sha256(r.body)) return fail("The document text changed after it was sent, so it can't be signed.");
  const [done] = await db.update(signRecipients).set(input.decline ? { status: "declined" } : { status: "signed", signedName: input.signedName, signature: input.signature, signedAt: new Date(), ip }).where(and(eq(signRecipients.id, rec.id), inArray(signRecipients.status, ["pending", "viewed"]))).returning();
  if (!done) return fail("This document was already signed.", "CONFLICT");
  await db.insert(signEvents).values({ requestId: r.id, actor: rec.name, action: input.decline ? "Declined" : "Signed", detail: input.decline ? input.reason : `As "${input.signedName}" from ${ip}` });
  if (input.decline) {
    await db.update(signRequests).set({ status: "declined" }).where(eq(signRequests.id, r.id));
    await notify(r.createdById, { kind: "sign", title: `${rec.name} declined to sign`, body: `${r.title}. ${input.reason}`, href: `/esign/${r.id}` });
  } else await advance(r.id);
  return { id: r.id, summary: `${input.decline ? "Declined" : "Signed"} ${r.title}` };
}
const signInput = z.object({ signedName: text.default(""), signature: z.string().max(200_000).default(""), decline: z.boolean().default(false), reason: text.default("") }).refine((s) => s.decline || (s.signedName.length >= 2 && s.signature.startsWith("data:image/png;base64,")), "Type your name and draw your signature");

export const esignRouter = router({
  list: authed.query(async ({ ctx }) => {
    const v = ctx.viewer;
    const [reqs, recs] = await Promise.all([db.select().from(signRequests).orderBy(desc(signRequests.createdAt)), db.select().from(signRecipients).orderBy(asc(signRecipients.sort))]);
    const all = has(v, "esign.send") && v.role.scope === "all";
    const rows = reqs
      .map((r) => ({ id: r.id, title: r.title, status: r.status, dueOn: r.dueOn, createdById: r.createdById, aboutId: r.aboutId, createdAt: r.createdAt, sentAt: r.sentAt, completedAt: r.completedAt, recipients: recs.filter((x) => x.requestId === r.id).map((x) => ({ id: x.id, name: x.name, employeeId: x.employeeId, status: x.status, signedAt: x.signedAt })) }))
      .filter((r) => all || r.createdById === v.id || (r.status !== "draft" && r.recipients.some((x) => x.employeeId === v.id && x.status !== "waiting")));
    const done = rows.filter((r) => r.status === "completed" && r.sentAt && r.completedAt);
    const sent = rows.filter((r) => r.status !== "draft" && r.status !== "cancelled");
    return { rows, stats: { sent: sent.length, completed: done.length, waiting: rows.filter((r) => r.status === "sent").length, declined: rows.filter((r) => r.status === "declined").length, rate: pct(done.length, sent.length), hours: avg(done.map((r) => (r.completedAt!.getTime() - r.sentAt!.getTime()) / 3_600_000)) } };
  }),
  get: authed.input(id).query(async ({ ctx, input }) => {
    const v = ctx.viewer;
    const r = one(await db.select().from(signRequests).where(eq(signRequests.id, input.id)), "Request");
    const [recipients, events] = await Promise.all([db.select().from(signRecipients).where(eq(signRecipients.requestId, r.id)).orderBy(asc(signRecipients.sort)), db.select().from(signEvents).where(eq(signEvents.requestId, r.id)).orderBy(asc(signEvents.at))]);
    const me = recipients.find((x) => x.employeeId === v.id);
    const manage = r.createdById === v.id || (has(v, "esign.send") && v.role.scope === "all");
    if (!manage && (!me || me.status === "waiting" || r.status === "draft")) fail("You can't open this document.", "FORBIDDEN");
    if (me?.status === "pending" && r.status === "sent") {
      await db.update(signRecipients).set({ status: "viewed" }).where(eq(signRecipients.id, me.id));
      await db.insert(signEvents).values({ requestId: r.id, actor: v.name, action: "Opened" });
    }
    return { ...r, manage, intact: !r.hash || r.hash === sha256(r.body), recipients: recipients.map(({ tokenHash, ...x }) => ({ ...x, external: Boolean(tokenHash) })), events, canSign: r.status === "sent" && Boolean(me && ["pending", "viewed"].includes(me.status)) };
  }),
  templates: authed.query(() => db.select().from(signTemplates).orderBy(asc(signTemplates.name))),
  saveTemplate: allow("documents.manage", "esign.send").input(z.object({ id: z.uuid().optional(), name: text.min(2), category: text.default("General"), body: z.string().min(10).max(50_000) })).mutation(async ({ input: { id: tid, ...t } }) => {
    if (tid) await db.update(signTemplates).set({ ...t, updatedAt: new Date() }).where(eq(signTemplates.id, tid));
    else await db.insert(signTemplates).values(t);
    return { id: tid, summary: `Saved the template ${t.name}` };
  }),
  deleteTemplate: allow("documents.manage").input(id).mutation(async ({ input }) => {
    const [t] = await db.delete(signTemplates).where(and(eq(signTemplates.id, input.id), eq(signTemplates.builtin, false))).returning();
    if (!t) fail("Ready-made templates can't be deleted.");
    return { summary: `Deleted the template ${t.name}` };
  }),
  /** The letter with an employee's details filled in. */
  preview: allow("esign.send").input(z.object({ templateId: z.uuid(), aboutId: z.uuid() })).query(async ({ ctx, input }) => {
    const ids = await visibleIds(ctx.viewer);
    if (ids && !ids.includes(input.aboutId)) fail("This person is not in your team.", "FORBIDDEN");
    const t = one(await db.select().from(signTemplates).where(eq(signTemplates.id, input.templateId)), "Template");
    const values = await mergeFields(input.aboutId);
    if (!has(ctx.viewer, "people.salary")) Object.assign(values, { salary: "(hidden)", basic: "(hidden)" });
    return { title: `${t.name}: ${values.name}`, body: fill(t.body, values) };
  }),
  saveDraft: allow("esign.send").meta({ audit: false }).input(draftInput).mutation(async ({ ctx, input: { id: rid, recipients, ...d } }) => {
    if (rid) {
      const old = one(await db.select().from(signRequests).where(eq(signRequests.id, rid)), "Draft");
      if (old.status !== "draft" || old.createdById !== ctx.viewer.id) fail("Only your own drafts can be edited.", "FORBIDDEN");
    }
    return db.transaction(async (tx) => {
      const [r] = rid ? await tx.update(signRequests).set({ ...d, updatedAt: new Date() }).where(eq(signRequests.id, rid)).returning() : await tx.insert(signRequests).values({ ...d, createdById: ctx.viewer.id }).returning();
      await tx.delete(signRecipients).where(eq(signRecipients.requestId, r.id));
      if (recipients.length) await tx.insert(signRecipients).values(recipients.map((x, i) => ({ ...x, requestId: r.id, sort: i + 1 })));
      return { id: r.id };
    });
  }),
  send: allow("esign.send").input(id).mutation(async ({ ctx, input }) => {
    const r = one(await db.select().from(signRequests).where(eq(signRequests.id, input.id)), "Draft");
    if (r.status !== "draft" || r.createdById !== ctx.viewer.id) fail("Only your own drafts can be sent.", "FORBIDDEN");
    const recs = await db.select().from(signRecipients).where(eq(signRecipients.requestId, r.id));
    if (!recs.length) fail("Add at least one person to sign.");
    for (const x of recs) if (!x.employeeId && !x.email) fail(`${x.name} is outside the company and needs an email address.`);
    if (new Set(recs.map((x) => x.employeeId ?? x.email)).size !== recs.length) fail("The same person is listed twice.");
    const blanks = r.body.match(/\{\{\s*\w+\s*\}\}/g);
    if (blanks) fail(`Fill these fields first: ${[...new Set(blanks)].join(", ")}`);
    await db.update(signRequests).set({ status: "sent", sentAt: new Date(), hash: sha256(r.body), dueOn: r.dueOn ?? addDays(today(), 7) }).where(eq(signRequests.id, r.id));
    await db.insert(signEvents).values({ requestId: r.id, actor: ctx.viewer.name, action: "Sent", detail: recs.map((x) => x.name).join(", ") });
    await advance(r.id);
    return { id: r.id, summary: `Sent ${r.title} to ${recs.map((x) => x.name).join(", ")}` };
  }),
  cancel: allow("esign.send").input(id).mutation(async ({ ctx, input }) => {
    const r = one(await db.select().from(signRequests).where(eq(signRequests.id, input.id)), "Request");
    if (r.createdById !== ctx.viewer.id && ctx.viewer.role.scope !== "all") fail("Only the sender can cancel this.", "FORBIDDEN");
    if (r.status === "completed") fail("A completed document can't be cancelled.");
    await db.update(signRequests).set({ status: "cancelled" }).where(eq(signRequests.id, r.id));
    await db.insert(signEvents).values({ requestId: r.id, actor: ctx.viewer.name, action: "Cancelled" });
    return { id: r.id, summary: `Cancelled ${r.title}` };
  }),
  remind: allow("esign.send").input(id).mutation(async ({ ctx, input }) => {
    const r = one(await db.select().from(signRequests).where(eq(signRequests.id, input.id)), "Request");
    if (r.createdById !== ctx.viewer.id && ctx.viewer.role.scope !== "all") fail("Only the sender can send reminders.", "FORBIDDEN");
    const waiting = (await db.select().from(signRecipients).where(eq(signRecipients.requestId, r.id))).filter((x) => x.status === "pending" || x.status === "viewed");
    await notify(waiting.map((x) => x.employeeId ?? ""), { kind: "sign", title: `Reminder: sign ${r.title}`, href: `/esign/${r.id}` });
    await db.insert(signEvents).values({ requestId: r.id, actor: ctx.viewer.name, action: "Reminded", detail: waiting.map((x) => x.name).join(", ") });
    return { id: r.id, summary: `Reminded ${waiting.map((x) => x.name).join(", ")}` };
  }),
  sign: authed.input(z.object({ id: z.uuid() }).and(signInput)).mutation(async ({ ctx, input }) => {
    const rec = one(await db.select().from(signRecipients).where(and(eq(signRecipients.requestId, input.id), eq(signRecipients.employeeId, ctx.viewer.id))), "Request");
    return sign(rec, input, ctx.ip);
  }),
  external: publicProcedure.input(z.object({ token: z.string().min(20).max(100) })).query(async ({ input }) => {
    const rec = one(await db.select().from(signRecipients).where(eq(signRecipients.tokenHash, sha256(input.token))), "Document");
    const r = one(await db.select().from(signRequests).where(eq(signRequests.id, rec.requestId)), "Document");
    return { title: r.title, body: r.body, message: r.message, name: rec.name, status: rec.status, open: r.status === "sent" && ["pending", "viewed"].includes(rec.status) };
  }),
  externalSign: publicProcedure.input(z.object({ token: z.string().min(20).max(100) }).and(signInput)).mutation(async ({ ctx, input }) => {
    const rec = one(await db.select().from(signRecipients).where(eq(signRecipients.tokenHash, sha256(input.token))), "Document");
    return sign(rec, input, ctx.ip);
  }),
});
