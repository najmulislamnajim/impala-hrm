import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is missing. Copy .env.example to .env.local.");

// Next reloads modules in development, so the pool lives on globalThis.
const store = globalThis as unknown as { __pool?: Pool };
export const pool = (store.__pool ??= new Pool({ connectionString: url, max: 10 }));

export const db = drizzle(pool, { schema, casing: "snake_case" });
export type Db = NodePgDatabase<typeof schema>;
export type Tx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];
export * from "./schema";
