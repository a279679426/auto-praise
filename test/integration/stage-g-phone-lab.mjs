import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { loadProjectEnvironment } from "../../scripts/environment.mjs";
import { isolatedDatabase } from "./business-fixture.mjs";

loadProjectEnvironment();
const directory = "test/reports/android-stage-g";
await mkdir(directory, { recursive: true });
const oldLab = JSON.parse(await readFile(".tooling/nfc-e-tls/lab.json", "utf8"));
if (!/^auto_praise_acceptance_[a-f0-9]{32}$/.test(oldLab.database))
  throw Error("仅支持复制现有独立验收数据库");

const url = new URL(process.env.DATABASE_URL);
url.pathname = "/" + oldLab.database;
const file = resolve(directory, "isolated-phone-" + randomUUID() + ".dump");
const dump = spawnSync(process.env.PG_DUMP_PATH ?? "pg_dump", [
  "--host", url.hostname, "--port", url.port || "5432", "--username", decodeURIComponent(url.username),
  "--dbname", oldLab.database, "--format=custom", "--no-owner", "--no-privileges", "--file", file,
], {
  windowsHide: true, timeout: 60000, encoding: "utf8",
  env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
});
if (dump.status !== 0) throw Error("验收库备份失败");
const db = await isolatedDatabase(url.href, [], {
  file, sha256: createHash("sha256").update(await readFile(file)).digest("hex"),
});
process.env.NFC_PHONE_LAB_STATE = ".tooling/nfc-e-tls/stage-g-lab.json";
process.env.NFC_PHONE_LAB_STAGE_G = "1";
await writeFile(process.env.NFC_PHONE_LAB_STATE, JSON.stringify({ database: db.name }));
process.argv.push("--resume");
await import("./nfc-phone-lab.mjs");
