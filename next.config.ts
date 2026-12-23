import type { NextConfig } from "next";
const pdfkitStandardFonts = ["./node_modules/pdfkit/js/standard-fonts/**/*"];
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
    // PDFKit resolves standard font files dynamically at runtime. Explicitly trace
    // them into standalone serverless bundles for every commercial/receipt PDF route.
    "/api/documents/*/*/pdf": pdfkitStandardFonts,
    "/api/payments/*/receipt/pdf": pdfkitStandardFonts,
  },
};
export default config;
