/*
 * Application du téléphone : installation sur l'écran d'accueil, passage dans Chrome, ouverture sans réseau, mises à jour.
 */
(function (PR) {
  'use strict';
  const UNE_HEURE = 3600000;
  let invite = null, controle = 0;
  const installee = () => window.matchMedia('(display-mode: standalone)').matches;
  const redessiner = () => { if (document.getElementById('syncPage') && !PR.app.occupe()) PR.app.rafraichir(); };

  // Chrome propose l'installation : le bouton de la page Synchronisation la déclenche
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); invite = e; redessiner(); });
  window.addEventListener('appinstalled', () => { invite = null; PR.app.toast('Application installée'); redessiner(); });

  // Seul Chrome a été essayé. Un lien ou un code QR s'ouvre dans le navigateur habituel du téléphone, qui peut en être un autre.
  const AUTRES = [['Avast', /avast/i], ['Firefox', /firefox/i], ['Samsung Internet', /SamsungBrowser|Samsung Internet/i], ['Opera', /\bOPR\/|Opera/], ['Edge', /\bEdgA?\/|Microsoft Edge/], ['Brave', /Brave/], ['DuckDuckGo', /DuckDuckGo/i], ['Navigateur Xiaomi', /MiuiBrowser/i]];
  /** « Chrome », le nom d'un autre navigateur, ou '' s'il ne se présente pas. */
  function navigateur() {
    const marques = ((navigator.userAgentData || {}).brands || []).map(b => b.brand), autre = AUTRES.find(([, r]) => r.test(marques.concat(navigator.userAgent).join(' ')));
    return autre ? autre[0] : marques.includes('Google Chrome') ? 'Chrome' : '';
  }

  PR.installation = {
    proposable: () => !installee(),
    directe: () => !!invite,
    async installer() { const i = invite; invite = null; if (i) { i.prompt(); await i.userChoice; } },
    navigateur,
    /** Android : Chrome peut y être ouvert par un lien. Vrai aussi pour « Chrome », car un autre navigateur peut se présenter sous ce nom. */
    passable: () => /Android/i.test(navigator.userAgent),
    adresse: () => location.origin + location.pathname.replace(/index\.html$/, ''),
    /** Lien « intent » d'Android : ouvre l'adresse dans Chrome, quel que soit le navigateur habituel. */
    dansChrome(lien) { const u = new URL(lien); return `intent://${u.host}${u.pathname}${u.hash}#Intent;scheme=${u.protocol.slice(0, -1)};package=com.android.chrome;end`; }
  };

  /** Nouvelle version téléchargée : prise en compte quand l'utilisateur le veut, ou à la prochaine ouverture. */
  function annoncer() {
    if (document.getElementById('majPrete')) return;
    const b = document.createElement('button');
    b.id = 'majPrete'; b.className = 'btn btn-primary maj-prete'; b.textContent = 'Nouvelle version prête : toucher ici pour l\'ouvrir';
    b.addEventListener('click', () => location.reload());
    document.body.appendChild(b);
  }

  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  window.addEventListener('load', async () => {
    const dejaLa = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (dejaLa) annoncer(); });
    try {
      const r = await navigator.serviceWorker.register('sw.js');
      document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - controle > UNE_HEURE) { controle = Date.now(); r.update().catch(() => {}); } });
    } catch (e) { console.warn('[installation]', e.message); }
    // Demande au téléphone de ne pas effacer les données quand la place manque
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  });
})(window.PR = window.PR || {});
