import { GoogleAnalytics } from "@next/third-parties/google";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import type { Metadata, Viewport } from "next";
import { Doto, Silkscreen, Spectral } from "next/font/google";
import { resolveSiteUrl } from "@/shared/site/site-url";
import "./globals.css";

// Weights are the ones the design uses: Doto 600 (tunnel glyphs) and 900 (display),
// Silkscreen 400 (UI labels), Spectral 400 roman and italic (reading text).
const doto = Doto({
  variable: "--font-doto",
  subsets: ["latin"],
  weight: ["600", "900"],
});

const silkscreen = Silkscreen({
  variable: "--font-silkscreen",
  subsets: ["latin"],
  weight: "400",
});

const spectral = Spectral({
  variable: "--font-spectral",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

const GA_ID = process.env.NEXT_PUBLIC_GA_ID;
const TITLE = "patriciopastor";
const DESCRIPTION = "Historias, escritos y proyectos de Patricio Pastor. Los recuerdos, para quienes conozco.";

export const metadata: Metadata = {
  metadataBase: new URL(resolveSiteUrl(process.env)),
  title: TITLE,
  description: DESCRIPTION,
  openGraph: { title: TITLE, description: DESCRIPTION, type: "website", locale: "es_AR", siteName: TITLE },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
  // A personal site: the home stays out of search indexes (the work at /trabajo opts in).
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#07070B",
  colorScheme: "dark",
  // Draw under the notch and the home indicator; the layout pads itself with env(safe-area-inset-*).
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      // Next turns the site's smooth scrolling off while it changes route, so a new page never glides to its top.
      data-scroll-behavior="smooth"
      className={`${doto.variable} ${silkscreen.variable} ${spectral.variable} dark h-full antialiased`}
    >
      <head>
        {/* Gambarino's stylesheet is injected by the onboarding, off the critical path. A stylesheet link is a no-CORS
            request, so its host's connection is opened plain (one opened for CORS would go unused); the font files are
            always fetched with CORS, so theirs is opened for it. */}
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="anonymous" />
      </head>
      <body className="h-full">
        {children}
        <Analytics />
        <SpeedInsights />
      </body>
      {GA_ID ? <GoogleAnalytics gaId={GA_ID} /> : null}
    </html>
  );
}
