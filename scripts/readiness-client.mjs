import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

export const fixture = JSON.parse(await readFile(process.env.READINESS_FIXTURE, "utf8"));
export const base = fixture.base;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname), "Synthetic readiness checks require a local URL");
let cookie = "";
export async function apiResult(method, path, body) {
  const response = await fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const next = response.headers.get("set-cookie");
  if (next) cookie = next.split(";")[0];
  const payload = await response.json();
  return { status: response.status, payload };
}
export async function api(method, path, body) {
  const { status, payload } = await apiResult(method, path, body);
  assert.ok(status >= 200 && status < 300, `${method} ${path}: ${status} ${payload.code ?? ""}`);
  return payload;
}
export async function loginApi() { return api("POST", "/api/auth/login", { username: fixture.username, password: fixture.password }); }
