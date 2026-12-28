"""Verify an in-place NFC Link validation APK upgrade on the connected nova 9."""

import hashlib
import json
from pathlib import Path
import sqlite3
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[2]
ADB = ROOT / ".tooling/android-sdk/platform-tools/adb.exe"
PACKAGE = "com.autopraise.nfcwriter.validation"
EVIDENCE = ROOT / "test/reports/android-stage-g"


def adb(*args):
    result = subprocess.run([str(ADB), *args], capture_output=True, check=True, timeout=45)
    return result.stdout


def snapshot(name):
    adb("shell", "am", "force-stop", PACKAGE)
    path = EVIDENCE / name
    path.mkdir(parents=True, exist_ok=False)
    database = "nfc-writer.db"
    for suffix in ("", "-wal", "-shm"):
        filename = database + suffix
        try:
            content = adb("exec-out", "run-as", PACKAGE, "cat", "databases/" + filename)
        except subprocess.CalledProcessError:
            if not suffix:
                raise
            continue
        (path / filename).write_bytes(content)
    with sqlite3.connect(path / database) as conn:
        assert conn.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        tables = {}
        for table in ("local_operations", "remote_attempts", "result_outbox", "pending_detections"):
            exists = conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()
            if not exists:
                continue
            rows = conn.execute(f"SELECT * FROM {table} ORDER BY rowid").fetchall()
            tables[table] = {"rows": len(rows), "sha256": hashlib.sha256(json.dumps(rows).encode()).hexdigest()}
        return tables


if __name__ == "__main__":
    apk = Path(sys.argv[1]).resolve()
    evidence_dir = EVIDENCE / apk.name.removesuffix(".apk") if len(sys.argv) < 3 else EVIDENCE / sys.argv[2]
    EVIDENCE = evidence_dir
    version_args = ("shell", "cmd", "package", "list", "packages", "--show-versioncode", PACKAGE)
    previous = adb(*version_args).decode().split("versionCode:")[1].strip()
    before = snapshot("before-upgrade")
    assert b"Success" in adb("install", "-r", str(apk))
    current = adb(*version_args).decode().split("versionCode:")[1].strip()
    after = snapshot("after-upgrade")
    assert before == after, "Existing Room records changed during APK replacement"
    assert int(current) > int(previous), "APK version code did not increase"
    result = {"status": "PASS", "sameSigningAcceptedByAndroid": True, "previousVersionCode": previous,
              "versionCode": current, "preserved": after}
    (EVIDENCE / "upgrade.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result))
