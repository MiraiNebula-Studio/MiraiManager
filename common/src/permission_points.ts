// Permission point catalog for the MiraiManager panel.
//
// Authorization is point-based with a numeric compatibility bridge: routes
// declare required points, users store a granted set, and a request passes
// when the points cover the requirement OR the legacy numeric level check
// passes. SUPER ("*") grants everything and denotes the super administrator.
//
// Point codes are stable identifiers — never rename, only add.

/** All points, held only by the super administrator. */
export const PERMISSION_SUPER = "*";

/** Manage user accounts: create, edit, delete, assign. */
export const POINT_USER_MANAGE = "user:manage";

/** Create and delete instances. */
export const POINT_INSTANCE_CREATE = "instance:create";

/** Operate assigned instances (start/stop/terminal/files within rules). */
export const POINT_INSTANCE_OPERATE = "instance:operate";

/** View granted nodes and their status (list endpoints, filtered). */
export const POINT_NODE_VIEW = "node:view";

/** Manage node grants: assign nodes to users, node administration. */
export const POINT_NODE_MANAGE = "node:manage";

/** Change panel settings (SystemConfig mutations). */
export const POINT_SETTINGS_WRITE = "settings:write";

/** Manage the application market entries and quick-install presets. */
export const POINT_MARKET_MANAGE = "market:manage";

/** Manage telemetry/upgrade/reporting configuration. */
export const POINT_TELEMETRY_MANAGE = "telemetry:manage";

/**
 * The full catalog. `permissionPoints: [PERMISSION_SUPER]` short-circuits every
 * check; this array is used when a preset or UI needs to enumerate granular
 * points.
 */
export const ALL_PERMISSION_POINTS: string[] = [
  POINT_USER_MANAGE,
  POINT_INSTANCE_CREATE,
  POINT_INSTANCE_OPERATE,
  POINT_NODE_VIEW,
  POINT_NODE_MANAGE,
  POINT_SETTINGS_WRITE,
  POINT_MARKET_MANAGE,
  POINT_TELEMETRY_MANAGE
];

/**
 * True when the granted set covers every required point. SUPER covers all.
 * An undefined/empty set grants nothing.
 */
export function coversPoints(granted: string[] | undefined, required: string[]): boolean {
  if (!granted || granted.length === 0) return false;
  if (granted.includes(PERMISSION_SUPER)) return true;
  return required.every((r) => granted.includes(r));
}
