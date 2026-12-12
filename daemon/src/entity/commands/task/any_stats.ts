import { globalConfiguration } from "../../config";
import disk_limit_service from "../../../service/disk_limit_service";
import Instance from "../../instance/instance";
import { ILifeCycleTask } from "../../instance/life_cycle";

// Periodic instance disk-usage (`du`) scan for quota enforcement.
// Tunable through the daemon config entity (config.json):
//   diskScanEnabled          — master switch, false disables the scan entirely
//   diskScanIntervalMinutes  — cadence in minutes, clamped to [1, 1440]
// The per-instance maxSpace > 0 guard stays: quota is opt-in, instances
// without a quota never trigger a scan regardless of the interval.
const DEFAULT_CHECK_INTERVAL_MS = 1000 * 60 * 15;

function resolveCheckIntervalMs(): number {
  const minutes = Number(globalConfiguration.config.diskScanIntervalMinutes);
  if (!Number.isFinite(minutes)) return DEFAULT_CHECK_INTERVAL_MS;
  // Clamp to at least 1 minute and at most one day.
  const clamped = Math.min(Math.max(Math.floor(minutes), 1), 1440);
  return clamped * 60 * 1000;
}

export default class InstanceDiskCheckTask implements ILifeCycleTask {
  public status: number = 0;
  public name: string = "AnyInstanceStats";

  private task: any = null;

  async start(instance: Instance) {
    this.task = setInterval(() => {
      // Master switch off => no `du` scan at all.
      if (globalConfiguration.config.diskScanEnabled === false) return;
      // maxSpace <= 0 means the quota feature is disabled (default/unset/negative).
      // Treat it as off and skip the `du` scan, avoiding useless disk I/O.
      const maxSpace = Number(instance.config.docker?.maxSpace);
      if (maxSpace > 0) {
        disk_limit_service.checkInstanceDiskSize(instance);
      }
    }, resolveCheckIntervalMs());
  }

  async stop(instance: Instance) {
    clearInterval(this.task);
    instance.info = {
      ...instance.info,
      storageUsage: 0,
      storageLimit: instance.config.docker?.maxSpace ?? 0
    };
  }
}
