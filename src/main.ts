import { Teslemetry, customerTokenProvider, type CustomerTokens } from "@teslemetry/pro";
import {
  clearSession,
  clearStreamPosition,
  finishSignIn,
  loadStreamPosition,
  loadTokens,
  saveStreamPosition,
  saveTokens,
  startSignIn,
  type AppConfig,
} from "./session";

const $ = (id: string) => document.getElementById(id)!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string) =>
  Object.assign(document.createElement(tag), { textContent: text });

const config: AppConfig = {
  clientId: import.meta.env.VITE_TESLEMETRY_CLIENT_ID ?? "",
  redirectUri: import.meta.env.VITE_REDIRECT_URI ?? "",
};

/** Resolves the customer access token for every request; set once signed in. */
let auth: () => Promise<string>;
/** The client for the API, and for the stream of the vehicle being watched. */
let customer: Teslemetry | undefined;
let signingIn = false;
let streamGeneration = 0;

function show(view: "signed-out" | "signed-in") {
  $("signed-out").hidden = view !== "signed-out";
  $("signed-in").hidden = view !== "signed-in";
}

function showError(error: unknown) {
  // The SDK throws an OAuth error response as its parsed JSON body.
  const oauth = error as { error?: unknown; error_description?: unknown } | null;
  const message =
    typeof oauth?.error === "string" ? String(oauth.error_description ?? oauth.error) : error ? String(error) : "";
  $("error").textContent = message;
  $("error").hidden = !message;
}

/** Sends the customer to approve sharing; they come back to this page with a code. */
async function signIn() {
  if (signingIn) return;
  signingIn = true;
  try {
    streamGeneration++;
    await customer?.sse.close();
    window.location.assign(await startSignIn(config));
  } catch (error) {
    signingIn = false;
    throw error;
  }
}

async function connect(tokens: CustomerTokens) {
  const provider = customerTokenProvider({
    clientId: config.clientId,
    tokens,
    onRefresh: saveTokens,
  });
  // The provider renews the token before it expires. When the server rejects
  // the refresh token (invalid_grant: it expired or sharing ended), only a
  // fresh sign-in helps; any other failure is retried by the caller.
  auth = async () => {
    try {
      return await provider();
    } catch (error) {
      if ((error as { error?: unknown } | null)?.error === "invalid_grant") void signIn().catch(showError);
      throw error;
    }
  };
  customer = new Teslemetry(auth);
  // The SDK throws an error response's JSON body, which carries no HTTP status;
  // add it so start() can tell a refused token (401) from a transient failure.
  customer.client.interceptors.error.use((error, response) =>
    error && typeof error === "object" && response ? Object.assign(error, { status: response.status }) : error,
  );
  customer.client.interceptors.error.use((error, response) =>
    response?.status === 401
      ? Object.assign(new Error("This sign-in is no longer valid. Connect again."), { status: 401 })
      : error,
  );
  show("signed-in");
  const allowed = await loadProducts();
  // Back from a fresh sign-in or a reload: resume the stream where it got to,
  // if that vehicle is still shared.
  const position = loadStreamPosition();
  if (position && allowed.includes(position.vin)) await streamVehicle(position.vin, position.cursor);
  else clearStreamPosition();
}

/** Lists the customer's products and returns the VINs this app may stream. */
async function loadProducts(): Promise<string[]> {
  const { response } = await customer!.api.me();
  $("customer").textContent = response.customer;
  const allowed: string[] = [];
  const items = response.products.map((product) => {
    const id = product.type === "vehicle" ? product.vin : product.energy_site_id;
    const item = el("li", `${product.name ?? product.type} (${product.type} ${id}): ${product.access}`);
    if (product.type === "vehicle" && product.vin && product.access === "allowed") {
      const vin = product.vin;
      allowed.push(vin);
      const button = el("button", "Live data");
      button.addEventListener("click", () => void streamVehicle(vin).catch(showError));
      item.append(" ", button);
    }
    return item;
  });
  $("products").replaceChildren(...(items.length ? items : [el("li", "No products shared yet.")]));
  return allowed;
}

/** Streams one vehicle's telemetry from `/sse/{vin}`, resuming from `cursor` when given. */
async function streamVehicle(vin: string, cursor?: number) {
  const generation = ++streamGeneration;
  await customer?.sse.close();
  if (generation !== streamGeneration) return;
  // The stream's vin is fixed when the client is made, so each vehicle gets its own client.
  customer = new Teslemetry(auth, { stream: { vin, cursor } });
  saveStreamPosition({ vin, cursor });
  const stream = customer.sse;
  const values = new Map<string, unknown>();
  $("stream-vin").textContent = vin;
  $("stream-status").textContent = "connecting";
  $("signals").replaceChildren();
  $("stream").hidden = false;

  stream.on("connect", () => ($("stream-status").textContent = "connected"));
  stream.on("disconnect", () => ($("stream-status").textContent = "reconnecting"));
  stream.on("all", () => saveStreamPosition({ vin, cursor: stream.cursor ?? cursor }));
  stream.on("data", ({ data }) => {
    for (const [field, value] of Object.entries(data)) values.set(field, value);
    const rows = [...values]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([field, value]) => {
        const row = document.createElement("tr");
        row.append(el("th", field), el("td", JSON.stringify(value)));
        return row;
      });
    $("signals").replaceChildren(...rows);
  });
  // The server rejected the stream twice in a row. A refused token (401) needs
  // a fresh sign-in, after which the stream resumes from the kept cursor; any
  // other refusal (403) would fail again, so stop and show it instead.
  stream.on("auth_failure", (error) => {
    if (generation !== streamGeneration) return;
    if (error.status === 401) return void signIn().catch(showError);
    clearStreamPosition();
    $("stream").hidden = true;
    showError(error);
  });
  await stream.connect();
}

async function stopSharing() {
  if (!confirm("Stop sharing your Tesla products with this business?")) return;
  streamGeneration++;
  await customer!.sse.close();
  await customer!.api.endSharing();
  customer = undefined;
  clearSession();
  $("stream").hidden = true;
  show("signed-out");
}

async function start() {
  $("connect").addEventListener("click", () => void signIn().catch(showError));
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) signingIn = false;
  });
  $("stop-sharing").addEventListener("click", () => void stopSharing().catch(showError));
  if (!config.clientId || !config.redirectUri) {
    showError("Set VITE_TESLEMETRY_CLIENT_ID and VITE_REDIRECT_URI in .env.local (see .env.example).");
    return;
  }
  const url = new URL(window.location.href);
  try {
    const tokens = (await finishSignIn(config, url)) ?? loadTokens();
    if (tokens) await connect(tokens);
    else show("signed-out");
  } catch (error) {
    if (!signingIn && (error as { status?: unknown } | null)?.status === 401) {
      streamGeneration++;
      void customer?.sse.close();
      customer = undefined;
      clearSession();
      $("stream").hidden = true;
      show("signed-out");
    } else if (!customer) show("signed-out");
    showError(error);
  } finally {
    // Never leave the code and state in the address bar.
    if (url.search) history.replaceState(null, "", url.pathname);
  }
}

void start();
