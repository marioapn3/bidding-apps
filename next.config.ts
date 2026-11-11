import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["better-sqlite3"],
  async rewrites() {
    // Keep the upstream slash; browser clients omit it to avoid redirecting the WebSocket handshake.
    return [{ source: "/socket.io", destination: `${process.env.REALTIME_URL || "http://127.0.0.1:3002"}/socket.io/` }];
  },
};

export default nextConfig;
