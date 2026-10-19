import { describe, expect, test } from "vitest";
import { ApiError, apiErrorMessage, apiStatusMessage } from "./api";

describe("global API error messages", () => {
  test.each([
    [400, "Fix highlighted fields."],
    [401, "Session expired. Sign in again."],
    [403, "You don't have access to this."],
    [404, "Not found."],
    [409, "Conflict. Reload and try again."],
    [422, "Fix highlighted fields."],
    [429, "Too many attempts. Try again in a few minutes."],
    [500, "Something went wrong. Try again."],
    [503, "Something went wrong. Try again."]
  ])("maps HTTP %s to the product message", (status, message) => {
    expect(apiStatusMessage(status)).toBe(message);
    expect(apiErrorMessage(new ApiError(status, { error: "server detail" }))).toBe(message);
  });

  test("maps a failed fetch to the offline message", () => {
    expect(apiErrorMessage(new TypeError("Failed to fetch"))).toBe("No connection. Try again.");
  });
});
