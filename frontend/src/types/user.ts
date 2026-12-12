export interface UserInstance {
  instanceUuid: string;
  daemonId: string;
  hostIp: string;
  remarks?: string;
  status: number;
  nickname: string;
  ie?: string;
  oe?: string;
  endTime?: number;
  lastDatetime?: number;
  stopCommand?: string;
  processType?: string;
  docker?: Record<string, any>;
  info?: Record<string, any>;
}

export interface BaseUserInfo {
  uuid: string;
  userName: string;
  loginTime: string;
  registerTime: string;
  instances: UserInstance[];
  permission: number;
  // Permission points granted by the panel (["*"] = super administrator);
  // absent for legacy accounts (numeric permission only).
  permissionPoints?: string[];
  // Whole nodes granted to this user; every instance on a granted node is
  // accessible. Absent/empty = per-instance assignment only.
  allowedNodes?: string[];
  apiKey: string;
  isInit: boolean;
  secret: string;
  open2FA: boolean;
  ssoSub: string;
  ssoBound: boolean;
  // Placeholder account holding a username until the matching MiraiAccount
  // subject first logs in (then auto-activated). Absent/false = normal.
  reserved?: boolean;
}

export interface EditUserInfo extends BaseUserInfo {
  passWord?: string;
}

export interface LoginUserInfo extends BaseUserInfo {
  token: string;
}
