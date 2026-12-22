/*
 * Application du téléphone : installation sur l'écran d'accueil, ouverture sans réseau, mises à jour.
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

  PR.installation = {
    proposable: () => !installee(),
    directe: () => !!invite,
    async installer() { const i = invite; invite = null; if (i) { i.prompt(); await i.userChoice; } }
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
