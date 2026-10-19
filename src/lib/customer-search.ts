import { parseCustomerSearch } from "../../shared/customerTokens";

interface CustomerTokenMatch {
  valid: boolean;
  withClause: string;
  firstAlias: string | null;
  customerJoins: (customerAlias: string) => string;
  matchJoins: string;
  bindings: string[];
}

function addRange(
  ctes: string[],
  aliases: string[],
  bindings: string[],
  alias: string,
  kindSql: string,
  prefix: string
): void {
  ctes.push(`${alias} AS (SELECT customer_id FROM customer_search_tokens WHERE ${kindSql} AND token >= ? AND token < ? GROUP BY customer_id)`);
  aliases.push(alias);
  bindings.push(prefix, `${prefix}\uffff`);
}

/** Build token CTEs; every name word gets its own CTE so all words intersect. */
export function buildCustomerTokenMatch(query: string, includePhone: boolean): CustomerTokenMatch {
  const parsed = parseCustomerSearch(query);
  const ctes: string[] = [];
  const aliases: string[] = [];
  const bindings: string[] = [];
  if (parsed.valid) {
    parsed.namePrefixes.forEach((prefix, index) => addRange(ctes, aliases, bindings, `name_match_${index}`, "kind = 'name'", prefix));
    if (includePhone) {
      parsed.phonePrefixes.forEach((prefix, index) => {
        const kind = parsed.phoneLast4.includes(prefix)
          ? "(kind = 'phone' OR kind = 'phone_last4')"
          : "kind = 'phone'";
        addRange(ctes, aliases, bindings, `phone_match_${index}`, kind, prefix);
      });
    }
  }
  const valid = parsed.valid && aliases.length > 0;
  return {
    valid,
    withClause: valid ? `WITH ${ctes.join(", ")}` : "",
    firstAlias: valid ? aliases[0] : null,
    customerJoins: (customerAlias) => aliases.map((alias) => `INNER JOIN ${alias} ON ${alias}.customer_id = ${customerAlias}.id`).join(" "),
    matchJoins: aliases.slice(1).map((alias) => `INNER JOIN ${alias} ON ${alias}.customer_id = ${aliases[0]}.customer_id`).join(" "),
    bindings
  };
}

export function customerTokenIdsQuery(query: string, includePhone: boolean): { sql: string; bindings: string[]; valid: boolean } {
  const match = buildCustomerTokenMatch(query, includePhone);
  if (!match.valid || !match.firstAlias) return { sql: "SELECT id FROM customers WHERE 0", bindings: [], valid: false };
  return {
    sql: `${match.withClause} SELECT ${match.firstAlias}.customer_id AS id FROM ${match.firstAlias} ${match.matchJoins}`,
    bindings: match.bindings,
    valid: true
  };
}
