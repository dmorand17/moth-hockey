import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "192.168.4.35"],
  images: {
    // Recap media in the Vercel Blob store.
    remotePatterns: [{ protocol: "https", hostname: "*.public.blob.vercel-storage.com" }],
  },
  async redirects() {
    // The Teams list duplicated Standings; old links land there (query string,
    // e.g. ?season=, is passed through). Team pages stay at /teams/[slug].
    return [
      { source: "/teams", destination: "/standings", permanent: true },
      // Short link to the install guide, easy to text to the team.
      { source: "/install", destination: "/about/app", permanent: false },
    ];
  },
  async headers() {
    // The service worker must never be served stale, or a fix to it could
    // take days to reach installed phones.
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;
