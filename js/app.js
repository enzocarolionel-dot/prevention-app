/*
 * Application — coquille
 * Navigation par modules (colonne gauche), routage, horloge, thème jour/nuit,
 * menu mobile, boutons Importer / Exporter, échanges avec les autres appareils. Chaque module vit dans js/modules/.
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, pad, fmt, toast } = PR.ui;

  const VERSION = '0.9.0';
  const THEME_KEY = PR.serviceData.cle + '-theme';

  // ----- Menu (colonne de gauche) ----------------------------------------
  const MENU = [
    { section: 'Pilotage' },
    { id: 'accueil',      ico: '⌂', label: 'Accueil' },
    { id: 'calendrier',   ico: '▦', label: 'Calendrier' },
    { id: 'seances',      ico: '◷', label: 'Séances' },
    { id: 'suivi',        ico: '✓', label: 'Suivi des données' },
    { id: 'editions',     ico: '❐', label: 'Documents de l\'année' },
    { id: 'statistiques', ico: '▤', label: 'Statistiques' },
    { section: 'Référentiels' },
    { id: 'ecoles',       ico: '⛫', label: 'Écoles & classes' },
    { id: 'agents',       ico: '☺', label: 'Agents & équipes' },
    { id: 'annees',       ico: '↻', label: 'Années scolaires' },
    { section: 'Ressources' },
    { id: 'documents',    ico: '▣', label: 'Bibliothèque d\'outils' },
    { id: 'donnees',      ico: '⇅', label: 'Import / Export' },
    { id: 'synchronisation', ico: '⇄', label: 'Synchronisation' }
  ];

  const disponible = m => PR.modules && PR.modules[m.id];

  function buildNav() {
    $('#nav').innerHTML = MENU.map(m => m.section
      ? `<li class="nav-section">${esc(m.section)}</li>`
      : `<li><a href="#/${m.id}" data-id="${m.id}"><span class="ico" aria-hidden="true">${m.ico}</span>${esc(m.label)}${disponible(m) ? '' : `<span class="soon">v${esc(m.version)}</span>`}</a></li>`
    ).join('');
  }

  // ----- Identité du service : elle est dans les données, le téléphone la reçoit avec elles -----
  function identite() {
    const s = PR.referentiel.service(PR.store.snapshot());
    $('#brandTitle').textContent = s.titre;
    $('#brandSub').textContent = [s.nom, s.ville && 'Ville ' + s.de].filter(Boolean).join(' · ');
    document.title = s.titre + (s.complet ? ' — ' + s.complet : '');
  }
  /** Application du téléphone encore vide : une seule page, « Relier ce téléphone ». */
  const vierge = () => !!PR.donnees.vide && PR.synchroRegles.estVide(PR.store.snapshot());

  // ----- Routage : #/module?param=valeur ---------------------------------
  function route() {
    // Code QR ouvert sur un téléphone : l'autorisation est retirée de l'adresse et de l'historique avant toute autre chose
    const lien = PR.synchro.lireLien(location.hash);
    if (lien) { history.replaceState(null, '', '#/synchronisation'); demarrage.then(() => PR.modules.synchronisation.accueillir(lien)); }
    dessiner();
    $('#content').focus({ preventScroll: true });
    window.scrollTo(0, 0);
    closeMenu();
  }

  function dessiner() {
    const vide = vierge();
    document.body.classList.toggle('appli-vide', vide);
    if (vide && !/^#\/synchronisation/.test(location.hash)) history.replaceState(null, '', '#/synchronisation');
    const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
    const item = MENU.find(m => m.id === (path || 'accueil')) || MENU.find(m => m.id === 'accueil');
    const params = new URLSearchParams(query || '');
    $$('#nav a').forEach(a => {
      if (a.dataset.id === item.id) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    const content = $('#content');
    // Une fenêtre de formulaire restée ouverte appartient à la page précédente : on la retire.
    $$('dialog.dialog').forEach(d => { if (d.open) d.close(); d.remove(); });
    content.innerHTML = '';
    try {
      if (disponible(item)) PR.modules[item.id].render(content, params);
      else renderAVenir(content, item);
      if (item.id !== 'annees') PR.modules.annees.bandeau(content);
    } catch (e) {
      console.error(e);
      content.innerHTML = `<div class="card"><h2>Erreur d'affichage</h2><p>${esc(e.message)}</p></div>`;
    }
    PR.ui.defilables(content);
    // Téléphone : l'onglet actif est amené à l'écran
    const onglet = $('.tabs [aria-current]', content);
    if (onglet) onglet.parentElement.scrollLeft = onglet.offsetLeft - onglet.parentElement.offsetLeft - 16;
  }

  // ----- Données reçues d'un autre appareil --------------------------------
  let dernierGeste = 0, demarrage = Promise.resolve();
  /** Une saisie est en cours : les données reçues attendent, pour ne pas redessiner la page sous les doigts. */
  function occupe() {
    if ($('dialog[open]') || PR.modules.donnees.apercuOuvert() || PR.modules.synchronisation.saisie()) return true;
    const a = document.activeElement;
    return !!a && a.matches('#content input, #content select, #content textarea') && Date.now() - dernierGeste < 15000;
  }
  /** Redessine la page affichée sans déplacer l'écran ni refermer ce qui était ouvert. */
  function rafraichir() {
    const y = window.scrollY, ouverts = $$('#content details').map(d => d.open), a = document.activeElement;
    const nom = a && a.matches('#content [name]') ? a.name : '', pos = nom && a.type === 'search' ? a.selectionStart : null;
    dessiner();
    const d = $$('#content details'); if (d.length === ouverts.length) d.forEach((x, i) => { x.open = ouverts[i]; });
    const champ = nom && $(`#content [name="${nom}"]`);
    if (champ) { champ.focus({ preventScroll: true }); if (pos !== null) champ.setSelectionRange(pos, pos); }
    window.scrollTo(0, y);
  }
  function rafraichirDesQuePossible() { if (occupe()) setTimeout(rafraichirDesQuePossible, 2000); else rafraichir(); }
  function surDonnees(recu) { identite(); rafraichirDesQuePossible(); if (recu) toast('Reçu : ' + recu); }

  function initSynchro() {
    ['input', 'keydown', 'pointerdown'].forEach(t => document.addEventListener(t, () => { dernierGeste = Date.now(); }, true));
    const passer = () => { if (!document.hidden) PR.synchro.synchroniser(true); };
    window.addEventListener('online', passer);
    // Écran rallumé : recevoir ; téléphone rangé juste après une saisie : envoyer tout de suite
    document.addEventListener('visibilitychange', () => { if (!document.hidden || PR.synchro.etat().phase === 'attente') PR.synchro.synchroniser(true); });
    setInterval(passer, 180000);
    // Application ouverte dans deux fenêtres : chacune relit ce que l'autre vient d'enregistrer
    window.addEventListener('storage', e => { if (e.key === PR.store.KEY && PR.store.relire()) { identite(); rafraichirDesQuePossible(); } });
    demarrage = PR.synchro.demarrer({ occupe, surDonnees, surEtat: PR.modules.synchronisation.surEtat }).catch(e => { console.error(e); toast('Synchronisation indisponible : ' + e.message); });
  }

  function renderAVenir(root, item) {
    root.innerHTML = `
      <div class="page-head"><div><h1>${esc(item.label)}</h1><p>Module prévu en version ${esc(item.version)}.</p></div></div>
      <div class="card placeholder"><div class="empty">Ce module est en cours de développement. Voir la feuille de route dans le MANIFESTE.</div></div>`;
  }

  // ----- Horloge ---------------------------------------------------------
  function tick() {
    const now = new Date();
    $('#clockTime').textContent = pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
    $('#clockDate').textContent = fmt.long.format(now);
  }

  // ----- Thème jour / nuit -------------------------------------------------
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    $('#themeToggle').textContent = theme === 'dark' ? '☀' : '☾';
    $('#themeToggle').setAttribute('aria-pressed', String(theme === 'dark'));
  }
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(saved || (prefersDark ? 'dark' : 'light'));
    $('#themeToggle').addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    });
  }

  // ----- Menu mobile -------------------------------------------------------
  function closeMenu() { $('#sidebar').classList.remove('open'); $('#menuToggle').setAttribute('aria-expanded', 'false'); }
  function initMenu() {
    $('#menuToggle').addEventListener('click', () => {
      const open = $('#sidebar').classList.toggle('open');
      $('#menuToggle').setAttribute('aria-expanded', String(open));
    });
  }

  // ----- Import / Export (barre du haut) -----------------------------------
  function initImportExport() {
    $('#btnExport').addEventListener('click', () => PR.modules.donnees.exporter());
    $('#btnImport').addEventListener('click', () => $('#fileImport').click());
    $('#fileImport').addEventListener('change', e => {
      if (e.target.files[0]) PR.modules.donnees.importer(e.target.files[0], route);
      e.target.value = '';
    });
  }

  // ----- Démarrage -------------------------------------------------------
  /** Copie plus ancienne que les données enregistrées sur cet appareil : elle n'ouvre rien et ne change rien. */
  function refuser() {
    initTheme(); tick(); setInterval(tick, 1000);
    ['#btnExport', '#btnImport', '#menuToggle'].forEach(s => { const b = $(s); if (b) b.hidden = true; });
    $('#content').innerHTML = `
      <div class="page-head"><div><h1>Cette copie de l'application est ancienne</h1><p>Version ${esc(VERSION)}</p></div></div>
      <div class="card" id="copieAncienne"><p>Vos données ont été enregistrées par une version plus récente. <strong>Rien n'a été modifié.</strong></p>
      <p>Fermez cette page, puis ouvrez la dernière version. Pour ne plus confondre, supprimez cette ancienne copie ou retirez son raccourci.</p></div>`;
  }

  function init() {
    try { PR.store.load(); } catch (e) { if (e.code !== 'recente') throw e; refuser(); return; }
    // Où se trouve cette copie : la page d'installation des mises à jour propose ce dossier
    if (location.protocol === 'file:' && !PR.donnees.demo) try { localStorage.setItem(PR.store.ADRESSE_KEY, location.href.split(/[?#]/)[0]); } catch (e) { /* stockage plein : l'adresse par défaut servira */ }
    $('#appVersion').textContent = 'v' + VERSION + (PR.donnees.demo ? ' · démonstration' : '');
    identite();
    buildNav();
    initTheme();
    initMenu();
    initImportExport();
    tick();
    setInterval(tick, 1000);
    window.addEventListener('hashchange', route);
    initSynchro();
    route();
  }

  PR.VERSION = VERSION;
  PR.app = { route, toast, rafraichir, occupe };
  document.addEventListener('DOMContentLoaded', init);
})(window.PR = window.PR || {});
