import { IUser } from "./entity_interface";

export enum UserPassWordType {
  md5 = 0,
  bcrypt = 1
}

export interface IUserApp {
  instanceUuid: string;
  daemonId: string;
  instanceInfo?: any;
}

export class User implements IUser {
  uuid: string = "";
  userName: string = "";
  passWord: string = "";
  passWordType: number = UserPassWordType.bcrypt;
  salt: string = "";
  permission: number = 0;
  // Permission points granted to this user (catalog in mcsmanager-common).
  // Absent/empty = legacy numeric-only behavior. ["*"] = super administrator.
  permissionPoints?: string[];
  // Whole nodes (daemonIds) granted to this user; every instance on a granted
  // node passes the ownership check. Absent/empty = per-instance only.
  allowedNodes?: string[];
  registerTime: string = "";
  loginTime: string = "";
  instances: Array<IUserApp> = [];
  apiKey: string = "";
  isInit: boolean = false;
  secret = "";
  open2FA = false;
  ssoSub = "";
  ssoBound = false;
}

export enum ROLE {
  SUPER_ADMIN = 100,
  ADMIN = 10,
  USER = 1,
  GUEST = 0,
  BAN = -1
}
