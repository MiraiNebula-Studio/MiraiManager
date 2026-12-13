import { t } from "@/lang/i18n";

export const ALL_DAEMON_MODE = "global";

export const GLOBAL_INSTANCE_NAME = "__MCSM_GLOBAL_INSTANCE__";

export const GLOBAL_INSTANCE_UUID = "global0001";

// The super administrator option is intentionally absent from the level map:
// super admin is a unique identity created only by the MiraiAccount OOBE
// bootstrap; ordinary routes refuse to create or promote to it.
export const PERMISSION_MAP: Record<string, string> = {
  "1": t("TXT_CODE_eb880db2"),
  "10": t("TXT_CODE_cd978243"),
  "-1": t("TXT_CODE_7c76dbf")
};

// Permission point catalog mirrored from mcsmanager-common
// (common/src/permission_points.ts) for the user editor UI.
export const PERMISSION_POINTS_MAP: Record<string, string> = {
  "user:manage": t("TXT_CODE_point_user_manage"),
  "instance:create": t("TXT_CODE_point_instance_create"),
  "instance:operate": t("TXT_CODE_point_instance_operate"),
  "node:view": t("TXT_CODE_point_node_view"),
  "node:manage": t("TXT_CODE_point_node_manage"),
  "settings:write": t("TXT_CODE_point_settings_write"),
  "market:manage": t("TXT_CODE_point_market_manage"),
  "telemetry:manage": t("TXT_CODE_point_telemetry_manage")
};
