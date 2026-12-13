import { spawn, spawnSync } from "node:child_process";
import process from "node:process";

const port = process.env.PORT ?? "3001";

const migrate = spawnSync("npm", ["--prefix", "server", "run", "migrate"], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (migrate.status !== 0) {
  console.error("[serve] migrations failed");
  process.exit(1);
}

const children = [];

function start(name, cmd, args) {
  const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
  const tag = `[${name}] `;
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (buf) => {
      for (const line of buf.toString().split("\n")) {
        if (line.trim()) console.log(tag + line);
      }
    });
  }
  child.on("exit", (code) => {
    console.log(`${tag}exited with ${code}`);
    shutdown(code ?? 1);
  });
  children.push(child);
}

function shutdown(code) {
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

start("api", "npm", ["--prefix", "server", "run", "start"]);
start("web", "npm", ["--prefix", "web", "run", "start", "--", "-p", port]);
