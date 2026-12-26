import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./src/shared/site/security-headers";

// The case studies, read by "/" (Proyectos) and by the public work galaxy at /trabajo.
const PROJECTS_CONTENT = "./content/projects/**/*.md";

const nextConfig: NextConfig = {
  reactCompiler: true,
  // "/" reads its story and the case studies (content/projects) with fs. It is built statically, but the Server Actions
  // invoked from it (the memories') run in the page's function and can re-render it at request time, so the Markdown
  // ships inside that function rather than only existing at build. Any other route that reads content needs the same include: /trabajo and its deep links are
  // built statically today, and the include keeps them working if they ever render at request time.
  outputFileTracingIncludes: {
    "/": ["./content/**/*.md"],
    "/trabajo": [PROJECTS_CONTENT],
    "/trabajo/[slug]": [PROJECTS_CONTENT],
  },
  async headers() {
    return [{ source: "/:path*", headers: [...SECURITY_HEADERS] }];
  },
};

export default nextConfig;
