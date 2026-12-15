import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  experimental: {agentUpgrade:false},
  logging: {incomingRequests:false},
  serverExternalPackages: ['@sparticuz/chromium', 'playwright-core', 'pg', 'sharp'],
  outputFileTracingIncludes: {
    '/api/**': ['./node_modules/playwright-core/**/*', './node_modules/@sparticuz/chromium/bin/**/*', './assets/fonts/*'],
  },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
    ] }];
  },
};

export default config;
