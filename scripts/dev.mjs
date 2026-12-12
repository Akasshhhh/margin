import { spawn, spawnSync } from "node:child_process";
import process from "node:process";

const run = (cmd, args, opts = {}) =>
  spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32", ...opts });

console.log("[dev] starting Postgres…");
const up = run("docker", ["compose", "up", "-d", "--wait", "db"]);
if (up.status !== 0) {
  console.error("[dev] could not start Postgres. Is Docker running?");
  process.exit(1);
}

console.log("[dev] applying migrations…");
const mig = run("npm", ["--prefix", "server", "run", "migrate"]);
if (mig.status !== 0) process.exit(1);

const procs = [];
function start(name, cmd, args) {
  const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
  const prefix = `[${name}] `;
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (buf) => {
      for (const line of buf.toString().split("\n")) {
        if (line.trim()) console.log(prefix + line);
      }
    });
  }
  child.on("exit", (code) => {
    console.log(`${prefix}exited with ${code}`);
    shutdown(code ?? 1);
  });
  procs.push(child);
}

function shutdown(code) {
  for (const p of procs) {
    if (!p.killed) p.kill("SIGTERM");
  }
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

start("api", "npm", ["--prefix", "server", "run", "dev"]);
start("web", "npm", ["--prefix", "web", "run", "dev", "--", "-p", "3001"]);
