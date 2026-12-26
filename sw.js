/*
 * Ouverture sans réseau : tous les fichiers de l'application sont gardés sur le téléphone, version par version.
 * Ni les données ni les échanges avec Dropbox ne passent par ici.
 */
'use strict';
const VERSION = '1.3.1-03fb0653ec';
const FICHIERS = ["index.html","js/store.js","js/stats.js","js/referentiel.js","js/agents-regles.js","js/calendrier-regles.js","js/seances-regles.js","js/documents-regles.js","js/annees-regles.js","js/protection-regles.js","js/synchro-regles.js","js/controle.js","js/editions-regles.js","js/xlsx.js","js/import-regles.js","js/export-regles.js","js/chiffrement.js","js/dropbox.js","js/coffre.js","js/fichiers.js","js/qr.js","js/aide-sujets.js","js/lanceur.js","js/synchro.js","js/ui.js","js/graphiques.js","js/modules/accueil.js","js/modules/ecoles.js","js/modules/agents.js","js/modules/seances.js","js/modules/calendrier.js","js/modules/suivi.js","js/modules/editions.js","js/modules/statistiques.js","js/modules/annees.js","js/modules/documents-importes.js","js/modules/documents.js","js/modules/donnees.js","js/modules/synchronisation.js","js/modules/aide.js","js/app.js","css/app.css","assets/icon.svg","js/vide.js","js/installation.js","manifest.webmanifest","assets/icone-192.png","assets/icone-512.png","assets/icone-pleine-512.png"];
const NOM = 'prevention-' + VERSION;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(NOM).then(c => c.addAll(FICHIERS.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(l => Promise.all(l.filter(n => n.startsWith('prevention-') && n !== NOM).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const cle = e.request.mode === 'navigate' ? 'index.html' : e.request;
  e.respondWith(caches.open(NOM).then(c => c.match(cle, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
