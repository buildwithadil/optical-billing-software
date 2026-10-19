import { describe, expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

describe("D1 measurement host guard", () => {
  test("measurement script requires an explicit allowed host", () => {
    expect(() => execFileSync(process.execPath, [resolve("scripts/measure-d1-search.mjs")], {
      env: { ...process.env, D1_MEASURE_URL: "https://not-allowed.example", D1_MEASURE_ALLOWED_HOSTS: "staging.example", D1_MEASURE_USERNAME: "admin", D1_MEASURE_PASSWORD: "secret", D1_MEASURE_SHOP_ID: "shop" },
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
    })).toThrow(/not in D1_MEASURE_ALLOWED_HOSTS/u);
  });
});
