import type { Role } from "./session";

export function passwordPolicyError(role: Role, password: string): string | null {
  const minimumLength = role === "admin" ? 10 : 6;

  if (password.length < minimumLength) {
    return role === "admin"
      ? "Admin passwords must be at least 10 characters"
      : "Shopkeeper passwords or PINs must be at least 6 characters or digits";
  }

  return null;
}
