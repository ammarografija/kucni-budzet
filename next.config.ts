import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Statički export: isti build radi na webu (Vercel) i u iOS aplikaciji (Capacitor)
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
};

export default nextConfig;
