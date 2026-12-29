import { inArray, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import type { Permission } from "@/lib/permissions";
import type { Viewer } from "./session";
import { fail } from "./trpc";

/** People under a manager. Direct reports only, or the whole tree below. */
export async function reportsOf(managerId: string, deep: boolean): Promise<string[]> {
  const { rows } = await db.execute<{ id: string }>(
    deep
      ? sql`with recursive t as (select id from employees where manager_id = ${managerId} and status <> 'exited' union select e.id from employees e join t on e.manager_id = t.id where e.status <> 'exited') select id from t`
      : sql`select id from employees where manager_id = ${managerId} and status <> 'exited'`,
  );
  return rows.map((r) => r.id);
}

/** Employee ids this person may open, or null for everyone. Always includes themself. */
export async function visibleIds(v: Viewer): Promise<string[] | null> {
  if (v.role.scope === "all") return null;
  if (v.role.scope === "team") return [v.id, ...(await reportsOf(v.id, v.role.includeIndirect))];
  return [v.id];
}
export async function inScope(v: Viewer, column: PgColumn): Promise<SQL | undefined> {
  const ids = await visibleIds(v);
  return ids ? inArray(column, ids) : undefined;
}
export async function assertVisible(v: Viewer, employeeId: string) {
  const ids = await visibleIds(v);
  if (ids && !ids.includes(employeeId)) fail("You do not have access to this person's records.", "FORBIDDEN");
}
/** Approvers need the permission, the person in their scope, and may never decide on themselves. */
export async function assertDecider(v: Viewer, employeeId: string, p: Permission) {
  if (!v.permissions.includes(p)) fail("Your role does not allow this.", "FORBIDDEN");
  if (v.id === employeeId) fail("You can't decide on your own request.", "FORBIDDEN");
  await assertVisible(v, employeeId);
}
export const has = (v: Viewer, p: Permission) => v.permissions.includes(p);
