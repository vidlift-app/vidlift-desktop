import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { restoreAppFromBackup } from "./appRestore";

function install(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "vl-restore-"));
  mkdirSync(path.join(dir, "backups", "core-2026.11.26", "tools"), { recursive: true });
  writeFileSync(path.join(dir, "backups", "core-2026.11.26", "tools", "boot.py"), "# boot");
  mkdirSync(path.join(dir, "staging"), { recursive: true });
  writeFileSync(path.join(dir, "staging", "pending.json"), "[]");
  return dir;
}

test("a missing app folder is put back from the newest whole backup", () => {
  const dir = install();
  assert.equal(restoreAppFromBackup(dir), true);
  assert.ok(existsSync(path.join(dir, "app", "tools", "boot.py")));
  assert.ok(!existsSync(path.join(dir, "staging", "pending.json")));
});

test("an app folder that is there is left alone", () => {
  const dir = install();
  mkdirSync(path.join(dir, "app", "tools"), { recursive: true });
  writeFileSync(path.join(dir, "app", "tools", "boot.py"), "# live");
  assert.equal(restoreAppFromBackup(dir), false);
  assert.ok(existsSync(path.join(dir, "backups", "core-2026.11.26")));
});

test("no backup: nothing to do", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "vl-restore-"));
  assert.equal(restoreAppFromBackup(dir), false);
});
