import type { NextConfig } from 'next';

const apiInternalUrl = (process.env.API_INTERNAL_URL || 'http://127.0.0.1:5001').replace(/\/$/, '');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@aura/shared'],
  images: {
    unoptimized: true,
  },
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiInternalUrl}/api/v1/:path*`,
      },
      {
        source: '/healthz',
        destination: `${apiInternalUrl}/healthz`,
      },
      {
        source: '/readyz',
        destination: `${apiInternalUrl}/readyz`,
      },
    ];
  },
};

export default nextConfig;
