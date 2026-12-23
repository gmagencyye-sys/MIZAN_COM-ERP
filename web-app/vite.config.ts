import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "apple-touch-icon.png"],
      devOptions: {
        enabled: true,
      },
      manifest: {
        id: "/",
        name: "MIZANCOM ERP360",
        short_name: "MIZANCOM ERP360",
        description:
          "MIZANCOM ERP360 — منصة موحّدة لإدارة الأعمال والموارد والعمليات وفق معمارية ADR-023.",
        theme_color: "#881C2D",
        background_color: "#F7F5F2",
        display: "standalone",
        orientation: "any",
        start_url: "/",
        scope: "/",
        dir: "rtl",
        lang: "ar",
        icons: [
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // Strict Online-Only policy (ADR-023):
        // Cache ONLY static UI shell assets. NEVER cache /api/* financial responses.
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/api/"),
            handler: "NetworkOnly",
          },
        ],
      },
    }),
  ],
  server: {
    port: 3000,
    host: "0.0.0.0",
    allowedHosts: [".run.app", "localhost", "127.0.0.1"],
  },
  preview: {
    port: 3000,
    host: "0.0.0.0",
    allowedHosts: [".run.app", "localhost", "127.0.0.1"],
  },
});
