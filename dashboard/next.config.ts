import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // The Equity page was renamed Relationships (it maps any two measures, not only equity ones).
  // Old links keep working; their query string (?x= ?y= ?category= ?type=…) is passed on.
  async redirects() {
    return [{ source: "/equity", destination: "/relationships", permanent: true }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
