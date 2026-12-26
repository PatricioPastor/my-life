import type { MetadataRoute } from "next"
import { resolveSiteUrl } from "@/shared/site/site-url"

/**
 * Crawlers may fetch everything but the owner's studio, and are pointed at the sitemap (the public work). The other pages
 * kept out of search carry their own noindex, and a crawler has to reach a page to read it: a disallowed URL can still be
 * indexed, bare, from links elsewhere. The studio is a 404 for everyone else, so there is nothing there to read.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/estudio" },
    sitemap: `${resolveSiteUrl(process.env)}/sitemap.xml`,
  }
}
