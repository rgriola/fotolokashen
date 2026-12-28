import type { NextConfig } from "next";

// Validate environment variables at build/startup time
import "./src/lib/env";

const nextConfig: NextConfig = {
  // Skip type-checking during builds — already runs in the IDE
  // This can save 15-30 seconds on each build
  typescript: {
    ignoreBuildErrors: false,
  },

  // Exclude problematic packages from server components bundle
  // exifr and its dependencies (jsdom, parse5) should only run on the client
  // isomorphic-dompurify uses jsdom which has ES Module issues in serverless
  serverExternalPackages: ["exifr", "jsdom", "parse5", "isomorphic-dompurify"],

  // Dev-only: allow the iOS Debug build (BACKEND_BASE_URL = http://<mac>.local:3000)
  // to reach Next.js dev resources such as /_next/hmr.
  allowedDevOrigins: ["rods-macbook-air.local", "*.local", "192.168.1.216"],

  // Turbopack is default in Next.js 16 - empty config silences webpack migration warning
  turbopack: {},

  webpack: (config, { isServer }) => {
    // Externalize these packages to prevent bundling on the server
    if (isServer) {
      config.externals = [
        ...(config.externals || []),
        "exifr",
        "jsdom",
        "parse5",
        "canvas",
        "bufferutil",
        "utf-8-validate",
        "isomorphic-dompurify",
      ];
    }
    return config;
  },

  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "ik.imagekit.io",
        pathname: "/rgriola/**",
      },
      {
        protocol: "https",
        hostname: "maps.googleapis.com",
      },
    ],
  },

  // Security Headers
  async headers() {
    const cspDirectives = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://maps.googleapis.com https://maps.gstatic.com https://cdn.jsdelivr.net https://va.vercel-scripts.com https://vercel.live https://tweakcn.com https://challenges.cloudflare.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net",
      "font-src 'self' https://fonts.gstatic.com https://vercel.live data:",
      "img-src 'self' data: blob: https://ik.imagekit.io https://maps.googleapis.com https://maps.gstatic.com https://*.tile.openstreetmap.org https://vercel.live https://vercel.com",
      "connect-src 'self' https://maps.googleapis.com https://www.gstatic.com/maps/ https://upload.imagekit.io https://ik.imagekit.io https://cdn.jsdelivr.net https://va.vercel-scripts.com https://vitals.vercel-insights.com https://vercel.live https://vercel.com https://tweakcn.com",
      "worker-src 'self' blob:",
      "frame-src 'self' https://vercel.live https://tweakcn.com https://challenges.cloudflare.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self' https://vercel.live https://tweakcn.com",
      ...(process.env.NODE_ENV === "production"
        ? ["upgrade-insecure-requests"]
        : []),
    ].join("; ");

    const headers = [
      {
        // Apply to all routes
        source: "/:path*",
        headers: [
          // Prevent clickjacking attacks
          // Allow framing from tweakcn.com
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN", // Changed from DENY to allow framing in some contexts, CSP will handle the rest
          },
          // Prevent MIME type sniffing
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          // Enable browser XSS protection
          {
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
          // Control referrer information
          {
            key: "Referrer-Policy",
            value: "origin-when-cross-origin",
          },
          // Permissions Policy (formerly Feature Policy)
          {
            key: "Permissions-Policy",
            value:
              "camera=(), microphone=(), geolocation=(self), interest-cohort=()",
          },
          // Content Security Policy (CSP)
          {
            key: "Content-Security-Policy",
            value: cspDirectives,
          },
        ],
      },
      {
        source: "/.well-known/apple-app-site-association",
        headers: [{ key: "Content-Type", value: "application/json" }],
      },
      {
        // Capability tokens in the path must not enter referrer headers or caches.
        source: "/s/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];

    // Add HSTS only in production
    if (process.env.NODE_ENV === "production") {
      headers.push({
        source: "/:path*",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains; preload",
          },
        ],
      });
    }

    return headers;
  },
};

export default nextConfig;
