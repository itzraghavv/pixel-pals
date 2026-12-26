import path from "node:path";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

/** @param {string} phase
 * @returns {import('next').NextConfig} */
const nextConfig = (phase) => ({
  output: "standalone",
  // Trace workspace packages from the monorepo root into the standalone build.
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  poweredByHeader: false,
  // In production Caddy routes /api. WebSockets connect to the service directly in development.
  rewrites: async () =>
    phase === PHASE_DEVELOPMENT_SERVER
      ? [{ source: "/api/:path*", destination: "http://localhost:8080/api/:path*" }]
      : [],
});

export default nextConfig;
