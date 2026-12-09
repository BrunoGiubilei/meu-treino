/* =========================================================
   Service Worker — faz o app funcionar offline

   VERSÃO DO APP (padrão MAIOR.MENOR.CORREÇÃO, ex.: 0.13.0):
   - MAIOR: a versão do app (1.0.0 = Fase 3 concluída);
   - MENOR: algo novo foi alterado ou acrescentado (sobe 1 e a correção volta a 0);
   - CORREÇÃO: ajuste pontual de algo que já existia.

   IMPORTANTE: a cada publicação, mude APP_VERSION abaixo — o celular só baixa
   os arquivos novos se este texto mudar. Qualquer arquivo novo (css/, js/, fonts/)
   também precisa entrar na lista ASSETS.

   A versão aparece no app, na página "Aparência" (e no menu lateral no desktop).
   O app lê a linha "const APP_VERSION = '...'" deste arquivo — não mude o nome
   da constante nem o formato da linha, senão a versão deixa de aparecer.
   ========================================================= */
const APP_VERSION = '1.0.0';
const CACHE_NAME = 'treino-v' + APP_VERSION;

const ASSETS = [
  './',
  './index.html',
  './css/theme.css',
  './css/shell.css',
  './css/components.css',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './sw.js',
  './fonts/roboto-latin-400-normal.woff2',
  './fonts/roboto-latin-500-normal.woff2',
  './fonts/roboto-latin-700-normal.woff2',
  './js/actions.js',
  './js/cloud.js',
  './js/config.js',
  './js/defaults.js',
  './js/elapsed.js',
  './js/events.js',
  './js/helpers.js',
  './js/icons.js',
  './js/main.js',
  './js/rest.js',
  './js/router.js',
  './js/shell.js',
  './js/state.js',
  './js/theme.js',
  './js/ui.js',
  './js/version.js',
  './js/views/components.js',
  './js/views/edit.js',
  './js/views/history.js',
  './js/views/home.js',
  './js/views/overlays.js',
  './js/views/pages.js',
  './js/views/render.js',
  './js/views/treino.js',
  './js/views/workout.js'
];

// Instalação: guarda todos os arquivos no cache
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      // cache: 'reload' ignora o cache HTTP do navegador e busca a versão nova do servidor
      cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))
    )
  );
  self.skipWaiting(); // ativa a versão nova sem esperar fechar o app
});

// Ativação: apaga caches de versões antigas (ex.: treino-v1)
// Sem isso, o cache antigo continuaria respondendo antes do novo.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

// O app pergunta qual versão está ativa (mostrada em "Aparência")
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage(APP_VERSION);
  }
});

// Requisições: responde com o cache; se não tiver, busca na rede
self.addEventListener('fetch', (event) => {
  // só cuida de GET do próprio app; a API (outro domínio, PUT) passa direto
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then((response) => response || fetch(event.request))
  );
});

// Toque na notificação "Descanso terminado": volta para o app aberto (ou abre ele)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ('focus' in client) return client.focus();
      }
      return self.clients.openWindow('./');
    })
  );
});
