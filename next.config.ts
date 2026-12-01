import type { NextConfig } from "next";
const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/api/geography": ["./src/lib/geo/geonames/*.json.gz"],
    "/api/localities/suggest": ["./src/lib/geo/geonames/*.json.gz"],
  },
};
export default config;