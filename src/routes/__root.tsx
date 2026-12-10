import { createRootRoute, HeadContent, Outlet, Scripts, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { Preferences } from "@/components/preferences";
import { OrderFxOverlay } from "@/components/order-fx-overlay";
import { HydrateStore } from "@/components/hydrate";
import { ChunkGuard } from "@/components/chunk-guard";
import { AppGuard } from "@/components/app-guard";
import { OwnerFeeAlarm } from "@/components/owner-fee-alarm";
import { APP_LOCKED } from "@/lib/app-lock";
import { appPower } from "@/lib/control";
import { migrateLocalKeys } from "@/lib/security";
import { reportFault } from "@/lib/faults";
import { SITE_ORIGIN, seoMetaForPath } from "@/lib/seo";
import appCss from "../styles.css?url";

const APP_NAME = "حرفة";

function AppBody() {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    let alive = true;
    void appPower({ data: {} })
      .then((row) => {
        if (alive) setClosed(row.open === false);
      })
      .catch(() => {
        if (alive) setClosed(false);
      });
    return () => {
      alive = false;
    };
  }, [path]);
  useEffect(() => {
    const memory = new Map<string, string>();
    const read = (key: string) => {
      try {
        return localStorage.getItem(key);
      } catch {
        return memory.get(key) ?? null;
      }
    };
    const write = (key: string, value: string) => {
      try {
        localStorage.setItem(key, value);
      } catch {
        memory.set(key, value);
      }
    };
    const remove = (key: string) => {
      try {
        localStorage.removeItem(key);
      } catch {
        memory.delete(key);
      }
    };
    migrateLocalKeys(read, write, remove);
    document.body.dataset.booted = "1";
    try {
      const current = new URL(window.location.href);
      if (current.searchParams.has("fresh")) {
        current.searchParams.delete("fresh");
        window.history.replaceState(window.history.state, "", `${current.pathname}${current.search}${current.hash}`);
      }
    } catch {
      /* ignore */
    }
    try {
      const note = sessionStorage.getItem("harfaa-fault");
      if (note) {
        sessionStorage.removeItem("harfaa-fault");
        void reportFault({ data: { message: note, path: window.location.pathname } }).catch(() => undefined);
      }
    } catch {
      /* البلاغ اختياري */
    }
  }, []);
  const legal = path === "/privacy" || path === "/terms" || path === "/refund";
  const spared = legal || path === "/owner" || path.startsWith("/owner/") || path.startsWith("/pay/");
  if ((APP_LOCKED || closed) && !spared) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center bg-[#f4efe4] px-6 text-center text-[#1c1712]">
        <p className="text-sm font-bold text-[#146c36]">حرفة</p>
        <h1 className="mt-3 text-3xl font-bold">التطبيق مغلق</h1>
        <p className="mt-3 text-sm leading-7">
          أُغلق تطبيق حرفة بأمر صاحبه. نسخة الزبون ونسخة الكابتن متوقفتان، ولا يُستقبل طلب جديد حتى يُعاد التشغيل.
        </p>
      </main>
    );
  }
  return (
    <>
      <OwnerFeeAlarm />
      <HydrateStore />
      <Preferences />
      <OrderFxOverlay />
      <AuthProvider>
        <AppGuard>
          <Outlet />
        </AppGuard>
      </AuthProvider>
    </>
  );
}

const SITE = SITE_ORIGIN;

export const Route = createRootRoute({
  head: ({ matches }) => {
    const rawPath = matches[matches.length - 1]?.pathname || "/";
    const seo = seoMetaForPath(rawPath);
    const { owner, captain } = seo;
    return {
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: seo.title },
      {
        name: "description",
        content: seo.description,
      },
      { name: "robots", content: seo.robots },
      { name: "theme-color", content: owner ? "#10233d" : captain ? "#123a66" : "#C89612" },
      { name: "referrer", content: "no-referrer" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: owner ? "لوحة حرفة" : captain ? "كابتن حرفة" : "حرفة" },
      { name: "format-detection", content: "telephone=no" },
      { property: "og:title", content: seo.ogTitle },
      { property: "og:description", content: seo.ogDescription },
      { property: "og:url", content: seo.ogUrl },
      { property: "og:site_name", content: "حرفة" },
      { property: "og:type", content: "website" },
      { property: "og:locale", content: "ar_IQ" },
      { property: "og:image", content: `${SITE}/og-image.png` },
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "حرفة — حرفي لكل بيت في العراق" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: seo.ogTitle },
      { name: "twitter:image", content: `${SITE}/og-image.png` },
      { name: "twitter:description", content: seo.ogDescription },
      {
        "script:ld+json": {
          "@context": "https://schema.org",
          "@type": "MobileApplication",
          name: "حرفة",
          operatingSystem: "Android, iOS",
          applicationCategory: "BusinessApplication",
          installUrl: "https://harfaa.com/",
          url: "https://harfaa.com/",
          inLanguage: "ar",
          offers: { "@type": "Offer", price: "0", priceCurrency: "IQD" },
          description: "تطبيق حرفة لطلب حرفي قريب في العراق. يُثبَّت مجاناً على الآيفون والأندرويد من الشاشة الرئيسية.",
        },
      },
    ],
    scripts: [
      { src: "/boot.js" },
      { src: "/sw-register.js", defer: true },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico", sizes: "32x32" },
      { rel: "icon", type: "image/png", sizes: "180x180", href: "/icon-180.png" },
      { rel: "icon", type: "image/png", sizes: "192x192", href: "/icon-192.png?v=mark1" },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg?v=mark1" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png?v=mark1" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png?v=mark1" },
      { rel: "apple-touch-icon", sizes: "167x167", href: "/apple-touch-icon-167.png?v=mark1" },
      { rel: "apple-touch-icon", sizes: "152x152", href: "/apple-touch-icon-152.png?v=mark1" },
      { rel: "apple-touch-icon", sizes: "120x120", href: "/apple-touch-icon-120.png?v=mark1" },
      { rel: "preload", as: "image", href: "/mark-96.png?v=fast1" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: owner ? "/owner.webmanifest" : captain ? "/captain.webmanifest" : "/manifest.json" },
      ...(seo.canonical ? [{ rel: "canonical", href: seo.canonical }] : []),
    ],
    };
  },
  component: () => (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <HeadContent />
        <style
          dangerouslySetInnerHTML={{
            __html:
              "header nav.desk-nav{display:none!important}nav.phone-nav{position:fixed;inset-inline:0;bottom:0;z-index:40;background:#fff}nav.phone-nav ul{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:0;padding:0;list-style:none}@media (min-width:768px){header nav.desk-nav{display:flex!important}nav.phone-nav{display:none!important}}",
          }}
        />
      </head>
      <body>
        <PreviewHostBridge />
        <ChunkGuard />
        <AppBody />
        <Scripts />
      </body>
    </html>
  ),
});
