try {
  importScripts('./pages-build.js');
} catch (error) {
  // A plain local server serves the Jekyll template without rendering it.
  if (error.name !== 'SyntaxError') throw error;
}

const CACHE_NAME = `quangpm-app-${self.FLOWHUB_BUILD_REVISION || 'v103'}`;
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './style.css?v=2.42',
  './app.js?v=2.37',
  './todo-planner.css?v=1',
  './todo-planner.js?v=1',
  './freedom.css?v=4',
  './freedom.js?v=5',
  './focus-room.css?v=10',
  './focus-room-art.js?v=19',
  './focus-room.js?v=7',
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
  './assistant.js?v=4',
  './assistant.css?v=4',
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
// SOLUTION 1 & 2: BACKGROUND REMINDER SCHEDULER & NOTIFICATION TRIGGERS
// ==========================================

function clearWorkerBackgroundTimers() {
  workerBackgroundTimers.forEach((t) => clearTimeout(t));
  workerBackgroundTimers = [];
}

function scheduleSingleReminder(title, body, targetTime, tag, data) {
  const now = Date.now();
  const delay = targetTime - now;
  if (delay <= -30000) return; // Don't fire if more than 30s in past

  const actions = [
    { action: 'complete', title: '✓ Hoàn thành' },
    { action: 'snooze', title: '⏰ Báo lại 5p' }
  ];

  const notifOptions = {
    body: body,
    icon: 'icon.svg',
    badge: 'icon.svg',
    tag: tag,
    data: data,
    requireInteraction: true,
    renotify: true,
    vibrate: [300, 100, 300, 100, 400],
    actions: actions
  };

  // 1. Notification Triggers API (TimestampTrigger) - hardware OS level alarm
  const supportsTriggers = ('showTrigger' in Notification.prototype) || (typeof TimestampTrigger !== 'undefined');
  if (supportsTriggers && delay > 1000) {
    try {
      const triggerOptions = Object.assign({}, notifOptions, {
        showTrigger: new TimestampTrigger(targetTime)
      });
      self.registration.showNotification(title, triggerOptions).catch((err) => {
        console.warn('[SW] TimestampTrigger registration error:', err);
      });
    } catch (e) {
      console.warn('[SW] TimestampTrigger failed:', e);
    }
  }

  // 2. Worker Fallback Timer - keeps timer running in Service Worker thread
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

    const cp1 = targetMs - 5 * 60 * 1000; // -5m
    const cp2 = targetMs;                  // on-time
    const cp3 = targetMs + 5 * 60 * 1000; // +5m late

    // Stage 1: -5m
    if (stage === 0 && cp1 > now) {
      scheduleSingleReminder(
        '⏰ Sắp đến giờ (còn 5p): ' + taskTitle,
        bodyText,
        cp1,
        'flowhub-task-' + task.id + '-s1',
        { taskId: task.id, stage: 1, taskText: taskTitle }
      );
    }

    // Stage 2: On-time
    if (stage < 2 && cp2 > now) {
      scheduleSingleReminder(
        '🔔 Đến giờ làm task: ' + taskTitle,
        bodyText,
        cp2,
        'flowhub-task-' + task.id + '-s2',
        { taskId: task.id, stage: 2, taskText: taskTitle }
      );
    }

    // Stage 3: +5m late
    if (!dismissed && cp3 > now) {
      scheduleSingleReminder(
        '⚠️ Quá hạn 5 phút: ' + taskTitle,
        bodyText,
        cp3,
        'flowhub-task-' + task.id + '-s3',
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
// SOLUTION 2: NOTIFICATION CLICK & LOCK SCREEN ACTIONS
// ==========================================
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const action = event.action;
  const data = event.notification.data || {};
  const taskId = data.taskId;

  if (action === 'complete') {
    event.waitUntil(
      clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
        let notified = false;
        for (const client of clientList) {
          client.postMessage({
            type: 'TASK_ACTION',
            action: 'complete',
            taskId: taskId
          });
          notified = true;
        }
        if (!notified) {
          // Confirm via feedback notification if app wasn't in foreground
          self.registration.showNotification('🎉 Đã hoàn thành công việc', {
            body: data.taskText || 'Công việc đã được đánh dấu hoàn tất',
            icon: 'icon.svg',
            badge: 'icon.svg',
            tag: 'flowhub-action-feedback-' + Date.now()
          });
        }
      })
    );
    return;
  }

  if (action === 'snooze') {
    event.waitUntil(
      clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
        let notified = false;
        for (const client of clientList) {
          client.postMessage({
            type: 'TASK_ACTION',
            action: 'snooze',
            taskId: taskId,
            minutes: 5
          });
          notified = true;
        }

        // Reschedule notification 5 minutes from now directly in SW
        const snoozeTarget = Date.now() + 5 * 60 * 1000;
        scheduleSingleReminder(
          '⏰ Báo lại 5p: ' + (data.taskText || 'Công việc'),
          'Nhắc lại công việc sau 5 phút',
          snoozeTarget,
          'flowhub-task-' + taskId + '-snooze-' + Date.now(),
          { taskId: taskId, stage: 2, taskText: data.taskText }
        );

        self.registration.showNotification('⏰ Đã hoãn 5 phút', {
          body: 'FlowHub sẽ nhắc lại lúc ' + new Date(snoozeTarget).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
          icon: 'icon.svg',
          badge: 'icon.svg',
          tag: 'flowhub-snooze-ack-' + Date.now()
        });
      })
    );
    return;
  }

  // Default: tap anywhere on notification body to open/focus app
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow('./');
      }
    })
  );
});
