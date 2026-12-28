// Static export is deliberate: `npm run build` writes real connected HTML
// files to out/ (index.html, today.html, circle.html, and so on).
//
// Security headers live in vercel.json, not here: Next headers() are
// ignored for a static export, while Vercel applies vercel.json headers
// to the exported HTML, assets and root api/ functions alike.
//
// NEXT_PUBLIC_ values are inlined at build time. Defaults below point the
// frontend at the StudyPulse Convex dev deployment (public URL, not a
// secret) so a plain `npm run build` or Vercel build enables the backend
// flag without dashboard env setup. Real environment variables, when set,
// win over these defaults.
export default {
  output: 'export',
  poweredByHeader: false,
  trailingSlash: false,
  images: { unoptimized: true },
  env: {
    NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED:
      process.env.NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED || '1',
    NEXT_PUBLIC_CONVEX_URL:
      process.env.NEXT_PUBLIC_CONVEX_URL ||
      'https://lovely-platypus-943.eu-west-1.convex.cloud',
  },
};
