import { t } from "@/lang/i18n";

export const ALL_DAEMON_MODE = "global";

export const GLOBAL_INSTANCE_NAME = "__MCSM_GLOBAL_INSTANCE__";

export const GLOBAL_INSTANCE_UUID = "global0001";

export const PERMISSION_MAP: Record<string, string> = {
  "1": t("TXT_CODE_eb880db2"),
  "10": t("TXT_CODE_cd978243"),
  "100": t("TXT_CODE_permission_super_admin"),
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
