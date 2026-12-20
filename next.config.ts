import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "motion"],
  },
  async headers() {
    return [
      {
        // Google Pay / Apple Pay de Stripe corren en iframes de js.stripe.com:
        // algunos navegadores (Chrome en Android) piden permiso explícito.
        source: "/:path*",
        headers: [
          {
            key: "Permissions-Policy",
            value: 'payment=(self "https://js.stripe.com" "https://checkout.stripe.com"), geolocation=(self)',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
