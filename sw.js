const CACHE_NAME = "cody-academy-v11";
const START_URL = "./index.html";

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.add(START_URL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(names =>
      Promise.all(
        names
          .filter(name => name.startsWith("cody-academy-") && name !== CACHE_NAME)
          .map(name => caches.delete(name))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // لا تخزني استجابات Firebase أو الخدمات الخارجية.
  if (url.origin !== self.location.origin) return;

  // التنقل بين الصفحات: جرّب الشبكة ثم النسخة المخزنة.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();

            event.waitUntil(
              caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {})
            );
          }

          return response;
        })
        .catch(async () => {
          const cachedPage = await caches.match(request);

          if (cachedPage) return cachedPage;

          const startPage = await caches.match(START_URL);

          if (startPage) return startPage;

          return new Response(
            "لا يوجد اتصال بالإنترنت. حاول مرة أخرى عند عودة الاتصال.",
            {
              status: 503,
              headers: {
                "Content-Type": "text/plain; charset=utf-8"
              }
            }
          );
        })
    );

    return;
  }

  // السكربتات والأنماط والبيانات: الشبكة أولًا حتى يظهر آخر تحديث من أول زيارة،
  // والنسخة المخزنة فقط عند انقطاع الاتصال.
  if (request.destination === "script" || request.destination === "style" || request.destination === "" || /\.(?:json|mjs)$/.test(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok && response.type === "basic") {
            const copy = response.clone();
            event.waitUntil(
              caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {})
            );
          }
          return response;
        })
        .catch(async () => (await caches.match(request)) || new Response("Offline", { status: 503 }))
    );
    return;
  }

  // الصور والخطوط: استخدم النسخة المخزنة إن وجدت،
  // وحدّثها من الشبكة في الخلفية.
  event.respondWith(
    caches.match(request).then(cached => {
      const networkRequest = fetch(request).then(response => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();

          event.waitUntil(
            caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {})
          );
        }

        return response;
      });

      if (cached) {
        event.waitUntil(networkRequest.catch(() => {}));
        return cached;
      }
      return networkRequest.catch(() => new Response("Offline", { status: 503 }));
    })
  );
});

// Daily reminder pushed by the Worker (no payload: the text is fixed here).
self.addEventListener("push", event => {
  event.waitUntil(self.registration.showNotification("موعد رحلة التعلم مع كودي!", {
    body: "خصص بضع دقائق اليوم لتكمل درسًا جديدًا في البرمجة.",
    icon: "./cody-avatar.svg",
    badge: "./cody-avatar.svg",
    tag: "cody-daily-learning-reminder",
    renotify: false,
    data: { url: "./dashboard.html" }
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();

  const targetUrl = new URL(
    event.notification.data?.url || "./dashboard.html",
    self.registration.scope
  ).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true })
      .then(clients => {
        const existing = clients.find(client => "focus" in client);
        if (existing) {
          existing.navigate(targetUrl);
          return existing.focus();
        }
        return self.clients.openWindow(targetUrl);
      })
  );
});
