try {
  importScripts('./pages-build.js');
} catch (error) {
  // A plain local server serves the Jekyll template without rendering it.
  if (error.name !== 'SyntaxError') throw error;
}

const CACHE_NAME = `quangpm-app-${self.FLOWHUB_BUILD_REVISION || 'v125'}`;
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './style.css?v=2.47',
  './flow-sync.js?v=2',
  './app.js?v=2.49',
  './note-tools.js?v=7',
  './note-tools.css?v=5',
  './todo-push.js',
  './push-config.js',
  './todo-planner.css?v=6',
  './calendar.css?v=2',
  './calendar-core.js?v=1',
  './calendar-views.js?v=2',
  './calendar-config.js?v=1',
  './calendar-client.js?v=1',
  './todo-planner.js?v=8',
  './activity-core.js?v=2',
  './activity-store.js?v=1',
  './activities.js?v=2',
  './activities.css?v=2',
  './freedom.css?v=6',
  './freedom.js?v=10',
  './freedom-dawn.svg',
  './freedom-summit.svg',
  './focus-room.css?v=10',
  './focus-room-art.js?v=19',
  './focus-room.js?v=9',
  './focus-room-assets/room-painted.webp',
  './focus-room-assets/sleeping-person.webp',
  './focus-room-assets/sofa-seated-angled.webp',
  './focus-room-assets/rest-sofa-phone.webp',
  './focus-room-assets/rest-sofa-console.webp',
  './focus-room-assets/frames-v2.json',
  './focus-room-assets/painted-furniture.webp',
  './focus-room-assets/painted-devices.webp',
  './focus-room-assets/painted-decor.webp',
  './focus-room-assets/painted-person.webp',
  './focus-room-assets/painted-seated.webp',
  './focus-room-assets/painted-beds.webp',
  './focus-room-assets/painted-motion.webp',
  './assistant.js?v=5',
  './assistant.css?v=5',
  './gemini-settings.js',
  './markdown.js?v=2.1',
  './marked.min.js',
  './firebase-config.js?v=1.1',
  './icon.svg',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './stock/stock-feature.css?v=1.5',
  './stock/stock-data.js?v=1.0',
  './stock/stock-api.js?v=1.0',
  './stock/stock-agent.js?v=1.1',
  './stock/stock-feature.js?v=1.3',
  './sound/liecio-calming-rain.mp3',
  './sound/alex_jauk-calm-zen-river-flowing-228223.mp3',
  './sound/focus.mp3'
];
const PRECACHED_URLS = new Set(ASSETS_TO_CACHE.map((asset) => new URL(asset, self.registration.scope).href));

// In-memory background timers for fallback scheduling
let workerBackgroundTimers = [];

// Install Service Worker and cache static assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[SW] Opened cache', CACHE_NAME);
      return cache.addAll([...PRECACHED_URLS].map((url) => new Request(url, { cache: 'reload' })));
    })
  );
});

// Activate Service Worker and clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName.startsWith('quangpm-app-') && cacheName !== CACHE_NAME) {
            console.log('[SW] Deleting old cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch events: Stale-While-Revalidate strategy for static assets
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const assetUrl = new URL(event.request.url);
  if (event.request.headers.has('Authorization') || assetUrl.hostname.endsWith('.cloudfunctions.net') || assetUrl.hostname.endsWith('.workers.dev')) return;
  if (event.request.mode === 'navigate') assetUrl.search = '';
  if (PRECACHED_URLS.has(assetUrl.href)) {
    // Keep the open app on the same build until the waiting worker takes over.
    event.respondWith(caches.open(CACHE_NAME).then((cache) => cache.match(assetUrl.href))
      .then((cachedResponse) => cachedResponse || fetch(event.request)));
    return;
  }

  const liveDomains = [
    'firestore.googleapis.com',
    'api.cloudinary.com',
    'res.cloudinary.com',
    'identitytoolkit.googleapis.com',
    'generativelanguage.googleapis.com',
    'bgapidatafeed.vps.com.vn',
    'dchart-api.vndirect.com.vn',
    'services.entrade.com.vn',
    'api.gold-api.com',
    'api.binance.com',
    'vang.today',
    'fireant.vn'
  ];
  if (liveDomains.some((domain) => event.request.url.includes(domain))) return;

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const fetchPromise = fetch(event.request)
        .then((networkResponse) => {
          if (
            networkResponse &&
            networkResponse.status === 200 &&
            (networkResponse.type === 'basic' || networkResponse.type === 'cors')
          ) {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseToCache);
            });
          }
          return networkResponse;
        })
        .catch((err) => {
          console.log('[SW] Fetch failed, offline mode.', err);
        });

      return cachedResponse || fetchPromise;
    })
  );
});

// ==========================================
// Best-effort local fallback for devices without Web Push
// ==========================================

function clearWorkerBackgroundTimers() {
  workerBackgroundTimers.forEach((t) => clearTimeout(t));
  workerBackgroundTimers = [];
}

function scheduleSingleReminder(title, body, targetTime, tag, data) {
  const now = Date.now();
  const delay = targetTime - now;
  if (delay <= -30000) return; // Don't fire if more than 30s in past

  const notifOptions = {
    body: body,
    icon: 'icon.svg',
    badge: 'icon.svg',
    tag: tag,
    data: data,
    requireInteraction: true,
    renotify: false,
    vibrate: [300, 100, 300, 100, 400],
    actions: []
  };

  if (delay > 0 && delay < 86400000) { // within 24 hours
    const timerId = setTimeout(() => {
      self.registration.showNotification(title, notifOptions).catch((err) => {
        console.warn('[SW] Worker fallback showNotification error:', err);
      });
    }, delay);
    workerBackgroundTimers.push(timerId);
  } else if (delay <= 0) {
    // Fire immediately
    self.registration.showNotification(title, notifOptions).catch((err) => {});
  }
}

function syncRemindersInWorker(tasks) {
  clearWorkerBackgroundTimers();
  if (!Array.isArray(tasks) || tasks.length === 0) return;

  const now = Date.now();

  tasks.forEach((task) => {
    if (task.completed) return;
    const targetMs = task.targetMs;
    if (!targetMs || isNaN(targetMs)) return;

    const stage = typeof task.stage === 'number' ? task.stage : 0;
    const dismissed = !!task.dismissed;
    const taskTitle = task.text || 'Công việc';
    const bodyText = task.subtasksSummary || 'FlowHub: Đã đến giờ làm việc của bạn';

    const lead = task.leadMinutes ?? 5;
    const cp1 = targetMs - lead * 60000;
    const cp2 = targetMs;                  // on-time
    const cp3 = targetMs + 5 * 60 * 1000; // +5m late

    // Stage 1: advance notice
    if (stage === 0 && cp1 > now) {
      scheduleSingleReminder(
        '⏰ Sắp đến giờ (còn ' + lead + 'p): ' + taskTitle,
        bodyText,
        cp1,
        'flowhub-task-' + task.id + '-1',
        { taskId: task.id, stage: 1, taskText: taskTitle }
      );
    }

    // Stage 2: On-time
    if (stage < 2 && cp2 > now) {
      scheduleSingleReminder(
        '🔔 Đến giờ làm task: ' + taskTitle,
        bodyText,
        cp2,
        'flowhub-task-' + task.id + '-2',
        { taskId: task.id, stage: 2, taskText: taskTitle }
      );
    }

    // Stage 3: +5m late
    if (!dismissed && cp3 > now) {
      scheduleSingleReminder(
        '⚠️ Quá hạn 5 phút: ' + taskTitle,
        bodyText,
        cp3,
        'flowhub-task-' + task.id + '-3',
        { taskId: task.id, stage: 3, taskText: taskTitle }
      );
    }
  });
}

// Listen for messages from client windows
self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  } else if (event.data.type === 'SYNC_REMINDERS') {
    syncRemindersInWorker(event.data.tasks || []);
  }
});

// ==========================================
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    const notice = event.data.json();
    await self.registration.showNotification(notice.title || 'FlowHub', {
      body: notice.body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
      tag: 'flowhub-push-' + (notice.at || Date.now()), data: { todo: true }
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'complete' || event.action === 'snooze') {
    event.waitUntil((async () => {
      const windows = await clients.matchAll({ type: 'window' });
      const client = windows.find(c => c.url.startsWith(self.registration.scope));
      if (client) client.postMessage({ type: 'TASK_ACTION', action: event.action, taskId: event.notification.data?.taskId, minutes: 5 });
      else await clients.openWindow(self.registration.scope);
    })());
    return;
  }
  // Push opens Todo without claiming an edit was saved.
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          if (event.notification.data?.todo) client.postMessage({type: 'OPEN_TODO'});
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(event.notification.data?.todo ? './#todo' : './');
      }
    })
  );
});
