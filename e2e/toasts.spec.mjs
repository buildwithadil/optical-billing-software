import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const cases = [
  { name: "500", status: 500, message: "Something went wrong. Try again." },
  { name: "403", status: 403, message: "You don't have access to this." },
  { name: "401", status: 401, message: "Session expired. Sign in again." },
  { name: "422", status: 422, message: "Fix highlighted fields." },
  { name: "network", status: 0, message: "No connection. Try again." }
];
const user = { id: "00000000-0000-4000-8000-000000000001", username: "test", name: "Test User", role: "admin" };

const browser = await chromium.launch({ headless: true });
try {
  for (const scenario of cases) {
    const page = await browser.newPage();
    await page.route("**/api/auth/setup", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ open: false }) }));
    await page.route("**/api/auth/session", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user }) }));
    await page.route("**/api/auth/me", (route) => {
      if (scenario.status === 0) return route.abort("failed");
      return route.fulfill({ status: scenario.status, contentType: "application/json", body: JSON.stringify({ error: "forced test failure" }) });
    });
    await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
    const toast = page.getByRole("status");
    await toast.waitFor();
    assert.equal((await toast.textContent())?.replace("Dismiss", "").trim(), scenario.message, `${scenario.name} toast`);
    if (scenario.status === 401) await page.waitForURL("**/login");
    await page.close();
  }
} finally {
  await browser.close();
}
