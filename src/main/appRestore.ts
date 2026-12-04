// The app folder put back from its backup when an update stopped half way
// (status #61, 2026-12-05). See `restoreAppFromBackup`.
import { existsSync, readdirSync, renameSync, statSync } from "node:fs";
import path from "node:path";

/** The newest core backup put back as the app folder, when the app folder is
 *  missing and a backup holds a whole VidLift (its tools/boot.py). */
export function restoreAppFromBackup(installDir: string, logLine: (text: string) => void = () => {}): boolean {
  const app = path.join(installDir, "app");
  if (existsSync(path.join(app, "tools", "boot.py"))) return false;
  const backups = path.join(installDir, "backups");
  let names: string[] = [];
  try {
    names = readdirSync(backups).filter((n) => n.startsWith("core-"));
  } catch {
    return false;
  }
  const whole = names
    .map((n) => path.join(backups, n))
    .filter((d) => existsSync(path.join(d, "tools", "boot.py")))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!whole.length) return false;
  try {
    // An empty or half-filled app folder steps aside first.
    if (existsSync(app)) renameSync(app, `${app}.broken-${Date.now()}`);
    renameSync(whole[0], app);
    // The update that stopped half way is not applied again on this start.
    const pending = path.join(installDir, "staging", "pending.json");
    if (existsSync(pending)) renameSync(pending, `${pending}.stopped-${Date.now()}`);
    logLine(`app folder was missing: put back ${path.basename(whole[0])}`);
    return true;
  } catch (e) {
    logLine(`app folder was missing and could not be put back: ${String(e)}`);
    return false;
  }
}
