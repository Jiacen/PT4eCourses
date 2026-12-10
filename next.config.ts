import type { NextConfig } from "next";

const privateData = [
  "./private_uploads/**/*", "./data/**/*", "./.env*", "./.codex-temp/**/*",
  "./.gitdir/**/*", "./.git-unusable-initial/**/*", "./.npm-cache/**/*", "./outputs/**/*"
];

const nextConfig: NextConfig = {
  // Keep ExcelJS optional storage adapters lazy-loaded by Node.js.
  serverExternalPackages: ["exceljs"],
  outputFileTracingExcludes: { "/*": privateData, "next-server": privateData },
  experimental: {
    serverActions: { bodySizeLimit: "80mb" }
  }
};

export default nextConfig;
