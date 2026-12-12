import path from "path";
import fs from "fs-extra";
import { StorageSubsystem } from "mcsmanager-common";
import daemonStorage from "../common/system_storage";
import logger from "./log";

/**
 * Upstream fix #2346 — external-edit guard for InstanceConfig flushes.
 *
 * Panel-driven edits and manual edits write `data/InstanceConfig/<uuid>.json`
 * directly. When the daemon later flushes its in-memory copy, the external
 * edit used to be silently overwritten. We snapshot mtime+size after every
 * daemon-owned write and before each guarded flush: matching baseline → the
 * file is still ours, proceed; mismatch → an external edit landed, skip the
 * flush and warn.
 */
export class InstanceConfigFlushGuard {
  private static baselines = new Map<string, { mtimeMs: number; size: number }>();

  static configPath(uuid: string) {
    return path.join(StorageSubsystem.DATA_PATH, "InstanceConfig", `${uuid}.json`);  }

  /** Read current file signature; null if file absent. */
  private static stat(uuid: string) {
    try {
      const st = fs.statSync(InstanceConfigFlushGuard.configPath(uuid));
      return { mtimeMs: st.mtimeMs, size: st.size };
    } catch {
      return null;
    }
  }

  /** Capture/refresh baseline after a daemon-owned write. */
  static refreshBaseline(uuid: string) {
    const sig = InstanceConfigFlushGuard.stat(uuid);
    if (sig) InstanceConfigFlushGuard.baselines.set(uuid, sig);
    else InstanceConfigFlushGuard.baselines.delete(uuid);
  }

  /**
   * Judge whether a flush is safe. Returns true when the on-disk file matches
   * the last daemon-owned write (or there is no baseline/no file yet).
   */
  static isFlushSafe(uuid: string): boolean {
    const baseline = InstanceConfigFlushGuard.baselines.get(uuid);
    if (!baseline) return true;
    const sig = InstanceConfigFlushGuard.stat(uuid);
    if (!sig) return true; // file vanished externally; let the flush recreate it
    return sig.mtimeMs === baseline.mtimeMs && sig.size === baseline.size;
  }

  /**
   * Guarded store for `InstanceConfig/<uuid>.json`. On baseline mismatch the
   * write is skipped and a WARN is logged; a successful write refreshes the
   * baseline (panel-driven edits go through here too).
   */
  static store(uuid: string, config: any): boolean {
    if (!InstanceConfigFlushGuard.isFlushSafe(uuid)) {
      logger.warn(
        `Instance config ${uuid} was modified outside the daemon; skipping flush to preserve external edits (${InstanceConfigFlushGuard.configPath(uuid)})`
      );
      return false;
    }
    daemonStorage.store("InstanceConfig", uuid, config);
    InstanceConfigFlushGuard.refreshBaseline(uuid);
    return true;
  }
}
