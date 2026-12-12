import { describe, expect, it, vi, beforeEach } from "vitest";

// The protocol middleware stamps every response with a branded
// X-Powered-By header (replacing the upstream default) plus an
// X-Version header. These tests pin the branded value so a
// regression back to the upstream string fails loudly.

describe("protocol middleware — X-Powered-By branding", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("sets X-Powered-By to MiraiManager-Panel on every response", async () => {
    vi.doMock("../app/version", () => ({
      getVersion: () => "test-version",
      initVersionManager: vi.fn(),
      checkBusinessMode: vi.fn()
    }));
    const { middleware } = await import("../app/middleware/protocol");

    const ctx: any = {
      url: "/",
      request: { method: "GET", url: "/", header: {} },
      response: {
        set: vi.fn(),
        status: 200,
        body: undefined as any
      },
      body: undefined as any,
      status: 0
    };
    let nextCalled = false;
    await middleware(ctx, async () => {
      nextCalled = true;
      ctx.body = { status: 200, data: "ok" };
    });
    expect(nextCalled).toBe(true);
    expect(ctx.response.set).toHaveBeenCalledWith("X-Powered-By", "MiraiManager-Panel");
    expect(ctx.response.set).toHaveBeenCalledWith("X-Version", "test-version");
  });

  it("never leaks the upstream default branding", async () => {
    vi.doMock("../app/version", () => ({
      getVersion: () => "test-version",
      initVersionManager: vi.fn(),
      checkBusinessMode: vi.fn()
    }));
    const { middleware } = await import("../app/middleware/protocol");

    const ctx: any = {
      url: "/",
      request: { method: "GET", url: "/", header: {} },
      response: {
        set: vi.fn(),
        status: 200,
        body: undefined as any
      },
      body: undefined as any,
      status: 0
    };
    await middleware(ctx, async () => {
      ctx.body = { status: 200, data: "ok" };
    });
    const calls = (ctx.response.set as ReturnType<typeof vi.fn>).mock.calls;
    const powered = calls.find((c: any[]) => c[0] === "X-Powered-By");
    expect(powered).toBeDefined();
    expect(String(powered![1])).not.toMatch(/MCSManager/i);
  });
});
