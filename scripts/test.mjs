// Runs the tests against their own database, so the demo data is never touched.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import pg from "pg";

const local = parseEnv(readFileSync(".env.local", "utf8"));
const url = new URL(process.env.DATABASE_URL ?? local.DATABASE_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("Tests only run against a local database.");
const name = "impala_hrm_test";
const admin = new pg.Client({ connectionString: Object.assign(new URL(url), { pathname: "/postgres" }).href });
await admin.connect();
if (!(await admin.query("select 1 from pg_database where datname = $1", [name])).rowCount) await admin.query(`create database ${name}`);
await admin.end();
url.pathname = `/${name}`;

// No outside service is called from a test.
const env = { ...process.env, ...local, DATABASE_URL: url.href, STORAGE_DIR: ".local/test/storage", ANTHROPIC_API_KEY: "", SMTP_URL: "" };
const run = (...args) => {
  const r = spawnSync(process.execPath, ["--import", "tsx", ...args], { env, stdio: "inherit" });
  if (r.status) process.exit(r.status);
};
run("scripts/migrate.ts");
run("scripts/seed.ts");
run("--test", "--test-concurrency=1", ...readdirSync("tests").filter((f) => f.endsWith(".test.ts")).map((f) => `tests/${f}`));
