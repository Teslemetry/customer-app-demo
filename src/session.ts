// Sign-in and token handling for the customer app. Everything lives in
// sessionStorage: it is scoped to this browser tab and cleared when the tab
// closes, so the customer's token never outlives their visit.

import {
  createCustomerAuthorization,
  exchangeCustomerCode,
  type CustomerTokens,
} from "@teslemetry/pro";

export interface AppConfig {
  /** The registered app's client id: `pro_` and the business id. */
  clientId: string;
  /** One of the app's registered redirect URIs, exactly. */
  redirectUri: string;
}

const PENDING_KEY = "customer-app-demo:pending";
const TOKENS_KEY = "customer-app-demo:tokens";
const STREAM_KEY = "customer-app-demo:stream";

/** Starts a PKCE sign-in: keeps the verifier and state for the redirect and returns the URL to send the customer to. */
export async function startSignIn(config: AppConfig): Promise<string> {
  const { url, codeVerifier, state } = await createCustomerAuthorization(config);
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ codeVerifier, state }));
  return url;
}

/**
 * Reads the authorization redirect in `url`. Returns `null` when `url` is not
 * a redirect, the code and verifier when it is a valid one, and throws when
 * sign-in failed or the redirect does not match the sign-in this tab started.
 * The pending sign-in is consumed either way, so a redirect cannot be replayed.
 */
export function readRedirect(url: URL): { code: string; codeVerifier: string } | null {
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  if (!code && !error) return null;
  const pending = sessionStorage.getItem(PENDING_KEY);
  sessionStorage.removeItem(PENDING_KEY);
  if (!pending) throw new Error("This tab did not start a sign-in. Connect again.");
  const { codeVerifier, state } = JSON.parse(pending) as { codeVerifier: string; state: string };
  if (url.searchParams.get("state") !== state) {
    throw new Error("The sign-in response does not match this tab's sign-in. Connect again.");
  }
  if (error) {
    const description = url.searchParams.get("error_description");
    throw new Error(`Sign-in was not completed: ${description ?? error}`);
  }
  return { code: code!, codeVerifier };
}

/** Completes sign-in from the redirect in `url`, if there is one, and keeps the tokens. */
export async function finishSignIn(config: AppConfig, url: URL): Promise<CustomerTokens | null> {
  const redirect = readRedirect(url);
  if (!redirect) return null;
  const tokens = await exchangeCustomerCode({ ...config, ...redirect });
  saveTokens(tokens);
  return tokens;
}

export function saveTokens(tokens: CustomerTokens): void {
  sessionStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
}

/** The kept tokens, or `null` when there are none or they are unreadable. */
export function loadTokens(): CustomerTokens | null {
  try {
    const tokens = JSON.parse(sessionStorage.getItem(TOKENS_KEY) ?? "null");
    if (
      typeof tokens?.accessToken === "string" &&
      typeof tokens.refreshToken === "string" &&
      typeof tokens.expiresAt === "number"
    ) {
      return tokens as CustomerTokens;
    }
  } catch {
    // Unreadable: treat as signed out.
  }
  return null;
}

/** The vehicle being streamed and, once received, where its stream got to, so it resumes from there after a fresh sign-in or a reload. */
export interface StreamPosition {
  vin: string;
  cursor?: number;
}

export function saveStreamPosition(position: StreamPosition): void {
  sessionStorage.setItem(STREAM_KEY, JSON.stringify(position));
}

/** The kept stream position, or `null` when there is none or it is unreadable. */
export function loadStreamPosition(): StreamPosition | null {
  try {
    const position = JSON.parse(sessionStorage.getItem(STREAM_KEY) ?? "null");
    if (typeof position?.vin === "string") {
      return {
        vin: position.vin,
        cursor: typeof position.cursor === "number" ? position.cursor : undefined,
      };
    }
  } catch {
    // Unreadable: start without a stream.
  }
  return null;
}

export function clearStreamPosition(): void {
  sessionStorage.removeItem(STREAM_KEY);
}

/** Forgets the tokens and stream position, as when the customer stops sharing. */
export function clearSession(): void {
  sessionStorage.removeItem(PENDING_KEY);
  sessionStorage.removeItem(TOKENS_KEY);
  clearStreamPosition();
}
