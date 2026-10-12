import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const binSuffix = process.platform === "win32" ? ".cmd" : "";
const bin = (name) => resolve(root, "node_modules", ".bin", `${name}${binSuffix}`);
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

execFileSync(npm, ["run", "build:web"], {
  cwd: root,
  stdio: "inherit"
});

const processes = [
  spawn(
    bin("tailwindcss"),
    [
      "-c",
      "tailwind.config.cjs",
      "-i",
      "./web/src/styles/input.css",
      "-o",
      "./web/src/styles/tailwind.css",
      "--watch"
    ],
    { cwd: root, stdio: "inherit" }
  ),
  spawn(bin("vite"), ["build", "--watch", "--config", "web/vite.config.mjs"], {
    cwd: root,
    stdio: "inherit"
  }),
  spawn(bin("wrangler"), ["dev", "--config", "wrangler.toml"], {
    cwd: root,
    stdio: "inherit"
  })
];

let shuttingDown = false;

function shutdown(exitCode) {
  if (shuttingDown) return;
  shuttingDown = true;

  for (const child of processes) {
    child.kill("SIGTERM");
  }

  process.exit(exitCode);
}

for (const child of processes) {
  child.on("exit", (code) => {
    if (!shuttingDown && code !== 0 && code !== null) {
      shutdown(code);
    }
  });
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
