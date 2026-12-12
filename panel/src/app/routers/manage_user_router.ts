import Router from "@koa/router";
import Koa from "koa";
import { ROLE } from "../entity/user";
import { $t } from "../i18n";
import permission from "../middleware/permission";
import validator from "../middleware/validator";
import { getOperationLoggerOperator, operationLogger } from "../service/operation_logger";
import { getUserFromCtx, register } from "../service/passport_service";
import userSystem from "../service/user_service";

const router = new Router({ prefix: "/auth" });

// Add user
router.post(
  "/",
  permission({ level: ROLE.ADMIN }),
  validator({ body: { username: String, password: String, permission: Number } }),
  async (ctx: Koa.ParameterizedContext) => {
    const userName = String(ctx.request.body.username);
    const passWord = String(ctx.request.body.password);
    const permission = Number(ctx.request.body.permission);
    if (!userSystem.validatePassword(passWord))
      throw new Error($t("TXT_CODE_router.user.invalidPassword"));
    if (userSystem.existUserName(userName))
      throw new Error($t("TXT_CODE_router.user.existsUserName"));
    operationLogger.log("user_create", {
      ...getOperationLoggerOperator(ctx),
      target_user_name: userName
    });
    ctx.body = await register(ctx, userName, passWord, permission);
  }
);

// Delete user
router.del("/", permission({ level: ROLE.ADMIN }), async (ctx: Koa.ParameterizedContext) => {
  const uuids: string[] = ctx.request.body;
  try {
    // Upstream fix #2380: an acting administrator must not be able to delete
    // their own account, and any deletion set that would zero out the panel's
    // last administrator must be rejected before touching user data.
    const operator = getUserFromCtx(ctx);
    if (operator && uuids.includes(operator.uuid)) {
      throw new Error($t("TXT_CODE_user_delete_self_forbidden"));
    }
    const adminCount = [...userSystem.objects.values()].filter(
      (u) => Number(u.permission) === ROLE.ADMIN
    ).length;
    const deletingAdmins = uuids.filter((uuid) => {
      const user = userSystem.getUserByUuid(uuid);
      return user && Number(user.permission) === ROLE.ADMIN;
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
      error?.message === $t("TXT_CODE_user_last_admin_forbidden")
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

export default router;
