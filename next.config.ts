import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '*.supabase.co', pathname: '/storage/v1/object/public/**' },
      { protocol: 'http', hostname: '127.0.0.1', port: '54321', pathname: '/storage/v1/object/public/**' },
    ],
    // The 127.0.0.1 pattern above only ever matches the local Supabase
    // instance used in dev and e2e tests; production always serves images
    // from *.supabase.co over https. Next's image optimizer otherwise
    // refuses to fetch any upstream that resolves to a private IP as an
    // SSRF guard, which would also block the local pattern we deliberately
    // allow above.
    dangerouslyAllowLocalIP: true,
  },
};

export default nextConfig;
