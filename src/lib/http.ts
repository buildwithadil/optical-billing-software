import { BlazeError } from "blazefw";
import type { BlazeRequest } from "blazefw";
import { z } from "zod";
import type { Env } from "../types";

export const MAX_JSON_BODY_BYTES = 512 * 1024;

export async function parseJson<S extends z.ZodType>(
  req: BlazeRequest<Env>,
  schema: S
): Promise<z.output<S>> {
  let payload: unknown;

  try {
    const declaredLength = req.header("Content-Length");
    if (declaredLength) {
      const length = Number(declaredLength);
      if (!Number.isSafeInteger(length) || length < 0 || length > MAX_JSON_BODY_BYTES) {
        throw new BlazeError(413, "Request body is too large", { code: "PAYLOAD_TOO_LARGE" });
      }
    }

    const body = await req.arrayBuffer();
    if (body.byteLength > MAX_JSON_BODY_BYTES) {
      throw new BlazeError(413, "Request body is too large", { code: "PAYLOAD_TOO_LARGE" });
    }
    payload = JSON.parse(new TextDecoder().decode(body)) as unknown;
  } catch (error) {
    if (error instanceof BlazeError) throw error;
    throw new BlazeError(422, "Invalid JSON body", { code: "VALIDATION", fields: { body: "Enter a valid JSON body" } });
  }

  const result = schema.safeParse(payload);
  if (!result.success) {
    const fields: Record<string, string> = {};

    for (const issue of result.error.issues) {
      const field = issue.path.length > 0 ? issue.path.join(".") : "body";
      fields[field] ??= issue.message;
    }

    throw new BlazeError(422, "Validation failed", {
      code: "VALIDATION",
      fields
    });
  }

  return result.data;
}

export function parseQuery<S extends z.ZodType>(
  req: BlazeRequest<Env>,
  schema: S
): z.output<S> {
  const result = schema.safeParse(Object.fromEntries(req.query));
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const field = issue.path.length > 0 ? issue.path.join(".") : "query";
      fields[field] ??= issue.message;
    }
    throw new BlazeError(422, "Validation failed", { code: "VALIDATION", fields });
  }
  return result.data;
}

export function jsonMeta(value: unknown): string {
  return JSON.stringify(value);
}
