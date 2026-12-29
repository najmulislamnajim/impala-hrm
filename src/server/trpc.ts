import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";
import type { Permission } from "@/lib/permissions";
import { audit } from "./audit";
import type { Viewer } from "./session";

export type Context = { viewer: Viewer | null; ip: string; source?: "web" | "ai" };

const t = initTRPC.context<Context>().meta<{ audit?: false }>().create({
  transformer: superjson,
  errorFormatter: ({ shape, error }) => ({
    ...shape,
    message: error.cause instanceof ZodError ? error.cause.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : error.code === "INTERNAL_SERVER_ERROR" ? "Something went wrong on the server." : shape.message,
  }),
});

export const router = t.router;
export const publicProcedure = t.procedure;

/** Signed-in access. Every change is written to the audit trail unless a procedure opts out. */
export const authed = t.procedure.use(async ({ ctx, next, type, path, getRawInput, meta }) => {
  const { viewer } = ctx;
  if (!viewer) throw new TRPCError({ code: "UNAUTHORIZED", message: "Please sign in." });
  const result = await next({ ctx: { ...ctx, viewer } });
  if (type === "mutation" && result.ok && meta?.audit !== false) {
    const [module, action] = path.split(".");
    const data = result.data as { summary?: string; id?: string } | undefined;
    const input = (await getRawInput()) as { id?: string } | undefined;
    await audit({ actorId: viewer.id, actorName: viewer.name, source: ctx.source ?? "web", module, action, summary: data?.summary ?? "", entityId: input?.id ?? data?.id, meta: input as Record<string, unknown> });
  }
  return result;
});

/** Access for people who hold at least one of these permissions. */
export const allow = (...any: Permission[]) =>
  authed.use(({ ctx, next }) => {
    if (!any.some((p) => ctx.viewer.permissions.includes(p))) throw new TRPCError({ code: "FORBIDDEN", message: "Your role does not allow this." });
    return next();
  });

export const fail = (message: string, code: "BAD_REQUEST" | "NOT_FOUND" | "FORBIDDEN" | "CONFLICT" = "BAD_REQUEST"): never => {
  throw new TRPCError({ code, message });
};
/** Unwraps the first row, or answers "not found". */
export const one = <T>(rows: T[], what = "Record"): T => rows[0] ?? fail(`${what} not found.`, "NOT_FOUND");
