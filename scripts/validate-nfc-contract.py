"""Validate stage-A design artifacts, not the running API or NFC hardware.

Run: python -X utf8 scripts/validate-nfc-contract.py
Requires jsonschema (already available in the current development environment).
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

ROOT = Path(__file__).resolve().parents[1]
DIRECTORY = ROOT / "plan" / "stage-a"


def read(name: str):
    return json.loads((DIRECTORY / name).read_text(encoding="utf-8"))


def main() -> None:
    spec = read("nfc-openapi.json")
    cases = read("contract-cases.json")
    model = read("nfc-state-model.json")
    failures: list[str] = []
    checks = 0

    def check(ok: bool, label: str) -> None:
        nonlocal checks
        checks += 1
        if not ok:
            failures.append(label)

    def walk(value):
        if isinstance(value, dict):
            for key, child in value.items():
                if key == "$ref":
                    try:
                        assert child.startswith("#/")
                        target = spec
                        for segment in child[2:].split("/"):
                            target = target[segment.replace("~1", "/").replace("~0", "~")]
                        check(True, child)
                    except (KeyError, AssertionError, TypeError):
                        check(False, "unresolved ref: " + str(child))
                else:
                    walk(child)
        elif isinstance(value, list):
            for child in value:
                walk(child)

    walk(spec)
    schemas = spec["components"]["schemas"]
    check(spec["openapi"] == "3.1.0", "OpenAPI version")
    check(spec["info"]["version"] == cases["contractVersion"] == model["version"], "contract versions")
    check(schemas["TaskStatus"]["enum"] == model["taskStatuses"], "status enums")
    ids: set[str] = set()
    operations = 0
    for path, methods in spec["paths"].items():
        for method, op in methods.items():
            operations += 1
            check(method in {"get", "post", "patch", "delete", "put"}, "method: " + path)
            check(op["operationId"] not in ids, "duplicate operationId: " + op["operationId"])
            ids.add(op["operationId"])
            declared = {p["name"] for p in op.get("parameters", []) if p["in"] == "path" and p.get("required")}
            check(set(re.findall(r"\{([^}]+)\}", path)) == declared, "path parameters: " + path)
            expected = "AdminBearer" if path.startswith("/api/admin/") else "TerminalBearer"
            public = op["operationId"] in {"startPairing", "completePairing"}
            check(op["security"] == ([] if public else [{expected: []}]), "security: " + path)
            check("200" in op["responses"] and "default" in op["responses"], "response shape: " + path)

    for name, schema in schemas.items():
        try:
            Draft202012Validator.check_schema(schema)
            check(True, "schema: " + name)
        except Exception as error:
            check(False, "schema: " + name + ": " + str(error))
    for case in cases["schemaCases"]:
        root = {"$ref": "#/components/schemas/" + case["schema"], "components": spec["components"]}
        validator = Draft202012Validator(root, format_checker=FormatChecker())
        valid = not list(validator.iter_errors(case["value"]))
        check(valid == case["valid"], "payload case: " + case["name"])

    # Executable design model. These traces validate the declared contract,
    # not implementation behavior or the truth of physical NFC evidence.
    for case in cases["behaviorCases"]:
        state = case["from"]
        authorized = state in {"WRITING", "VERIFYING"}
        prechecked = False
        valid = True
        for event in case["events"]:
            target = model["transitions"].get(state, {}).get(event)
            if target is None or (event == "authorize" and not prechecked) or (event == "writing" and not (authorized and prechecked)):
                valid = False
                break
            if event == "precheck_passed":
                prechecked = True
            if event == "authorize":
                authorized = True
            if authorized and event in {"expire", "lease_expired", "failed"}:
                target = "UNKNOWN_RESULT"
            if authorized and event == "cancel":
                target = state
            state = target
        check(valid == case["valid"] and (not valid or state == case["final"]), "trace: " + case["name"])

    # Documentation links, encoding and fences for this stage only.
    for path in DIRECTORY.glob("*.md"):
        text = path.read_text(encoding="utf-8")
        check("\ufffd" not in text, "UTF-8: " + path.name)
        check(len(re.findall(r"^```", text, re.M)) % 2 == 0, "fences: " + path.name)
        for link in re.findall(r"\]\(([^)]+)\)", text):
            if link.startswith(("https://", "http://", "#")):
                continue
            if link == "verification.json":
                # Generated atomically at the end of this invocation.
                continue
            check((path.parent / link.split("#")[0]).exists(), "link: " + path.name + ": " + link)

    report = {
        "contractVersion": spec["info"]["version"],
        "checkedAt": datetime.now(timezone.utc).isoformat(),
        "mode": "static-design-contract",
        "paths": len(spec["paths"]), "operations": operations,
        "schemas": len(schemas), "schemaCases": len(cases["schemaCases"]),
        "behaviorCases": len(cases["behaviorCases"]),
        "checks": checks, "passed": not failures, "failures": failures,
        "limits": ["OpenAPI structural and reference checks only; not a full OpenAPI meta-schema validator", "JSON Schema examples and design-state traces only", "No HTTP, database, Android build, NFC or mobile tests performed"],
    }
    (DIRECTORY / "verification.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
