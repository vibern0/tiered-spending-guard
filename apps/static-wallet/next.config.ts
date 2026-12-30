import type { NextConfig } from "next";

const testBuild = process.env.STATIC_WALLET_TEST_BUILD === "1";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  distDir: testBuild ? ".next-test" : ".next",
  async rewrites() {
    return {
      beforeFiles: testBuild ? [{ source: "/local.json", destination: "/local.json.e2e" }] : [],
    };
  },
};

export default nextConfig;
