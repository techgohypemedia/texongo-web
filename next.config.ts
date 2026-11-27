import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    // /3d-studio has no index page; send it to the main studio experience.
    return [{ source: "/3d-studio", destination: "/3d-studio/digital-drape", permanent: false }];
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'texongo.com',
      },
      {
        protocol: 'https',
        hostname: 'cdn.shopify.com',
      }
    ],
  },
};

export default nextConfig;
