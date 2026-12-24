// Static export is deliberate: `npm run build` writes real connected HTML
// files to out/ (index.html, today.html, circle.html, and so on).
//
// NEXT_PUBLIC_ values are inlined at build time. Defaults below point the
// frontend at the StudyPulse Convex dev deployment (public URL, not a
// secret) so a plain `npm run build` or Vercel build enables the backend
// flag without dashboard env setup. Real environment variables, when set,
// win over these defaults.
export default {
  output: 'export',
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
