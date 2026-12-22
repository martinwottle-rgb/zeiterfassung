// Offline-Zwischenspeicher der Zeiterfassung.
// Strategie: zuerst das Netz (Ã„nderungen kommen sofort an), bei Fehler der Zwischenspeicher (offline lÃ¤uft die App).
// /api/ wird nie zwischengespeichert. Bei neuer VERSION werden alte Caches gelÃ¶scht.
const VERSION = 'z54';
const CACHE = 'zeiterfassung-' + VERSION;
const DATEIEN = [
  './',
  './index.html',
  './stil.css',
  './manifest.webmanifest',
  './symbol-192.png',
  './symbol-512.png',
  './apple-touch-icon.png',
  './js/app.js',
  './js/stempeln.js',
  './js/tag_sheet.js',
  './js/zeit.js',
  './js/feiertage.js',
  './js/rechnen.js',
  './js/speicher.js',
  './js/ansicht_heute.js',
  './js/ansicht_woche.js',
  './js/ansicht_monat.js',
  './js/ansicht_abwesenheiten.js',
  './js/ansicht_einstellungen.js',
  './js/krypto.js',
  './js/abgleich.js',
  './js/reisen.js',
  './js/laender.js',
  './js/reise_sheet.js',
  './js/vorschlaege.js',
  './js/ansicht_reisen.js',
  './js/ansicht_papierkorb.js',
  './js/ansicht_suche.js',
  './js/ansicht_ablage.js',
  './js/ablage_sheet.js',
  './js/ablage.js',
  './js/hochladen.js',
  './js/reisekosten_knopf.js',
  './vendor/opencv/opencv.js',
  './js/kantenerkennung.js',
  './js/scanner.js',
  './vendor/qr/jsQR.js',
  './js/kontakt_erkennung.js',
  './js/qr.js',
  './js/vornamen.js',
  './js/zeit_segment.js',
  './js/kontakte.js',
  './js/zuschnitt.js',
  './js/ocr.js',
  './js/ansicht_kontakte.js',
  './js/kontakt_sheet.js',
  './js/lead.js',
  './js/lead_sheet.js',
  './js/vornamen_geschlecht.js',
  './js/auswertung_sheet.js',
  './js/ansicht_auswertung.js',
  './js/belege.js',
  './js/kurs.js',
  './js/beleg_pdf.js',
  './js/beleg_sheet.js',
  './js/ansicht_belege.js',
  './vendor/tesseract/tesseract.min.js',
  './vendor/tesseract/worker.min.js',
  './vendor/tesseract/tesseract-core-simd-lstm.wasm.js',
  './vendor/tesseract/tesseract-core-lstm.wasm.js',
  './vendor/tessdata/deu.traineddata.gz',
  './vendor/tessdata/eng.traineddata.gz',
  './vendor/pdf/pdf-lib.min.js',
  './vendor/pdf/pdf.min.js',
  './vendor/pdf/pdf.worker.min.js',
  './vorschlaege.css',
  './suche.css',
  './ablage.css',
];

self.addEventListener('install', (ereignis) => {
  ereignis.waitUntil(
    // Einzeln laden: fehlt eine Datei, scheitert nicht die ganze Installation
    caches.open(CACHE)
      .then((cache) => Promise.allSettled(DATEIEN.map((d) => cache.add(d))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (ereignis) => {
  ereignis.waitUntil(
    caches.keys()
      .then((namen) => Promise.all(namen.filter((n) => n.startsWith('zeiterfassung-') && n !== CACHE)
        .map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (ereignis) => {
  const anfrage = ereignis.request;
  if (anfrage.method !== 'GET') return;
  const adresse = new URL(anfrage.url);
  if (adresse.origin !== self.location.origin) return;
  if (adresse.pathname.includes('/api/')) return;          // Daten nie aus dem Zwischenspeicher

  ereignis.respondWith(
    // Immer beim Server nachfragen (no-cache), damit neue Fassungen nicht 10 Minuten im Browser-Zwischenspeicher hängen
    (anfrage.mode === 'navigate' ? fetch(anfrage, { cache: 'no-cache' }) : fetch(anfrage.url, { cache: 'no-cache' }))
      .then((antwort) => {
        if (antwort.ok) {
          const kopie = antwort.clone();
          caches.open(CACHE).then((cache) => cache.put(anfrage, kopie));
        }
        return antwort;
      })
      .catch(() => caches.match(anfrage).then((gespeichert) => {
        if (gespeichert) return gespeichert;
        if (anfrage.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      }))
  );
});
