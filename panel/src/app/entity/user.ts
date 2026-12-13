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
  // Empty array = legacy numeric-only behavior. ["*"] = super administrator.
  // MUST default to []: StorageSubsystem.defineAttr only copies keys that
  // exist on the target instance, so an uninitialized optional field would
  // silently drop its stored value on every load (and on re-store, drop it
  // from disk too).
  permissionPoints: string[] = [];
  // Whole nodes (daemonIds) granted to this user; every instance on a granted
  // node passes the ownership check. Empty = per-instance only.
  allowedNodes: string[] = [];
  registerTime: string = "";
  loginTime: string = "";
  instances: Array<IUserApp> = [];
  apiKey: string = "";
  isInit: boolean = false;
  secret = "";
  open2FA = false;
  ssoSub = "";
  ssoBound = false;
  // Reserved placeholder accounts: an administrator pre-creates the account to
  // hold a username until the matching MiraiAccount subject first logs in.
  // While reserved, every credential-based login is refused (see checkUser)
  // and API keys authenticate nothing; SSO activation clears the flag.
  reserved = false;
}

export enum ROLE {
  SUPER_ADMIN = 100,
  ADMIN = 10,
  USER = 1,
  GUEST = 0,
  BAN = -1
}
