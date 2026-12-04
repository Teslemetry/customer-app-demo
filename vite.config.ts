import basicSsl from "@vitejs/plugin-basic-ssl";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Registered redirect URIs must be https, so the dev server is too.
  plugins: [basicSsl()],
  test: { environment: "happy-dom" },
});
