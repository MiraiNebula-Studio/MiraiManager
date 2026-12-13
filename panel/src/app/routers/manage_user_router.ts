import Router from "@koa/router";
import Koa from "koa";
import { PERMISSION_SUPER } from "mcsmanager-common";
import { ROLE } from "../entity/user";
import { $t } from "../i18n";
import permission from "../middleware/permission";
import validator from "../middleware/validator";
import { getOperationLoggerOperator, operationLogger } from "../service/operation_logger";
import { isSuperAdmin } from "../service/permission_service";
import { getUserFromCtx, register } from "../service/passport_service";
import RemoteServiceSubsystem from "../service/remote_service";
import userSystem from "../service/user_service";

const router = new Router({ prefix: "/auth" });

// ─── Super-administrator helpers ───

/** True when any target uuid is a super administrator ("*" or level >= 100). */
function targetsSuperAdmin(uuids: string[]): boolean {
  return uuids.some((uuid) => {
    const user = userSystem.getUserByUuid(uuid);
    return user && (isSuperAdmin(user) || Number(user.permission) >= 100);
  });
}

/** True when the caller may grant/change the given point set. */
function mayGrantPoints(caller: any, points: string[] | undefined): boolean {
  if (!points || points.length === 0) return true;
  const callerPoints = caller?.permissionPoints ?? [];
  return points.every((p) => callerPoints.includes(p) || callerPoints.includes(PERMISSION_SUPER));
}

// Add user
router.post(
  "/",
  permission({ level: ROLE.ADMIN }),
  validator({ body: { username: String, password: String, permission: Number, reserved: Boolean } }),
  async (ctx: Koa.ParameterizedContext) => {
    const userName = String(ctx.request.body.username);
    const passWord = String(ctx.request.body.password);
    const permission = Number(ctx.request.body.permission);
    const points: string[] | undefined = ctx.request.body.permissionPoints;
    const reserved = ctx.request.body.reserved === true;
    // Reserved placeholders are created passwordless: their MiraiAccount
    // owner sets credentials at first SSO login (activation), and the
    // credential-login policy refuses reserved accounts anyway. Only a
    // non-reserved account (potential rescue credential) must pass the
    // password policy.
    if (!reserved && !userSystem.validatePassword(passWord))
      throw new Error($t("TXT_CODE_router.user.invalidPassword"));
    if (userSystem.existUserName(userName))
      throw new Error($t("TXT_CODE_router.user.existsUserName"));
    // Administrators may not grant points they do not hold (super admin may).
    if (!mayGrantPoints(getUserFromCtx(ctx), points)) {
      throw new Error($t("TXT_CODE_point_grant_denied"));
    }
    // Super administrator uniqueness: ordinary routes NEVER create a super
    // administrator — the only legitimate source is the MiraiAccount
    // bootstrap flow (and its own uniqueness check). Refuse unconditionally.
    if (permission >= 100 || points?.includes(PERMISSION_SUPER)) {
      throw new Error($t("TXT_CODE_super_admin_unique"));
    }
    operationLogger.log("user_create", {
      ...getOperationLoggerOperator(ctx),
      target_user_name: userName
    });
    const created = await register(ctx, userName, passWord, permission);
    ctx.body = created;
    if (created && typeof created === "object" && "uuid" in created) {
      const newUuid = (created as { uuid: string }).uuid;
      // Reserved placeholder flag: passthrough on create (see the password
      // check above — reserved accounts are created passwordless).
      const reservedEdit = ctx.request.body.reserved;
      if (reservedEdit != null) {
        await userSystem.edit(newUuid, { reserved: Boolean(reservedEdit) });
      }
      if (points) {
        await userSystem.edit(newUuid, { permissionPoints: points });
      }
    }
  }
);

// Delete user
router.del("/", permission({ level: ROLE.ADMIN }), async (ctx: Koa.ParameterizedContext) => {
  const uuids: string[] = ctx.request.body;
  const caller = getUserFromCtx(ctx);
  try {
    // Super-administrator protection: a caller without "*" may not delete a
    // super administrator, and the last one can never be removed.
    if (targetsSuperAdmin(uuids) && !isSuperAdmin(caller)) {
      throw new Error($t("TXT_CODE_super_admin_protected"));
    }
    // A super administrator cannot be deleted at all — not even by another
    // super administrator (the binding chain must stay intact).
    if (targetsSuperAdmin(uuids)) {
      throw new Error($t("TXT_CODE_super_admin_protected"));
    }
    // Upstream fix #2380: an acting administrator must not be able to delete
    // their own account, and any deletion set that would zero out the panel's
    // last administrator must be rejected before touching user data.
    // "Administrator" counts permission >= 10 so super admins (100) are
    // included in both the inventory and the deletion impact.
    if (caller && uuids.includes(caller.uuid)) {
      throw new Error($t("TXT_CODE_user_delete_self_forbidden"));
    }
    const adminCount = [...userSystem.objects.values()].filter(
      (u) => Number(u.permission) >= ROLE.ADMIN
    ).length;
    const deletingAdmins = uuids.filter((uuid) => {
      const user = userSystem.getUserByUuid(uuid);
      return user && Number(user.permission) >= ROLE.ADMIN;
    }).length;
    if (adminCount > 0 && adminCount - deletingAdmins <= 0) {
      throw new Error($t("TXT_CODE_user_last_admin_forbidden"));
    }
    for (const iterator of uuids) {
      const user = userSystem.getUserByUuid(iterator);
      operationLogger.log(
        "user_delete",
        {
          ...getOperationLoggerOperator(ctx),
          target_user_name: user?.userName || "Unknown"
        },
        "warning"
      );
      await userSystem.deleteInstance(iterator);
    }
    ctx.body = true;
  } catch (error: any) {
    if (
      error?.message === $t("TXT_CODE_user_delete_self_forbidden") ||
      error?.message === $t("TXT_CODE_user_last_admin_forbidden") ||
      error?.message === $t("TXT_CODE_super_admin_protected") ||
      error?.message === $t("TXT_CODE_last_super_admin")
    ) {
      ctx.body = new Error(error.message);
      return;
    }
    ctx.throw(500, $t("TXT_CODE_router.user.deleteFailure") as string);
  }
});

// User search function
router.get(
  "/search",
  permission({ level: ROLE.ADMIN }),
  validator({ query: { page: Number, page_size: Number } }),
  async (ctx: Koa.ParameterizedContext) => {
    // Fix parameter parsing - check if parameters exist before converting
    const userName = ctx.query.userName ? String(ctx.query.userName) : "";
    const role = ctx.query.role ? String(ctx.query.role) : "";
    const page = Math.max(1, Number(ctx.query.page) || 1);
    const pageSize = Math.min(50, Math.max(1, Number(ctx.query.page_size) || 10));

    const condition: any = {};
    if (userName && userName !== "undefined") condition["userName"] = `%${userName}%`;
    if (role && role !== "undefined" && role !== "null") condition["permission"] = Number(role);
    let resultPage = userSystem.getQueryWrapper().selectPage(condition, page, pageSize);
    // make a copy, delete redundant
    resultPage = JSON.parse(JSON.stringify(resultPage));
    resultPage.data.forEach((v) => {
      v.passWord = "";
      v.salt = "";
      // TOTP seed & SSO subject are server-side secrets: never expose them to
      // the admin browser (the UserList edit form round-trips whole rows).
      // Set fields are MASKED (not cleared) so the round-trip can never write
      // an empty scrubbed value back over the real secret - edit() ignores the
      // mask literal.
      v.secret = v.secret ? "__MCSM_SECRET_DATA__" : "";
      v.ssoSub = v.ssoSub ? "__MCSM_SECRET_DATA__" : "";
      v.apiKey = v.apiKey ? "__MCSM_SECRET_DATA__" : "";
    });
    ctx.body = resultPage;
  }
);

// Assign whole nodes (daemonIds) to a user — atomic list replacement.
// Ordinary administrators may only grant nodes from their own allowedNodes
// (or any node if they are a super administrator).
router.put(
  "/nodes",
  permission({ level: ROLE.ADMIN }),
  validator({ body: { uuid: String, nodes: Array } }),
  async (ctx: Koa.ParameterizedContext) => {
    const uuid = String(ctx.request.body.uuid);
    const nodes = (ctx.request.body.nodes as unknown[]).map((v) => String(v));
    const caller = getUserFromCtx(ctx);
    const user = userSystem.getUserByUuid(uuid);
    if (!user) throw new Error($t("TXT_CODE_903b6c50"));

    // A super administrator cannot assign nodes to their own account: the
    // "*" holder already holds implicit access to every node, and editing
    // one's own assignment list weakens the audit chain.
    if (caller && caller.uuid === uuid && isSuperAdmin(caller)) {
      throw new Error($t("TXT_CODE_super_admin_self_resource"));
    }

    // A caller without node:manage grant (or "*") may only grant nodes they
    // themselves hold; legacy numeric admins without points keep the old
    // unrestricted behavior only for other legacy accounts.
    const callerPoints = caller?.permissionPoints ?? [];
    const isSuper = isSuperAdmin(caller);
    if (callerPoints.length > 0 && !isSuper) {
      if (!callerPoints.includes("node:manage")) {
        throw new Error($t("TXT_CODE_point_grant_denied"));
      }
      const own = caller?.allowedNodes ?? [];
      const outside = nodes.filter((n) => !own.includes(n));
      if (outside.length > 0) {
        throw new Error($t("TXT_CODE_node_grant_outside"));
      }
    }

    // Validate every daemonId against registered remote services.
    for (const daemonId of nodes) {
      if (!RemoteServiceSubsystem.getInstance(daemonId)) {
        throw new Error($t("TXT_CODE_node_grant_unknown"));
      }
    }

    operationLogger.log("user_assign_nodes", {
      ...getOperationLoggerOperator(ctx),
      target_user_name: user.userName,
      nodes: nodes.join(",")
    });
    await userSystem.edit(uuid, { allowedNodes: nodes });
    ctx.body = true;
  }
);

export default router;
