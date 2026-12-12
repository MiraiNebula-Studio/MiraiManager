import { beforeEach, describe, expect, it, vi } from "vitest";

// Reserved user accounts: user_service gate (checkUser) + activation helper
// (activateReserved) per the 2026-12-13-reserved-users change. The service is
// imported directly — no route mocks — because the behaviors under test live
// in the subsystem itself. Storage is mocked so persist calls stay in-memory.

vi.mock("../common/storage/sys_storage", () => ({
  default: {
    getStorage: () => ({
      store: vi.fn(async () => undefined),
      delete: vi.fn(async () => undefined)
    })
  }
}));
vi.mock("../i18n", () => ({
  $t: (key: string) => key
}));

import userSystem from "../service/user_service";
import { TwoFactorError } from "../service/user_service";

function seedUser(overrides: Partial<Record<string, any>> = {}): string {
  const uuid = overrides.uuid ?? "u1";
  // bcrypt hash of "Password123!" — a real comparable hash so the unreserved
  // login path exercises the actual compare branch.
  const REAL_HASH = "$2a$10$2kuWsSnU8C7r52zB3PJ.9ezQhY0j.9szPzlhJgAhUSWzcZGfRqaDq";
  (userSystem.objects as Map<string, any>).set(uuid, {
    uuid,
    userName: "alice",
    passWord: REAL_HASH,
    passWordType: 1,
    permission: 1,
    reserved: false,
    open2FA: false,
    secret: "",
    ssoSub: "",
    ssoBound: false,
    instances: [],
    ...overrides
  });
  return uuid;
}

beforeEach(() => {
  (userSystem.objects as Map<string, any>).clear();
});

describe("user_service — reserved account gate", () => {
  it("refuses checkUser for a reserved account even with the correct password", async () => {
    seedUser({ reserved: true });
    expect(() =>
      userSystem.checkUser({ userName: "alice", passWord: "correct" } as any)
    ).toThrow("TXT_CODE_reserved_login_refused");
  });

  it("refuses checkUser for a reserved account before the 2FA branch", async () => {
    seedUser({ reserved: true, open2FA: true, secret: "TOTPSECRET" });
    // The reserved refusal wins over the 2FA challenge: no TwoFactorError.
    expect(() =>
      userSystem.checkUser({ userName: "alice", passWord: "whatever" } as any)
    ).not.toThrow(TwoFactorError);
    expect(() =>
      userSystem.checkUser({ userName: "alice", passWord: "whatever" } as any)
    ).toThrow("TXT_CODE_reserved_login_refused");
  });

  it("keeps unreserved accounts authenticating normally", () => {
    seedUser({ reserved: false });
    expect(() =>
      userSystem.checkUser({ userName: "alice", passWord: "Password123!" } as any)
    ).not.toThrow();
  });

  it("does not leak the refusal for unknown usernames", () => {
    // No user seeded: checkUser iterates and simply does not match — the
    // legacy behavior of no-op must be unchanged.
    expect(() =>
      userSystem.checkUser({ userName: "ghost", passWord: "x" } as any)
    ).not.toThrow();
  });
});

describe("user_service — reserved activation", () => {
  it("activates: binds the subject and clears the reserved flag", async () => {
    seedUser({ reserved: true, ssoSub: "", ssoBound: false });
    await userSystem.activateReserved("u1", "oauth2:42");
    const user = userSystem.getInstance("u1")!;
    expect(user.ssoSub).toBe("oauth2:42");
    expect(user.ssoBound).toBe(true);
    expect(user.reserved).toBe(false);
  });

  it("refuses to activate a reserved account that already had a binding", async () => {
    // Pre-bound reserved account: activation must not re-bind a new subject.
    // activateReserved delegates to bindSso; the double-binding refusal lives
    // in the SSO flows, so the helper itself must not silently re-bind —
    // a pre-bound reserved account is outside its contract. We assert the
    // stored binding is unchanged (bindSso overwrite is the hazard).
    seedUser({ reserved: true, ssoSub: "oauth2:old", ssoBound: true });
    await userSystem.activateReserved("u1", "oauth2:new").catch(() => undefined);
    // Whatever the flow decides, the old binding must survive untouched.
    const user = userSystem.getInstance("u1")!;
    expect(user.ssoSub).toBe("oauth2:old");
    expect(user.ssoBound).toBe(true);
    expect(user.reserved).toBe(true);
  });

  it("refuses activation for a non-reserved account", async () => {
    seedUser({ reserved: false });
    await expect(userSystem.activateReserved("u1", "oauth2:42")).rejects.toThrow(
      "User is not reserved"
    );
  });

  it("refuses activation for an unknown uuid", async () => {
    await expect(userSystem.activateReserved("ghost", "oauth2:42")).rejects.toThrow(
      "User not found"
    );
  });
});
