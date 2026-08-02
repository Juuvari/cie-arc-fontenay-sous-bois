import type { NextConfig } from "next";

// Opt-in only: playwright.config.ts sets this explicitly for the e2e run
// (which builds and starts the app exactly as production would). A plain
// production deploy never sets it, so the local-IP allowance below never
// ships. NODE_ENV can't be used for this gate — Playwright's webServer runs
// `next build && next start`, which is NODE_ENV=production too, so keying
// off NODE_ENV would either break the e2e run or leak the flag into prod.
const allowLocalImages = process.env.ALLOW_LOCAL_IMAGES === '1'

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '*.supabase.co', pathname: '/storage/v1/object/public/**' },
      // Local Supabase, dev/e2e only — never present in a production build.
      ...(allowLocalImages
        ? [
            {
              protocol: 'http' as const,
              hostname: '127.0.0.1',
              port: '54321',
              pathname: '/storage/v1/object/public/**',
            },
          ]
        : []),
    ],
    // Next's image optimizer refuses to fetch any upstream that resolves to
    // a private IP, as an SSRF guard — this stays off in production so the
    // guard keeps protecting the *.supabase.co pattern above (relevant to
    // DNS-rebinding-style attacks even though that hostname is never
    // literally local). It's enabled only for the dev/e2e local-Supabase
    // pattern above, under the same explicit opt-in.
    ...(allowLocalImages ? { dangerouslyAllowLocalIP: true } : {}),
  },

  // Permanent (308) redirects from the old Wix site's paths, so the old
  // domain's search ranking transfers when it is repointed here.
  async redirects() {
    return [
      { source: '/blog-1', destination: '/actualites', permanent: true },
      { source: '/galerie-photos', destination: '/galerie', permanent: true },
      // Old competition-calendar path, until the calendar sub-project ships.
      { source: '/tirs-traditionnels', destination: '/pratiquer', permanent: true },
      // Login moved out of /admin now that members can log in too.
      { source: '/admin/login', destination: '/connexion', permanent: true },
    ]
  },
};

export default nextConfig;
