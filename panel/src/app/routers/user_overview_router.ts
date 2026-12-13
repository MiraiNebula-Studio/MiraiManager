import Router from "@koa/router";
import Koa from "koa";
import { diffConfig } from "../common/config_diff";
import { ICompleteUser } from "../entity/entity_interface";
import { ROLE } from "../entity/user";
import { $t } from "../i18n";
import permission from "../middleware/permission";
import { isSuperAdmin } from "../service/permission_service";
import { getOperationLoggerOperator, operationLogger } from "../service/operation_logger";
import { getUserFromCtx } from "../service/passport_service";
import userSystem from "../service/user_service";

const router = new Router({ prefix: "/auth" });

function isSuperAdminUser(user: any): boolean {
  return !!user && (isSuperAdmin(user) || Number(user.permission) >= 100);
}

function countSuperAdmins(): number {
  return [...userSystem.objects.values()].filter(isSuperAdminUser).length;
}

// [Top-level Permission]
router.put("/", permission({ level: ROLE.ADMIN }), async (ctx: Koa.ParameterizedContext) => {
  const { uuid, config } = ctx.request.body;
  const { passWord } = config;
  if (passWord && !userSystem.validatePassword(passWord))
    throw new Error($t("TXT_CODE_router.user.passwordCheck"));
  // Password management belongs to the super administrator alone: an
  // administrator editing another account's password (or setting one on an
  // SSO-bound account) undermines the SSO-only identity model.
  if (passWord) {
    const target = userSystem.getInstance(String(uuid));
    const caller = getUserFromCtx(ctx);
    if (!isSuperAdmin(caller)) throw new Error($t("TXT_CODE_point_grant_denied"));
    if (target && !isSuperAdmin(target) && target.ssoBound) {
      throw new Error($t("TXT_CODE_super_admin_protected"));
    }
  }
  // Point-grant guard: an administrator may not add permission points they do
  // not hold themselves (super admins bypass). Removing points is allowed.
  const caller = getUserFromCtx(ctx);
  const callerPoints: string[] = caller?.permissionPoints ?? [];
  const newPoints: string[] | undefined = config?.permissionPoints;
  const target = userSystem.getInstance(uuid);
  const oldPoints: string[] = target?.permissionPoints ?? [];
  // Reserved flag transition rules: setting the flag is always allowed;
  // clearing it requires the account to hold usable stored credentials —
  // otherwise un-reserving would turn a credential-less placeholder into a
  // password-login-capable hollow account. Reserved accounts are created with
  // a policy-passing password by the editor, so the practical hazard is an
  // operator clearing the flag on an SSO-activated-but-never-credentialled
  // row; any stored hash passes here, empty does not.
  if (config?.reserved === false && target?.reserved === true) {
    if (!target.passWord) {
      throw new Error($t("TXT_CODE_reserved_unreserve_refused"));
    }
  }
  // A super administrator cannot assign instances to their own account: the
  // "*" holder already holds implicit access to every instance, and editing
  // one's own assignment list weakens the audit chain.
  if (caller && caller.uuid === uuid && isSuperAdmin(caller) && config?.instances !== undefined) {
    throw new Error($t("TXT_CODE_super_admin_self_resource"));
  }
  if (newPoints && !isSuperAdmin(caller)) {
    const added = newPoints.filter((p) => !oldPoints.includes(p));
    const denied = added.filter((p) => !callerPoints.includes(p) && !callerPoints.includes("*"));
    if (denied.length > 0) {
      throw new Error($t("TXT_CODE_point_grant_denied"));
    }
  }
  // Super-admin protection: administrators may not promote an account to
  // super administrator, nor demote/delete the last super administrator's
  // points or level. Uniqueness: only one "*" holder may exist — a promotion
  // is refused once any super administrator already exists, even for a
  // super-administrator caller.
  const promotingSuper =
    (Number(config?.permission) >= 100 || config?.permissionPoints?.includes("*") === true) &&
    !isSuperAdminUser(target);
  if (promotingSuper && countSuperAdmins() > 0) {
    throw new Error($t("TXT_CODE_super_admin_unique"));
  }
  if (isSuperAdminUser(target)) {
    if (!isSuperAdmin(caller)) {
      throw new Error($t("TXT_CODE_super_admin_protected"));
    }
    // A super administrator cannot modify their own permission/points —
    // self-demotion would silently break the panel's authority chain.
    if (caller && caller.uuid === uuid) {
      const touchesPrivilege =
        (config?.permission !== undefined && Number(config.permission) !== Number(target?.permission)) ||
        config?.permissionPoints !== undefined;
      if (touchesPrivilege) {
        throw new Error($t("TXT_CODE_super_admin_self_edit"));
      }
    }
    const stillSuper =
      (config?.permissionPoints?.includes("*") === true ||
        (config?.permissionPoints === undefined && target?.permissionPoints?.includes("*"))) &&
      Number(config?.permission ?? target?.permission) >= 100;
    if (!stillSuper && countSuperAdmins() <= 1) {
      throw new Error($t("TXT_CODE_last_super_admin"));
    }
  }
  try {
    // If the administrator resets the user's password, 2FA is automatically turned off.
    if (passWord) {
      config.secret = "";
      config.open2FA = false;
    }

    const snapshotUserConfig = (userUuid: string) => {
      const user = userSystem.getInstance(userUuid);
      if (!user) return null;
      const copy = JSON.parse(JSON.stringify(user));
      delete copy.passWord;
      delete copy.passWordType;
      delete copy.salt;
      delete copy.secret;
      delete copy.apiKey;
      return copy;
    };

    const userBefore = snapshotUserConfig(uuid);
    await userSystem.edit(uuid, config);
    const userAfter = snapshotUserConfig(uuid);

    const diff = diffConfig(userBefore, userAfter);
    if (diff || passWord) {
      operationLogger.log(
        "user_config_change",
        {
          ...getOperationLoggerOperator(ctx),
          target_user_name: userBefore?.userName,
          password_reset: passWord ? true : undefined,
          config_before: diff?.before,
          config_after: diff?.after
        },
        "warning"
      );
    }
    ctx.body = true;
  } catch (error: any) {
    ctx.throw(500, error.message);
  }
});

// [Top-level Permission]
router.get(
  "/overview",
  permission({ level: ROLE.ADMIN }),
  async (ctx: Koa.ParameterizedContext) => {
    const users: Array<ICompleteUser> = [];
    userSystem.objects.forEach((user) => {
      users.push({
        uuid: user.uuid,
        userName: user.userName,
        permission: user.permission,
        instances: user.instances,
        loginTime: user.loginTime,
        registerTime: user.registerTime
      });
    });
    ctx.body = users;
  }
);

export default router;
