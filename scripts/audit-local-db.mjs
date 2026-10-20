import { execFileSync } from "node:child_process";

function query(sql) {
  const output = execFileSync(
    "npx",
    [
      "wrangler", "d1", "execute", "DB", "--local",
      "--json", `--command=${sql}`,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }
  );

  const parsed = JSON.parse(output);
  const entry = Array.isArray(parsed) ? parsed[0] : parsed;

  if (entry?.success === false) {
    throw new Error(JSON.stringify(entry.errors ?? entry));
  }

  return entry?.results ?? [];
}

const tables = query(`
  SELECT name
  FROM sqlite_master
  WHERE type = 'table'
    AND name NOT LIKE 'sqlite_%'
    AND name NOT LIKE '_cf_%'
  ORDER BY name;
`).map(row => row.name);

console.log("\n=== LOCAL TABLE ROW COUNTS ===");
for (const table of tables) {
  const quoted = '"' + table.replaceAll('"', '""') + '"';
  const rows = query(`SELECT COUNT(*) AS count FROM ${quoted};`);
  console.log(`${table}: ${rows[0]?.count ?? "unknown"}`);
}

console.log("\n=== USERS (CREDENTIALS OMITTED) ===");
console.log(query(`
  SELECT id, role, active
  FROM users
  ORDER BY role, id;
`));

console.log("\n=== FOREIGN KEYS ===");
for (const table of tables) {
  const quoted = "'" + table.replaceAll("'", "''") + "'";
  const rows = query(`PRAGMA foreign_key_list(${quoted});`);
  if (rows.length) {
    console.log(`\n${table}:`);
    console.log(rows);
  }
}

console.log("\n=== TABLE SCHEMAS ===");
for (const table of tables) {
  const quoted = "'" + table.replaceAll("'", "''") + "'";
  console.log(`\n${table}:`);
  console.log(query(`PRAGMA table_info(${quoted});`));
}

console.log("\nAudit complete. No data was modified.");
