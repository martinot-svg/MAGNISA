import type { NextConfig } from "next";
const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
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