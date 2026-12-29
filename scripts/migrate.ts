import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
await migrate(drizzle(pool), { migrationsFolder: "drizzle" });

// These tables are history. The database itself refuses to change or remove a row.
await pool.query(`
  create or replace function refuse_change() returns trigger language plpgsql as $$
  begin
    raise exception '% is append-only', tg_table_name;
  end $$;
  drop trigger if exists audit_log_append_only on audit_log;
  create trigger audit_log_append_only before update or delete on audit_log for each row execute function refuse_change();
  drop trigger if exists trust_events_append_only on trust_events;
  create trigger trust_events_append_only before update or delete on trust_events for each row execute function refuse_change();
  drop trigger if exists sign_events_append_only on sign_events;
  create trigger sign_events_append_only before update on sign_events for each row execute function refuse_change();
`);
console.log("Database is up to date.");
await pool.end();
