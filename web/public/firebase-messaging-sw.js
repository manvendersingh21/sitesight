/* Firebase web push configuration is public; secrets must never be placed here. */
const config = new URL(self.location.href).searchParams;
importScripts(
  'https://www.gstatic.com/firebasejs/11.10.0/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/11.10.0/firebase-messaging-compat.js',
);

firebase.initializeApp({
  apiKey: config.get('apiKey') || '',
  authDomain: config.get('authDomain') || '',
  projectId: config.get('projectId') || '',
  storageBucket: config.get('storageBucket') || '',
  messagingSenderId: config.get('messagingSenderId') || '',
  appId: config.get('appId') || '',
});

firebase.messaging().onBackgroundMessage((payload) => {
  const title = payload.notification?.title || 'New SiteSight inbox update';
  const options = {
    body: payload.notification?.body || 'A new customer conversation is ready to review.',
    icon: '/favicon.svg',
    data: payload.data || {},
  };
  self.registration.showNotification(title, options);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    const existing = clients.find((client) => 'focus' in client);
    if (existing) return existing.focus();
    return self.clients.openWindow('/contractor');
  }));
});
