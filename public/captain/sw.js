function allowedPush(data) {
  if (!data || typeof data !== "object") return false;
  if (data.type !== "request_update" && data.type !== "wake") return false;
  if (typeof data.title === "string" && data.title.length > 80) return false;
  if (typeof data.body === "string" && data.body.length > 180) return false;
  if (data.tag != null && !/^harfaa-[a-z0-9-]{1,48}$/i.test(String(data.tag))) return false;
  return true;
}

function sameOriginPath(value) {
  const raw = String(value || "");
  if (!raw.startsWith("/captain")) return "/captain";
  if (raw.startsWith("//") || raw.includes("://") || raw.includes("\\")) return "/captain";
  return raw.slice(0, 180);
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("captain-harfaa-")).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("push", (event) => {
  if (!event.data) {
    event.waitUntil(
      self.registration.showNotification("كابتن حرفة", {
        body: "طلب جديد. افتح نسخة الكابتن.",
        icon: "/captain-icon-192.png",
        badge: "/captain-icon-192.png",
        tag: "harfaa-job",
        renotify: true,
        requireInteraction: true,
        data: { url: "/captain" },
      }),
    );
    return;
  }
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  if (!allowedPush(data)) return;
  const title = typeof data.title === "string" && data.title ? data.title.slice(0, 80) : "كابتن حرفة";
  const body = typeof data.body === "string" ? data.body.replace(/[<>]/g, "").slice(0, 180) : "لديك إشعار جديد من تطبيق حرفة";
  const tag = /^harfaa-[a-z0-9-]{1,48}$/i.test(String(data.tag || "")) ? String(data.tag) : "harfaa-job";
  event.waitUntil(
    self.registration
      .showNotification(title, {
        body,
        icon: "/captain-icon-192.png",
        badge: "/captain-icon-192.png",
        tag,
        renotify: true,
        requireInteraction: true,
        silent: false,
        vibrate: [280, 120, 280, 120, 280, 120, 420],
        data: { url: sameOriginPath(data.url) },
      })
      .then(() =>
        self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
          for (const client of list) client.postMessage({ type: "harfaa-pull" });
        }),
      ),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = sameOriginPath(event.notification.data?.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clientList) => {
      const absolute = new URL(targetUrl, self.location.origin).href;
      for (const client of clientList) {
        if (!client.url.includes(self.location.host) || !client.url.includes("/captain")) continue;
        client.postMessage({ type: "harfaa-open", url: targetUrl });
        if ("navigate" in client && typeof client.navigate === "function") {
          try {
            await client.navigate(absolute);
          } catch {
            /* الصفحة نفسها تسحب الطلب */
          }
        }
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(absolute);
    }),
  );
});
