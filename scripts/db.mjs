// Runs the project's own Postgres cluster in .local/pgdata, on port 5440.
// It uses the installed Postgres programs and never touches the machine's main database service.
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

const PORT = "5440";
const dataDir = path.resolve(".local/pgdata");
const exe = process.platform === "win32" ? ".exe" : "";

function binDir() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const root = "C:/Program Files/PostgreSQL";
  if (process.platform === "win32" && existsSync(root)) {
    const newest = readdirSync(root).filter((v) => /^\d+$/.test(v)).sort((a, b) => Number(b) - Number(a))[0];
    if (newest) return `${root}/${newest}/bin`;
  }
  return "";
}
const bin = (name) => (binDir() ? path.join(binDir(), name + exe) : name);
const ready = () => {
  try {
    execFileSync(bin("pg_isready"), ["-h", "localhost", "-p", PORT], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

const command = process.argv[2];
if (command === "start") {
  if (!existsSync(dataDir)) {
    mkdirSync(".local", { recursive: true });
    execFileSync(bin("initdb"), ["-D", dataDir, "-U", "impala", "-A", "trust", "-E", "UTF8", "--locale=C"], { stdio: "inherit" });
    appendFileSync(path.join(dataDir, "postgresql.conf"), `\nport = ${PORT}\nlisten_addresses = 'localhost'\n`);
  }
  if (!ready()) {
    spawn(bin("pg_ctl"), ["-D", dataDir, "-l", path.resolve(".local/postgres.log"), "start"], { detached: true, stdio: "ignore" }).unref();
    for (let i = 0; i < 40 && !ready(); i++) await new Promise((r) => setTimeout(r, 250));
  }
  if (!ready()) throw new Error("Postgres did not start. See .local/postgres.log.");
  const found = execFileSync(bin("psql"), ["-w", "-h", "localhost", "-p", PORT, "-U", "impala", "-d", "postgres", "-tAc", "select 1 from pg_database where datname='impala_hrm'"]).toString().trim();
  if (!found) execFileSync(bin("createdb"), ["-w", "-h", "localhost", "-p", PORT, "-U", "impala", "impala_hrm"]);
  console.log(`Postgres is running on localhost:${PORT}, database impala_hrm.`);
} else if (command === "stop") {
  execFileSync(bin("pg_ctl"), ["-D", dataDir, "stop", "-m", "fast"], { stdio: "inherit" });
} else {
  console.log("Use: node scripts/db.mjs start | stop");
}
