import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { cloudflare } from "@cloudflare/vite-plugin";

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: "serve",
  },
  plugins: [react(), cloudflare()],
  server: {
    host: true, // listen on all interfaces, not just localhost
    allowedHosts: [".jazz.temptestingsite.us"], // accept requests for your domain
  },
});
