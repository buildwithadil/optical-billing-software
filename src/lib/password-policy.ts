import type { Role } from "./session";
import { passwordSchemaForRole } from "../../shared/schemas";

export function passwordPolicyError(role: Role, password: string): string | null {
  const result = passwordSchemaForRole(role).safeParse(password);
  return result.success ? null : result.error.issues[0].message;
}
