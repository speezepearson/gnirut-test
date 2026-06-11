import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    allowedHosts: true,
    // Lets a remote browser reach the local Convex backend through the same
    // origin as the app (the Convex client only uses /api/* paths).
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3210",
        ws: true,
      },
    },
  },
});
