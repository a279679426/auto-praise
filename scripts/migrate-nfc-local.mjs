// Apply the reviewed additive NFC migration to this project's local development database.
import assert from "node:assert/strict";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { loadProjectEnvironment, projectRoot } from "./environment.mjs";
import { require } from "../test/integration/business-fixture.mjs";

loadProjectEnvironment();
const migration = "20261117090000_nfc_remote_writer";
const path = "apps/server/prisma/migrations/" + migration + "/migration.sql";
const report = JSON.parse(
  await readFile("test/reports/nfc-stage-d.json", "utf8"),
);
assert.equal(report.status, "PASS");
assert.equal(report.coveredOperations, 28);
assert.ok(
  new Date(report.timestamp).getTime() >= (await stat(path)).mtimeMs,
  "Migration changed since isolated acceptance",
);
const sql = await readFile(path, "utf8");
const statements = sql
  .replace(/--[^\n]*/g, "")
  .split(";")
  .map((s) => s.trim())
  .filter(Boolean);
assert.ok(
  statements.every((s) =>
    /^(CREATE TABLE "Nfc\w+"|CREATE (?:UNIQUE )?INDEX "Nfc\w+" ON "Nfc\w+"|ALTER TABLE "Nfc\w+" ADD CONSTRAINT)/.test(
      s,
    ),
  ),
  "Only additive NFC migration statements are permitted",
);
assert.ok(
  [...sql.matchAll(/ALTER TABLE "([^"]+)"/g)].every((m) =>
    m[1].startsWith("Nfc"),
  ),
  "Existing tables must not be altered",
);
const url = new URL(process.env.DATABASE_URL);
assert.ok(
  ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
    url.pathname === "/auto_praise",
  "Only the named local development database is permitted",
);
const backup = JSON.parse(
  await readFile("test/reports/database-backup.json", "utf8"),
);
assert.equal(
  createHash("sha256")
    .update(await readFile(backup.file))
    .digest("hex"),
  backup.sha256,
);
const pg = require("pg");
const db = new pg.Pool({
  connectionString: url.href,
  connectionTimeoutMillis: 3000,
});
try {
  const applied = new Set(
    (
      await db.query(
        'SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
      )
    ).rows.map((r) => r.migration_name),
  );
  const pending = (
    await readdir("apps/server/prisma/migrations", { withFileTypes: true })
  )
    .filter((x) => x.isDirectory() && !applied.has(x.name))
    .map((x) => x.name);
  assert.ok(
    pending.length === 0 || (pending.length === 1 && pending[0] === migration),
    "Other pending migrations require their own review",
  );
  const schema = await readFile(
    "backup/2026-11-17-stage-d/schema.prisma",
    "utf8",
  );
  const tables = [...schema.matchAll(/^model (\w+)\s*\{/gm)].map((m) => m[1]);
  async function snapshot() {
    const values = {};
    for (const table of tables) {
      assert.match(table, /^\w+$/);
      const rows = (
        await db.query(
          `SELECT row_to_json(t)::text AS value FROM "${table}" t ORDER BY row_to_json(t)::text`,
        )
      ).rows.map((r) => r.value);
      values[table] = {
        count: rows.length,
        sha256: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
      };
    }
    return values;
  }
  const before = await snapshot();
  const result = spawnSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    {
      cwd: join(projectRoot, "apps/server"),
      env: process.env,
      encoding: "utf8",
      windowsHide: true,
      timeout: 30000,
    },
  );
  assert.equal(
    result.status,
    0,
    "Local migration failed; inspect Prisma state before proceeding",
  );
  const after = await snapshot();
  assert.deepEqual(
    after,
    before,
    "Existing business data changed; no automatic rollback was attempted",
  );
  const record = {
    status: "PASS",
    database: "local auto_praise",
    migration,
    appliedThisRun: pending.length === 1,
    additiveOnly: true,
    existingTablesUnchanged: true,
    tableDigests: after,
    backupSha256: backup.sha256,
    timestamp: new Date().toISOString(),
  };
  await writeFile(
    "test/reports/nfc-local-migration.json",
    JSON.stringify(record, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      status: record.status,
      migration,
      appliedThisRun: record.appliedThisRun,
      existingTablesUnchanged: true,
      verifiedTableCount: tables.length,
    }),
  );
} finally {
  await db.end();
}
