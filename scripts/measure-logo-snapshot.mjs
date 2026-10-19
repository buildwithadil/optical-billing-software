// Local-only measurement. Run against a disposable, pre-0007 database/Worker.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { deflateSync } from "node:zlib";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

const crc = (bytes) => {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
};
const chunk = (type, bytes) => {
  const kind = Buffer.from(type);
  const size = Buffer.alloc(4); size.writeUInt32BE(bytes.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc(Buffer.concat([kind, bytes])));
  return Buffer.concat([size, kind, bytes, checksum]);
};
// A real 300px raster: optical blue circles plus deterministic texture. No padding.
export function pngNear(targetBytes) {
  const noise = Buffer.alloc(300 * 300 * 3);
  let seed = 1729;
  for (let index = 0; index < noise.length; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    noise[index] = seed >>> 24;
  }
  function encode(texturedPixels) {
    const raw = Buffer.alloc(300 * (1 + 300 * 3));
    for (let y = 0; y < 300; y++) for (let x = 0; x < 300; x++) {
      const pixel = y * 300 + x, offset = y * 901 + 1 + x * 3;
      const circle = (x - 90) ** 2 + (y - 200) ** 2 < 45 ** 2 || (x - 210) ** 2 + (y - 200) ** 2 < 45 ** 2;
      const rgb = pixel < texturedPixels ? noise.subarray(pixel * 3, pixel * 3 + 3) : circle ? [20, 110, 180] : [245, 245, 245];
      raw.set(rgb, offset);
    }
    const header = Buffer.alloc(13); header.writeUInt32BE(300); header.writeUInt32BE(300, 4); header[8] = 8; header[9] = 2;
    return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
  }
  let low = 0, high = 90000;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (encode(middle).length <= targetBytes) low = middle; else high = middle - 1;
  }
  return encode(low);
}

async function main() {
const base = process.env.LOGO_URL;
const path = process.env.LOGO_DB_PATH;
assert.ok(base && path && process.env.LOGO_USERNAME && process.env.LOGO_PASSWORD);
assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
const db = new DatabaseSync(path);
let cookie = "";
async function request(method, endpoint, body) {
  const response = await fetch(`${base}/api${endpoint}`, {
    method, headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (response.headers.get("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
  return { status: response.status, body: await response.json() };
}
assert.equal((await request("POST", "/auth/login", { username: process.env.LOGO_USERNAME, password: process.env.LOGO_PASSWORD })).status, 200);
const shop = (await request("POST", "/shops", { name: "Logo Storage Probe", invoice_prefix: "LSP", invoice_format: "{PREFIX}/{FY}/{SEQ4}" })).body;
const customer = (await request("POST", "/customers", { name: "Logo Probe Customer", phone: "9000000078" })).body;
const columns = db.prepare("PRAGMA table_info(sales)").all().map((column) => column.name);

function sizeForThousand(sale, withoutLogo) {
  const memory = new DatabaseSync(":memory:");
  memory.exec("PRAGMA foreign_keys = OFF");
  const tableSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='sales'").get().sql;
  memory.exec(tableSql);
  for (const row of db.prepare("SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name='sales' AND sql IS NOT NULL").all()) memory.exec(row.sql);
  const insert = memory.prepare(`INSERT INTO sales (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`);
  const snapshot = JSON.parse(sale.shop_snapshot);
  if (withoutLogo) snapshot.logo_data_url = null;
  memory.exec("BEGIN");
  for (let index = 1; index <= 1000; index++) {
    const row = { ...sale, id: randomUUID(), seq: index, invoice_no: `LSP/26-27/${String(index).padStart(4, "0")}`, shop_snapshot: JSON.stringify(snapshot) };
    insert.run(...columns.map((column) => row[column]));
  }
  memory.exec("COMMIT");
  const bytes = memory.prepare("PRAGMA page_count").get().page_count * memory.prepare("PRAGMA page_size").get().page_size;
  memory.close(); return bytes;
}

const results = [];
for (const kb of [40, 150]) {
  const png = pngNear(kb * 1024), dataUrl = `data:image/png;base64,${png.toString("base64")}`;
  const upload = await request("PATCH", "/shops", { id: shop.id, logo_data_url: dataUrl });
  // The old transport limit rejects 150 KB PNG after base64 expansion. Seed the
  // same valid image locally only to measure the stored-record/sale behavior.
  if (upload.status !== 200) db.prepare("UPDATE shops SET logo_data_url = ? WHERE id = ?").run(dataUrl, shop.id);
  const created = await request("POST", "/sales", {
    id: randomUUID(), shop_id: shop.id, customer_id: customer.id,
    items: [{ category_name: "Frame", qty: 1, unit_price_paise: 10000 }], discount: { type: "amount", amount_paise: 0 }
  });
  assert.equal(created.status, 201);
  const sale = db.prepare("SELECT * FROM sales WHERE id = ?").get(created.body.id);
  const rowBytes = Object.values(sale).reduce((sum, value) => sum + (value == null ? 0 : Buffer.byteLength(String(value))), 0);
  const bytes1000 = sizeForThousand(sale, false), baseline1000 = sizeForThousand(sale, true);
  results.push({ pngBytes: png.length, dataUrlBytes: dataUrl.length, originalUploadStatus: upload.status,
    shopSnapshotBytes: Buffer.byteLength(sale.shop_snapshot), customerSnapshotBytes: Buffer.byteLength(sale.customer_snapshot),
    salesRowValueBytes: rowBytes, bytes1000, baseline1000, extraBytes1000: bytes1000 - baseline1000 });
}
console.log(JSON.stringify({ revision: "v1.4.1-perf", results, rowMethod: "Sum of UTF-8 stored value bytes; excludes SQLite record/index overhead", storageMethod: "MEASURED SQLite page_count × page_size for 1,000 cloned sales with identical indexes, with vs without image; no related-row cost included" }, null, 2));
db.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
