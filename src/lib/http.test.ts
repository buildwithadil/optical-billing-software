import { BlazeRequest } from "blazefw";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import { MAX_JSON_BODY_BYTES, parseJson } from "./http";
import type { Env } from "../types";

function request(body: string): BlazeRequest<Env> {
  return new BlazeRequest(
    new Request("https://example.test/api/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body
    }),
    {} as Env,
    {} as ExecutionContext
  );
}

describe("JSON request parsing", () => {
  test("parses a validated JSON body", async () => {
    const result = await parseJson(request('{"name":"Main shop"}'), z.object({ name: z.string() }));
    expect(result).toEqual({ name: "Main shop" });
  });

  test("rejects bodies above the worker request limit", async () => {
    const body = JSON.stringify({ value: "x".repeat(MAX_JSON_BODY_BYTES) });
    await expect(parseJson(request(body), z.object({ value: z.string() }))).rejects.toMatchObject({
      status: 413,
      meta: { code: "PAYLOAD_TOO_LARGE" }
    });
  });
});
