import { PERMISSION_SUPER, coversPoints } from "mcsmanager-common";
import userSystem from "./user_service";
import { User } from "../entity/user";

export function isHaveInstance(user: User, daemonId: string, instanceUuid: string) {
  if (isTopPermission(user)) return true;
  // Whole-node grant: every instance on a granted node is owned.
  if (user?.allowedNodes?.includes(daemonId)) return true;
  if (user && user.instances) {
    for (const v of user.instances) {
      if (daemonId === v.daemonId && instanceUuid === v.instanceUuid) return true;
    }
  }
  return false;
}

export function isSuperAdmin(user: User | null | undefined): boolean {
  if (!user) return false;
  return user.permissionPoints?.includes(PERMISSION_SUPER) === true;
}

/**
 * Top-level permission: super administrator (points) or legacy numeric
 * administrator (>= 10). Both are treated as owners of all instances.
 */
export function isTopPermission(user: User | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  return user.permission >= 10;
}

export function isTopPermissionByUuid(uuid: string) {
  const user = userSystem.getInstance(uuid);
  if (!user) return false;
  return isTopPermission(user);
}

/**
 * Point check with the numeric compatibility bridge: passes when the user's
 * granted points cover every required point, OR the legacy numeric level
 * satisfies `minLevel` (routes without points use minLevel only).
 */
export function hasAccess(
  user: User | null | undefined,
  requiredPoints: string[],
  minLevel: number
): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  if (requiredPoints.length > 0 && coversPoints(user.permissionPoints, requiredPoints)) {
    return true;
  }
  return user.permission >= minLevel;
}

export function isHaveInstanceByUuid(uuid: string, daemonId: string, instanceUuid: string) {
  const user = userSystem.getInstance(uuid);
  if (!user) return false;
  return isHaveInstance(user, daemonId, instanceUuid);
}

export function getUserByUserName(userName: string) {
  return userSystem.getUserByUserName(userName);
}
