import { describe, expect, it } from "vitest";
import { errorMessage, forbiddenMessage } from "../src/errors";

describe("errorMessage", () => {
  it("prefers an OAuth error_description", () => {
    expect(errorMessage({ error: "invalid_grant", error_description: "The refresh token expired." })).toBe(
      "The refresh token expired.",
    );
  });

  it("falls back to the error code, a message, or a nested error", () => {
    expect(errorMessage({ error: "insufficient_scope" })).toBe("insufficient_scope");
    expect(errorMessage({ message: "Not found" })).toBe("Not found");
    expect(errorMessage({ error: { message: "Vehicle offline" } })).toBe("Vehicle offline");
  });

  it("reads Errors and strings, and shows nothing for no error", () => {
    expect(errorMessage(new Error("boom"))).toBe("boom");
    expect(errorMessage("plain")).toBe("plain");
    expect(errorMessage(undefined)).toBe("");
  });

  it("never shows [object Object]", () => {
    expect(errorMessage({})).not.toContain("[object Object]");
    expect(errorMessage({ error: {} })).not.toContain("[object Object]");
  });
});

describe("forbiddenMessage", () => {
  it("says a permission is missing and keeps the server's reason", () => {
    expect(forbiddenMessage({ error: "insufficient_scope" })).toMatch(/permission.*insufficient_scope/);
  });
});

describe("forbiddenMessage without a server reason", () => {
  it("does not append the generic fallback", () => {
    for (const body of [{ detail: "nope" }, { status: 403 }, {}]) {
      expect(forbiddenMessage(body)).toBe(
        "This app is not allowed to do that. Ask the business to add the permission it needs.",
      );
    }
  });
});
