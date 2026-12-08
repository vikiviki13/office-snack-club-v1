import type { Metadata, Viewport } from "next";
import { PwaBoot } from "@/components/shared/pwa";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"),
  title: { default: "Office Snack Club — Dish is yours.", template: "%s · Office Snack Club" },
  description: "Pay ₹30. Join the fun. Enjoy the snacks. Snack events, UPI payment tracking and WhatsApp sharing for office teams.",
  applicationName: "Office Snack Club",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "Snack Club", statusBarStyle: "default" },
  icons: { icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }], apple: "/icons/apple-touch-icon.png" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#059669" }, { media: "(prefers-color-scheme: dark)", color: "#080d19" }],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Applies the saved theme before first paint to avoid a flash
const themeScript = `try{var t=localStorage.getItem('osc-theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Urbanist:wght@600;700;800&display=swap" />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {children}
        <PwaBoot />
      </body>
    </html>
  );
}
