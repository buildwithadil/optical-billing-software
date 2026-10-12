import { describe, expect, test } from "vitest";
import {
  PBKDF2_ITERATIONS,
  constantTimeEqual,
  createRandomToken,
  hashPassword,
  sha256Hex,
  verifyPassword
} from "../src/lib/crypto";

describe("authentication crypto helpers", () => {
  test("hashes and verifies a password using the documented format", async () => {
    const stored = await hashPassword("correct horse battery staple");
    const parts = stored.split(":");

    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe(String(PBKDF2_ITERATIONS));
    expect(parts[1]).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(parts[2]).toMatch(/^[A-Za-z0-9_-]+$/u);
    await expect(verifyPassword("correct horse battery staple", stored)).resolves.toBe(true);
    await expect(verifyPassword("wrong password", stored)).resolves.toBe(false);
  });

  test("creates a 32-byte URL-safe token and hashes tokens with SHA-256", async () => {
    const token = createRandomToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(createRandomToken()).not.toBe(token);
    await expect(sha256Hex("hello")).resolves.toBe(
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
    );
  });

  test("compares byte arrays without returning early for unequal lengths", () => {
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1]))).toBe(false);
  });
});
