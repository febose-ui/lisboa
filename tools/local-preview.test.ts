import { describe, expect, it } from "vitest";
import {
  hostForUrl,
  parsePort,
  previewOrigin,
  previewPort,
  previewServerOptions,
  websocketPattern,
} from "./local-preview.mjs";

describe("local preview port configuration", () => {
  it("keeps the owner default when no environment override exists", () => {
    expect(previewPort({})).toBe(5173);
    expect(previewOrigin({})).toBe("http://127.0.0.1:5173");
  });

  it("follows LISBOA_PORT and LISBOA_HOST", () => {
    const env = { LISBOA_PORT: "5291", LISBOA_HOST: "127.0.0.1" };
    expect(previewPort(env)).toBe(5291);
    expect(previewOrigin(env)).toBe("http://127.0.0.1:5291");
    expect(previewServerOptions(env)).toMatchObject({ port: 5291, host: "127.0.0.1" });
  });

  it("rejects invalid ports instead of silently testing another checkout", () => {
    expect(() => parsePort("0")).toThrow(/LISBOA_PORT/);
    expect(() => parsePort("not-a-port")).toThrow(/LISBOA_PORT/);
    expect(() => parsePort("65536")).toThrow(/LISBOA_PORT/);
  });

  it("formats websocket patterns and IPv6 hosts", () => {
    expect(websocketPattern("http://127.0.0.1:5291")).toBe("ws://127.0.0.1:5291/**");
    expect(hostForUrl("::1")).toBe("[::1]");
  });
});
