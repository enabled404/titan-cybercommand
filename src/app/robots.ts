import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site";

// High-volume AI/training and SEO crawlers are kept on top-level summary pages (/, /brief, /agents, /llms.txt)
// instead of bulk-spidering hundreds of dynamic dossier and OG image routes.
const BULK_CRAWLERS = [
  "meta-webindexer",
  "meta-externalagent",
  "meta-externalfetcher",
  "FacebookBot",
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
  "Amazonbot",
  "Bytespider",
  "PetalBot",
  "SemrushBot",
  "AhrefsBot",
  "MJ12bot",
  "DotBot",
  "Baiduspider",
  "YandexBot",
  "Diffbot",
  "TimpiBot",
  "YouBot",
];

// API routes, auth callbacks, and dynamic OG image generators are not crawlable HTML pages.
const PRIVATE = ["/api/", "/auth/", "/opengraph-image", "/twitter-image", "/check/og", "/*/opengraph-image"];
const BULK_DISALLOW = [...PRIVATE, "/incident/", "/cve/", "/country/", "/fix/"];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE },
      { userAgent: BULK_CRAWLERS, allow: ["/", "/brief", "/agents", "/llms.txt", "/check"], disallow: BULK_DISALLOW },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
