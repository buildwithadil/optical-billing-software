import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { PBKDF2_ITERATIONS, verifyPassword } from "../src/lib/crypto.ts";

const scriptPath = fileURLToPath(new URL("./make-password-hash.mjs", import.meta.url));

function runHashScript(password) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      stdio: ["pipe", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal, stdout, stderr }));
    child.stdin.end(`${password}\n`);
  });
}

describe("password hash utility", () => {
  test("generates an app-verifiable hash without echoing the password", async () => {
    const password = "utility-only secret 42";
    const result = await runHashScript(password);

    expect(result.code).toBe(0);
    expect(result.signal).toBeNull();
    expect(result.stderr).toBe("");
    expect(result.stdout).toMatch(new RegExp(`^${PBKDF2_ITERATIONS}:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+\\n$`, "u"));
    expect(result.stdout).not.toContain(password);
    await expect(verifyPassword(password, result.stdout.trim())).resolves.toBe(true);
  });
});
