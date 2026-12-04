import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSession,
  finishSignIn,
  loadStreamPosition,
  loadTokens,
  readRedirect,
  saveStreamPosition,
  saveTokens,
  startSignIn,
} from "../src/session";

const config = { clientId: "pro_example", redirectUri: "https://app.example.com/" };

const redirect = (params: Record<string, string>) =>
  new URL(`https://app.example.com/?${new URLSearchParams(params)}`);

const base64url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** Starts a sign-in and returns the state and verifier it sent and kept. */
async function signInStarted() {
  const url = new URL(await startSignIn(config));
  const { codeVerifier } = JSON.parse(sessionStorage.getItem("customer-app-demo:pending")!);
  return { url, state: url.searchParams.get("state")!, codeVerifier: codeVerifier as string };
}

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("startSignIn", () => {
  it("sends an S256 challenge of the verifier it keeps", async () => {
    const { url, codeVerifier } = await signInStarted();
    expect(url.searchParams.get("client_id")).toBe(config.clientId);
    expect(url.searchParams.get("redirect_uri")).toBe(config.redirectUri);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
    expect(url.searchParams.get("code_challenge")).toBe(base64url(digest));
  });

  it("uses a fresh verifier and state each time", async () => {
    const first = await signInStarted();
    const second = await signInStarted();
    expect(second.codeVerifier).not.toBe(first.codeVerifier);
    expect(second.state).not.toBe(first.state);
  });
});

describe("readRedirect", () => {
  it("ignores a page load that is not a redirect", () => {
    expect(readRedirect(new URL("https://app.example.com/"))).toBeNull();
  });

  it("returns the code and kept verifier when the state matches", async () => {
    const { state, codeVerifier } = await signInStarted();
    expect(readRedirect(redirect({ code: "NAcode", state }))).toEqual({ code: "NAcode", codeVerifier });
  });

  it("rejects a redirect whose state does not match", async () => {
    await signInStarted();
    expect(() => readRedirect(redirect({ code: "NAcode", state: "other" }))).toThrow(/does not match/);
  });

  it("rejects a redirect this tab did not start", () => {
    expect(() => readRedirect(redirect({ code: "NAcode", state: "any" }))).toThrow(/did not start/);
  });

  it("cannot be replayed", async () => {
    const { state } = await signInStarted();
    readRedirect(redirect({ code: "NAcode", state }));
    expect(() => readRedirect(redirect({ code: "NAcode", state }))).toThrow(/did not start/);
  });

  it("reports a declined sign-in", async () => {
    const { state } = await signInStarted();
    expect(() => readRedirect(redirect({ error: "access_denied", state }))).toThrow(/access_denied/);
    expect(sessionStorage.getItem("customer-app-demo:pending")).toBeNull();
  });

  it("does not show the error text of a redirect this tab's sign-in did not produce", async () => {
    const forged = { error: "access_denied", error_description: "Call 555-0100 for support" };
    expect(() => readRedirect(redirect(forged))).toThrow(/did not start/);
    await signInStarted();
    expect(() => readRedirect(redirect({ ...forged, state: "other" }))).toThrow(/does not match/);
  });
});

describe("finishSignIn", () => {
  it("redeems the code with the verifier and keeps the tokens", async () => {
    const { state, codeVerifier } = await signInStarted();
    const fetch = vi.fn(async (_request: Request) =>
      Response.json({ access_token: "cat.access", refresh_token: "refresh", expires_in: 3600 }),
    );
    vi.stubGlobal("fetch", fetch);

    const before = Date.now();
    const tokens = await finishSignIn(config, redirect({ code: "NAcode", state }));

    const request = fetch.mock.calls[0][0];
    expect(new URL(request.url).pathname).toBe("/oauth/token");
    expect(await request.json()).toMatchObject({
      grant_type: "authorization_code",
      client_id: config.clientId,
      code: "NAcode",
      redirect_uri: config.redirectUri,
      code_verifier: codeVerifier,
    });
    expect(tokens).toMatchObject({ accessToken: "cat.access", refreshToken: "refresh" });
    expect(tokens!.expiresAt).toBeGreaterThanOrEqual(before + 3600_000);
    expect(loadTokens()).toEqual(tokens);
  });

  it("does nothing on a page load that is not a redirect", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await finishSignIn(config, new URL("https://app.example.com/"))).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("kept session", () => {
  it("round-trips the tokens", () => {
    const tokens = { accessToken: "cat.access", refreshToken: "refresh", expiresAt: 1 };
    saveTokens(tokens);
    expect(loadTokens()).toEqual(tokens);
  });

  it("treats missing or unreadable tokens as signed out", () => {
    expect(loadTokens()).toBeNull();
    sessionStorage.setItem("customer-app-demo:tokens", "{not json");
    expect(loadTokens()).toBeNull();
    sessionStorage.setItem("customer-app-demo:tokens", JSON.stringify({ accessToken: "cat.access" }));
    expect(loadTokens()).toBeNull();
  });

  it("keeps the stream position, with or without a cursor", () => {
    expect(loadStreamPosition()).toBeNull();
    saveStreamPosition({ vin: "VIN1" });
    expect(loadStreamPosition()).toEqual({ vin: "VIN1", cursor: undefined });
    saveStreamPosition({ vin: "VIN1", cursor: 42 });
    expect(loadStreamPosition()).toEqual({ vin: "VIN1", cursor: 42 });
  });

  it("forgets everything on clear", async () => {
    await startSignIn(config);
    saveTokens({ accessToken: "cat.access", refreshToken: "refresh", expiresAt: 1 });
    saveStreamPosition({ vin: "VIN1", cursor: 42 });
    clearSession();
    expect(sessionStorage.length).toBe(0);
  });
});
