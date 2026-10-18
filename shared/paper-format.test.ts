import { describe, expect, test } from "vitest";
import { paperFormatFromSnapshot } from "./paper-format";

describe("paper format snapshot compatibility", () => {
  test("uses the new paper_format value", () => {
    expect(paperFormatFromSnapshot({ paper_format: "5X7", paper_size: "A4" })).toBe("5X7");
  });

  test("falls back from a legacy paper_size snapshot", () => {
    expect(paperFormatFromSnapshot({ paper_size: "THERMAL80" })).toBe("THERMAL80");
    expect(paperFormatFromSnapshot({ paper_size: "A4" })).toBe("A4");
  });

  test("uses the new default for an incomplete snapshot", () => {
    expect(paperFormatFromSnapshot({})).toBe("5X7");
  });
});
