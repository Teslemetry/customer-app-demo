# Teslemetry customer app demo

A small demo of a business's customer app using Teslemetry customer access tokens.

A customer app is the app a business gives its own customers. With customer access, each customer signs in with their Tesla account and approves sharing their products with the business. The app then holds a customer access token (`cat.`) that acts for that one customer only. This demo is a browser app built with Vite and TypeScript on the [`@teslemetry/pro`](https://www.npmjs.com/package/@teslemetry/pro) SDK. There is no business backend.

## What it shows

- **Connect your Tesla:** signs the customer in with OAuth authorization code and PKCE, then redeems the code for a customer access token.
- **Shared products:** lists the vehicles and energy sites the customer shares with the business (`GET /api/business/me`).
- **Live data:** streams one vehicle's telemetry (`/sse/{vin}`). The stream keeps its cursor, so after a reload or a fresh sign-in it resumes where it left off, if the customer still shares that vehicle, instead of starting from a full snapshot.
- **Token renewal:** the SDK renews the token shortly before it expires. When it can no longer be renewed, the app signs the customer in again and resumes the stream.
- **Stop sharing:** ends the customer's sharing with the business (`DELETE /api/business/me`). Every consent is revoked and every token for the customer stops working.

The sign-in and token handling is in [`src/session.ts`](src/session.ts) and the page in [`src/main.ts`](src/main.ts).

## Register the business's app

A business registers one customer app on teslemetry.pro, with a business API key:

```sh
curl -X PUT https://api.teslemetry.pro/api/business/app \
  -H "Authorization: Bearer $BUSINESS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"redirect_uris": ["https://localhost:5173/"], "permissions": ["tesla:vehicle_device_data"]}'
```

- `redirect_uris` lists where sign-in may return to: `https` URLs, or private-use schemes such as `com.example.app:/oauth` for a native app. Each is matched exactly, so include the trailing slash if your app uses it.
- `permissions` lists the product-level permissions the app's customer access tokens carry (`tesla:` scopes and `pro:vehicle_cmds:` groups). Streaming needs `tesla:vehicle_device_data`.
- The response holds the app's `client_id`: `pro_` followed by the business id.

Run this from a trusted machine, never from the customer app. See the [API reference](https://api.teslemetry.pro/docs) for the details.

## Run locally

Needs Node.js 22 or later and pnpm.

```sh
pnpm install
cp .env.example .env.local   # then set the client id and redirect URI
pnpm dev                     # serves https://localhost:5173/
```

| Variable | Value |
| --- | --- |
| `VITE_TESLEMETRY_CLIENT_ID` | The app's client id, `pro_` and the business id. |
| `VITE_REDIRECT_URI` | One of the app's registered redirect URIs, exactly. For local use, `https://localhost:5173/`. |

The dev server uses a self-signed certificate, so the browser warns once before opening it.

`pnpm test` runs the unit tests and `pnpm build` builds the static site into `dist/`.

## Security

- **A customer access token is scoped to one customer.** It reaches only the products that customer shares with the business, with the permissions the business registered.
- **It expires.** The SDK renews it with a refresh token that rotates on every renewal. This demo keeps both in `sessionStorage`, so they last only as long as the browser tab.
- **Never put a business API key in a customer app.** A business API key reaches every customer's products. Anything shipped to a browser or a device can be read by its user, so a customer app only ever holds customer access tokens, and the only credential it sends to get one is its public client id.
