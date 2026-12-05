import { describe, expect, it } from "vitest";
import { constantTimeEqual, hasBearerToken } from "./security.js";

describe("Worker authentication helpers", () => {
  it("compares equal and unequal secrets", () => {
    expect(constantTimeEqual("secret-a", "secret-a")).toBe(true);
    expect(constantTimeEqual("secret-a", "secret-b")).toBe(false);
    expect(constantTimeEqual("short", "much-longer")).toBe(false);
  });

  it("accepts only a matching bearer token", () => {
    expect(hasBearerToken(new Request("https://example.test", {
      headers: { Authorization: "Bearer test-token" }
    }), "test-token")).toBe(true);
    expect(hasBearerToken(new Request("https://example.test"), "test-token")).toBe(false);
    expect(hasBearerToken(new Request("https://example.test", {
      headers: { Authorization: "Bearer wrong-token" }
    }), "test-token")).toBe(false);
  });
});
