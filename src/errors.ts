// Turns whatever the SDK throws into text a customer can read. The API and the
// OAuth endpoints throw their parsed JSON body, not an Error, so String() on
// it would show "[object Object]".

/** The server's own reason in `error`, or "" when it carries none. */
function reason(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (typeof error === "object") {
    const body = error as { error?: unknown; error_description?: unknown; message?: unknown };
    if (typeof body.error_description === "string" && body.error_description) return body.error_description;
    if (typeof body.message === "string" && body.message) return body.message;
    if (typeof body.error === "string" && body.error) return body.error;
    return reason(body.error);
  }
  return "";
}

/** A readable message for `error`, or "" when there is nothing to show. */
export function errorMessage(error: unknown): string {
  if (!error) return "";
  return reason(error) || "Something went wrong. Try again.";
}

/** The message to show when the server refuses a request with 403: the app lacks a permission. */
export function forbiddenMessage(error: unknown): string {
  const detail = reason(error);
  const missing = "This app is not allowed to do that. Ask the business to add the permission it needs";
  return detail ? `${missing} (${detail}).` : `${missing}.`;
}
