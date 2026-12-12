import { beforeEach, describe, expect, it, vi } from "vitest";

// Reserved accounts authenticate nothing via API key (task 2.2): the key
// lookup must return null for a reserved row even when the key matches.

vi.mock("../service/user_service", () => ({
  default: {
    objects: new Map<string, any>(),
    getQueryWrapper: vi.fn()
  }
}));
vi.mock("../service/log", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { getUuidByApiKey } from "../service/passport_service";
import userSystem from "../service/user_service";

function fakePage(data: any[], total: number) {
  return { selectPage: vi.fn(() => ({ data, total })) };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("passport_service — API key defense for reserved accounts", () => {
  it("returns null for a reserved account even when the key matches", () => {
    vi.mocked(userSystem.getQueryWrapper).mockReturnValue(fakePage(
      [{ uuid: "u1", userName: "alice", apiKey: "VALIDKEY1", reserved: true } as any],
      1
    ) as any);
    expect(getUuidByApiKey("VALIDKEY1")).toBeNull();
  });

  it("returns the account for an unreserved matching key", () => {
    const row = { uuid: "u2", userName: "bob", apiKey: "VALIDKEY2", reserved: false };
    vi.mocked(userSystem.getQueryWrapper).mockReturnValue(fakePage([row as any], 1) as any);
    expect(getUuidByApiKey("VALIDKEY2")).toBe(row);
  });

  it("returns null when no account matches", () => {
    vi.mocked(userSystem.getQueryWrapper).mockReturnValue(fakePage([], 0) as any);
    expect(getUuidByApiKey("VALIDKEY3")).toBeNull();
  });
});
