import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { aiActions, aiMessages, aiThreads, db, knowledge } from "@/db";
import { answer, confirmAction, escalate } from "../assistant/agent";
import { toolsFor } from "../assistant/tools";
import type { Viewer } from "../session";
import { getSetting, saveSetting } from "../settings";
import { allow, authed, fail, one, router } from "../trpc";

const id = z.object({ id: z.uuid() });
const text = z.string().trim();
const own = async (v: Viewer, tid: string) => one(await db.select().from(aiThreads).where(and(eq(aiThreads.id, tid), eq(aiThreads.employeeId, v.id))), "Chat");

export const assistantRouter = router({
  about: authed.query(async ({ ctx }) => {
    const s = await getSetting("assistant");
    return { name: s.name, escalateTo: s.escalateTo, smart: Boolean(process.env.ANTHROPIC_API_KEY), abilities: toolsFor(ctx.viewer).map((t) => ({ name: t.name, kind: t.kind, about: t.about })) };
  }),
  threads: authed.query(({ ctx }) => db.select().from(aiThreads).where(eq(aiThreads.employeeId, ctx.viewer.id)).orderBy(desc(aiThreads.updatedAt)).limit(40)),
  messages: authed.input(id).query(async ({ ctx, input }) => {
    await own(ctx.viewer, input.id);
    const [messages, actions] = await Promise.all([db.select().from(aiMessages).where(eq(aiMessages.threadId, input.id)).orderBy(asc(aiMessages.at)), db.select().from(aiActions).where(eq(aiActions.threadId, input.id))]);
    return { messages, actions: actions.filter((a) => a.status !== "read") };
  }),
  // Chats are private, so only the actions the assistant takes are logged.
  ask: authed.meta({ audit: false }).input(z.object({ threadId: z.uuid().optional(), body: text.min(1).max(4000) })).mutation(async ({ ctx, input }) => {
    const thread = input.threadId ? await own(ctx.viewer, input.threadId) : (await db.insert(aiThreads).values({ employeeId: ctx.viewer.id, title: input.body.slice(0, 60) }).returning())[0];
    await db.insert(aiMessages).values({ threadId: thread.id, role: "user", body: input.body });
    const past = (await db.select().from(aiMessages).where(eq(aiMessages.threadId, thread.id)).orderBy(desc(aiMessages.at)).limit(24)).reverse();
    const r = await answer(ctx.viewer, thread.id, past.map((m) => ({ role: m.role, content: m.body })));
    await db.insert(aiMessages).values({ threadId: thread.id, role: "assistant", body: r.body, cards: r.cards });
    await db.update(aiThreads).set({ updatedAt: new Date() }).where(eq(aiThreads.id, thread.id));
    return { threadId: thread.id };
  }),
  confirm: authed.meta({ audit: false }).input(id).mutation(({ ctx, input }) => confirmAction(input.id, ctx.viewer)),
  dismiss: authed.meta({ audit: false }).input(id).mutation(async ({ ctx, input }) => {
    await db.update(aiActions).set({ status: "dismissed" }).where(and(eq(aiActions.id, input.id), eq(aiActions.employeeId, ctx.viewer.id), eq(aiActions.status, "proposed")));
    return { ok: true };
  }),
  escalate: authed.input(z.object({ question: text.min(3).max(1000) })).mutation(async ({ ctx, input }) => {
    if (!(await escalate(ctx.viewer, input.question))) fail("Nobody is set up to answer. Contact HR directly.");
    return { summary: "Passed a question to a person" };
  }),
  deleteThread: authed.meta({ audit: false }).input(id).mutation(async ({ ctx, input }) => {
    await db.delete(aiThreads).where(and(eq(aiThreads.id, input.id), eq(aiThreads.employeeId, ctx.viewer.id)));
    return { ok: true };
  }),
  settings: allow("ai.manage").query(() => getSetting("assistant")),
  saveSettings: allow("ai.manage").input(z.object({ name: text.min(2).max(30), tone: z.enum(["friendly", "formal", "brief"]), instructions: text.max(4000), escalateTo: text.min(2), confirmChanges: z.boolean() })).mutation(async ({ input }) => {
    await saveSetting("assistant", input);
    return { summary: `Assistant ${input.name}, ${input.tone} tone` };
  }),
  knowledge: allow("ai.manage").query(() => db.select().from(knowledge).orderBy(asc(knowledge.title))),
  saveKnowledge: allow("ai.manage").input(z.object({ id: z.uuid().optional(), title: text.min(3).max(200), kind: z.enum(["faq", "handbook", "policy"]), body: text.min(10).max(50_000), active: z.boolean().default(true) })).mutation(async ({ input: { id: kid, ...k } }) => {
    if (kid) await db.update(knowledge).set({ ...k, updatedAt: new Date() }).where(eq(knowledge.id, kid));
    else await db.insert(knowledge).values(k);
    return { id: kid, summary: `Knowledge: ${k.title}` };
  }),
  deleteKnowledge: allow("ai.manage").input(id).mutation(async ({ input }) => {
    const [k] = await db.delete(knowledge).where(eq(knowledge.id, input.id)).returning();
    return { summary: `Deleted ${k?.title ?? ""}` };
  }),
  /** What the assistant did, for people who manage it. Chat text is not included. */
  log: allow("ai.manage", "admin.audit").query(() => db.select({ id: aiActions.id, employeeId: aiActions.employeeId, tool: aiActions.tool, title: aiActions.title, status: aiActions.status, result: aiActions.result, at: aiActions.at }).from(aiActions).orderBy(desc(aiActions.at)).limit(300)),
});
