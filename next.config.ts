import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./src/shared/site/security-headers";

// The case studies, read by "/" (Proyectos) and by the public work galaxy at /trabajo.
const PROJECTS_CONTENT = "./content/projects/**/*.md";

const nextConfig: NextConfig = {
  reactCompiler: true,
  // Every static page that lists public entries is built again at request time when they change, and by the first visit
  // after a minute. That visit is still answered with the page there was: a day is the oldest such a page can be before
  // a visitor waits for a new one instead. It only ever holds titles and summaries (src/features/content/public-content.ts).
  expireTime: 86_400,
  // "/" reads its story and the case studies (content/projects) with fs, and so does everything that lists projects.
  // They are built statically and rendered again at request time (see above, and the memories' Server Actions on "/"), so
  // the Markdown ships inside their functions rather than only existing at build.
  outputFileTracingIncludes: {
    "/": ["./content/**/*.md"],
    "/trabajo": [PROJECTS_CONTENT],
    "/trabajo/[slug]": [PROJECTS_CONTENT],
    "/leer/**": [PROJECTS_CONTENT],
    "/sitemap.xml": [PROJECTS_CONTENT],
  },
  async headers() {
    return [{ source: "/:path*", headers: [...SECURITY_HEADERS] }];
  },
};

export default nextConfig;
