import type { NextConfig } from "next";
const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Keep the native Skia binding out of webpack; it must load in the Node.js runtime.
  serverExternalPackages: ["@napi-rs/canvas"],
  // Treasury statement uploads are capped at 10 MiB; leave room for multipart overhead.
  experimental: {
    serverActions: { bodySizeLimit: "12mb" },
  },
  outputFileTracingIncludes: {
    "/api/geography": ["./src/lib/geo/geonames/*.json.gz"],
    "/api/localities/suggest": ["./src/lib/geo/geonames/*.json.gz"],
  },
};
export default config;