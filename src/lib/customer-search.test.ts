import { describe, expect, test } from "vitest";
import { buildCustomerTokenMatch, customerTokenIdsQuery } from "./customer-search";

describe("customer token search SQL", () => {
  test("uses one primary-key range per name word and intersects them", () => {
    const match = buildCustomerTokenMatch("Mary ann", false);
    expect(match.valid).toBe(true);
    expect(match.withClause).toContain("token >= ? AND token < ?");
    expect(match.withClause).toContain("kind = 'name'");
    expect(match.matchJoins).toContain("INNER JOIN name_match_1");
    expect(customerTokenIdsQuery("Mary ann", false).sql).toContain("FROM name_match_0 INNER JOIN name_match_1");
    expect(match.withClause).not.toContain("LIKE");
    expect(match.bindings).toEqual(["mary", "mary\uffff", "ann", "ann\uffff"]);
  });

  test("keeps phone out of Home name-only scope and includes last-four range for Sales", () => {
    const home = customerTokenIdsQuery("0123", false);
    expect(home.valid).toBe(false);
    const sales = customerTokenIdsQuery("0123", true);
    expect(sales.valid).toBe(true);
    expect(sales.sql).toContain("kind = 'phone'");
    expect(sales.sql).toContain("kind = 'phone_last4'");
  });

  test("rejects below-minimum terms without touching customers", () => {
    expect(customerTokenIdsQuery("a", true)).toEqual({ sql: "SELECT id FROM customers WHERE 0", bindings: [], valid: false });
    expect(customerTokenIdsQuery("12", true)).toEqual({ sql: "SELECT id FROM customers WHERE 0", bindings: [], valid: false });
  });
});
