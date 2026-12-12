// Reset local development data: removes panel/ and daemon/ data directories
// (users, instances, configs, logs) so the next `npm run dev` boots a fresh
// panel. Never touches source code, node_modules or the frontend.
//
// Usage:
//   node scripts/reset-dev-data.mjs            # interactive-ish: asks unless --yes
//   node scripts/reset-dev-data.mjs --yes      # no prompt
//   node scripts/reset-dev-data.mjs --backup   # move data aside instead of deleting
//
// The panel/daemon must NOT be running while this executes (file locks on
// Windows); the script refuses to run when a lock is detected.

import { promises as fs } from "fs";
import path from "path";
import { createInterface } from "readline/promises";
import { stdin, stdout } from "process";

const repoRoot = path.join(import.meta.dirname, "..");

// Category dirs are the on-disk persistence layout (StorageSubsystem writes
// data/<Category>/<uuid>.json); anything else in data/ is logs/temp.
const PANEL_DATA_KEEP = ["current-version.txt"];
const TARGETS = [
  {
    label: "panel data (users, nodes, system config, logs)",
    dir: path.join(repoRoot, "panel", "data"),
    keep: PANEL_DATA_KEEP
  },
  {
    label: "daemon data (instances, containers config, task configs)",
    dir: path.join(repoRoot, "daemon", "data"),
    keep: []
  }
];

async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function resetDir(target, mode) {
  if (!(await pathExists(target.dir))) {
    console.log(`[skip] ${target.dir} does not exist`);
    return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = `${target.dir}-backup-${stamp}`;

  if (mode === "backup") {
    await fs.rename(target.dir, backupDir);
    console.log(`[backup] ${target.dir} -> ${backupDir}`);
  } else {
    const entries = await fs.readdir(target.dir);
    for (const entry of entries) {
      if (target.keep.includes(entry)) continue;
      await fs.rm(path.join(target.dir, entry), { recursive: true, force: true });
    }
    console.log(`[reset] ${target.dir} cleared (kept: ${target.keep.join(", ") || "nothing"})`);
  }

  // Recreate the empty dir so both apps start without warnings.
  await fs.mkdir(target.dir, { recursive: true });
}

async function isLocked() {
  // Probe by opening+renaming a temp file inside each data dir; on Windows a
  // running panel/daemon holds locks that make this fail.
  for (const target of TARGETS) {
    if (!(await pathExists(target.dir))) continue;
    const probe = path.join(target.dir, `.reset-probe-${Date.now()}`);
    try {
      await fs.writeFile(probe, "");
      await fs.rm(probe, { force: true });
    } catch (err) {
      return { locked: true, dir: target.dir, err };
    }
  }
  return { locked: false };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const doBackup = args.has("--backup");
  const assumeYes = args.has("--yes");

  if (!assumeYes) {
    console.log("This will wipe local development data:");
    for (const t of TARGETS) console.log(`  - ${t.label}`);
    const rl = createInterface({ input: stdin, output: stdout });
    const answer = (await rl.question("Continue? [y/N] ")).trim().toLowerCase();
    rl.close();
    if (answer !== "y" && answer !== "yes") {
      console.log("Aborted.");
      process.exitCode = 0;
      return;
    }
  }

  const { locked, dir, err } = await isLocked();
  if (locked) {
    console.error(`\n[refuse] ${dir} looks locked (panel/daemon running?).`);
    console.error(`         Stop the dev servers first, then retry.`);
    console.error(`         Detail: ${err?.message ?? err}`);
    process.exitCode = 1;
    return;
  }

  for (const target of TARGETS) {
    await resetDir(target, doBackup ? "backup" : "delete");
  }

  console.log(`
Done. Next \`npm run dev\` will start with a fresh install wizard
(first-run admin creation).`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
