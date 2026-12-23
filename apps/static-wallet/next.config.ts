import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  distDir: process.env.STATIC_WALLET_TEST_BUILD === "1" ? ".next-test" : ".next",
};

export default nextConfig;
