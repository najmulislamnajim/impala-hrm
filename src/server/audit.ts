import { auditLog, db, type Tx } from "@/db";

type Entry = Omit<typeof auditLog.$inferInsert, "id" | "at">;
// "values" holds integration settings, where any field can be a secret.
const HIDDEN = /password|secret|token|signature|cipher|cvText|body|key|webhook|^values$/i;

const mask = (v: unknown): unknown => {
  if (typeof v === "string") return v.length > 200 ? `${v.slice(0, 200)}…` : v;
  if (Array.isArray(v)) return v.slice(0, 50).map(mask);
  if (v && typeof v === "object" && !(v instanceof Date)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, HIDDEN.test(k) ? "(hidden)" : mask(x)]));
  return v;
};
export const clean = (meta?: Record<string, unknown> | null) => (meta && typeof meta === "object" ? (mask(meta) as Record<string, unknown>) : undefined);
export const audit = (entry: Entry, tx: Tx = db) => tx.insert(auditLog).values({ ...entry, meta: clean(entry.meta) });
