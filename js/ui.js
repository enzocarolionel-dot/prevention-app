/*
 * Outils d'interface partagés par tous les modules.
 * Toute donnée insérée dans du HTML passe par esc().
 */
(function (PR) {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const isoDate = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  /** Dates en français ; le premier jour du mois s'écrit « 1er ». */
  const format = o => { const f = new Intl.DateTimeFormat('fr-FR', o); return { format: d => f.format(d).replace(/(^|\s)1(?=\s[^\d\s])/, (m, avant) => avant + '1er') }; };
  const fmt = {
    long: format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    court: format({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
    jour: format({ day: 'numeric', month: 'long', year: 'numeric' }),
    jourMois: format({ day: 'numeric', month: 'long' }),
    moisCourt: format({ month: 'short' }),
    moisAnnee: format({ month: 'long', year: 'numeric' })
  };
  const heure = h => (h ? h.replace(':', 'h') : '');

  const nombre = n => Number(n).toLocaleString('fr-FR');
  const pluriel = (n, mot, fin) => nombre(n) + ' ' + mot + (n > 1 ? fin || 's' : '');
  /** Tant que tout n'est pas fait, l'arrondi ne donne jamais « 100 % ». */
  const pourcent = x => (x < 1 ? Math.min(99, Math.round(100 * x)) : 100) + '\u00a0%';

  // Reste affiché plus longtemps si le message est long (environ 15 caractères lus par seconde)
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), Math.max(2600, Math.min(15000, msg.length * 65)));
  }

  // Liens téléphone / e-mail sûrs
  const telLink = t => t ? `<a href="tel:${esc(t.replace(/\s/g, ''))}">${esc(t)}</a>` : '<span class="muted">—</span>';
  const mailLink = m => m ? `<a href="mailto:${esc(m)}">${esc(m)}</a>` : '<span class="muted">—</span>';

  /**
   * Fenêtre de formulaire.
   * opts = { titre, html (champs), valider: FormData → {ok, erreurs}, libelleOk, libelleFermer, large (fenêtre élargie),
   *          sansFocus (ne pas ouvrir le clavier du téléphone), surFermeture (appelée après fermeture, enregistrement ou abandon) }
   * Les erreurs s'affichent sous les champs portant data-err="cle".
   */
  function formDialog(opts) {
    const dlg = document.createElement('dialog');
    dlg.className = 'dialog' + (opts.large ? ' dialog-large' : '');
    dlg.innerHTML = `
      <form method="dialog" novalidate>
        <header class="dialog-head"><h2>${esc(opts.titre)}</h2>
          <button type="button" class="icon-btn-plain" data-close aria-label="Fermer">✕</button></header>
        <div class="dialog-body">${opts.html}</div>
        <footer class="dialog-foot">
          <button type="button" class="btn" data-close>${esc(opts.libelleFermer || 'Annuler')}</button>
          <button type="submit" class="btn btn-primary">${esc(opts.libelleOk || 'Enregistrer')}</button>
        </footer>
      </form>`;
    document.body.appendChild(dlg);
    const form = $('form', dlg);
    const close = () => { dlg.close(); dlg.remove(); if (opts.surFermeture) opts.surFermeture(); };
    $$('[data-close]', dlg).forEach(b => b.addEventListener('click', close));
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
    form.addEventListener('submit', e => {
      e.preventDefault();
      $$('[data-err]', dlg).forEach(el => { el.textContent = ''; });
      $$('.invalid', dlg).forEach(el => { el.classList.remove('invalid'); el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); });
      const res = opts.valider(new FormData(form), form);
      if (res && res.ok) { close(); return; }
      const errs = (res && res.erreurs) || {}; let seule = null; // erreur sans champ à côté (liste vide)
      Object.keys(errs).forEach(k => {
        const el = $(`[data-err="${k}"]`, dlg);
        if (el) { el.textContent = errs[k]; const f = el.parentElement.querySelector('input,select,textarea'); if (f) { f.classList.add('invalid'); el.id = el.id || 'err-' + k; f.setAttribute('aria-invalid', 'true'); f.setAttribute('aria-describedby', el.id); } else seule = seule || el; }
      });
      if (seule) seule.tabIndex = -1;
      const first = $('.invalid', dlg) || seule; if (first) first.focus();
    });
    dlg.showModal();
    const firstInput = $('input:not([type=hidden]),select,textarea', dlg);
    if (firstInput && !opts.sansFocus) firstInput.focus();
    return dlg;
  }

  function confirmer(message) { return window.confirm(message); }

  // ----- Choisir des fichiers -------------------------------------------------------------------------------------------
  /**
   * Bouton d'import. Le vrai champ du navigateur le recouvre, invisible : le doigt le touche directement. Un champ caché, actionné par
   * un script, n'ouvre rien dans certains navigateurs de téléphone.
   */
  const boutonFichier = (id, libelle, attributs = '', classe = 'btn-primary') =>
    `<span class="btn ${classe} btn-fichier" id="${id}"><span aria-hidden="true">⭳ ${esc(libelle)}</span><input type="file" ${attributs} aria-label="${esc(libelle)}" title="${esc(libelle)}"></span>`;
  const ATTENTE = 3000;
  let choix = null, alerte = null, guet = false;
  /**
   * Appelle fn avec les fichiers choisis ; quoi qu'il arrive, l'utilisateur a une réponse. Sur un téléphone, la liste des fichiers passe
   * devant l'application : si l'application reste devant, rien ne s'est ouvert.
   */
  function surFichiers(bouton, fn) {
    const champ = $('input', bouton);
    if (!guet) { guet = true; const noter = () => { if (choix) choix.ouverte = true; }; window.addEventListener('blur', noter); document.addEventListener('visibilitychange', noter); }
    champ.addEventListener('click', () => {
      if (choix && choix.veille && choix.champ === champ) return; // doigt impatient : la première attente continue
      const c = choix = { champ, ouverte: PR.synchro.appareil() !== 'téléphone' }; // champ gardé ici : il reçoit la réponse même si la page est redessinée
      c.veille = setTimeout(() => { c.veille = 0; if (choix === c && !c.ouverte) rienOuvert(); }, ATTENTE);
    });
    /** Le navigateur a répondu. Rend faux s'il l'a fait sans avoir rien montré. */
    const repondu = () => { const c = choix; choix = null; if (alerte) $('[data-close]', alerte).click(); return !c || c.ouverte; };
    champ.addEventListener('cancel', () => { if (repondu()) toast('Aucun fichier choisi'); else rienOuvert(); });
    champ.addEventListener('change', async () => {
      const l = Array.from(champ.files);
      repondu(); champ.value = '';
      if (!l.length) { toast('Aucun fichier choisi'); return; }
      try { await fn(l); } catch (e) { console.error(e); toast('Import impossible : ' + e.message); }
    });
  }
  /** Téléphone : la liste des fichiers ne s'est pas ouverte. Dit pourquoi et propose Chrome, pour lequel l'application est faite. */
  function rienOuvert() {
    if (alerte || $('dialog[open]')) return;
    const i = PR.installation, nom = i ? i.navigateur() : '', passer = !!i && i.passable();
    alerte = formDialog({
      titre: 'La liste de vos fichiers ne s\'ouvre pas ?', sansFocus: true, libelleFermer: 'Fermer', libelleOk: passer ? 'Passer dans Chrome' : 'D\'accord',
      html: `<div class="full" id="rienOuvert"><p>${passer && nom && nom !== 'Chrome' ? `L'application est ouverte dans <b>${esc(nom)}</b>, qui ne laisse pas toujours choisir un fichier. Elle est faite pour Chrome.`
    : 'Le navigateur n\'a pas répondu. Fermez complètement l\'application, rouvrez-la et réessayez.' + (passer ? ' Si rien ne change, passez-la dans Chrome.' : '')}</p>
        ${passer ? '<p>Vos données vous suivent, et l\'ordinateur n\'est pas nécessaire.</p>' : ''}</div>`,
      valider() { if (passer) PR.modules.synchronisation.versChrome(); return { ok: true }; }, surFermeture() { alerte = null; }
    });
  }

  /**
   * Filtres d'une page : seul le résultat est redessiné, par afficher(paramètres). Le formulaire reste en place, pour qu'une date puisse
   * être tapée en entier au clavier. adresse(FormData) → « #/… », enregistrée sans recharger. Champ de date vidé ou incomplet : la dernière
   * date complète reste utilisée.
   */
  function surFiltres(form, adresse, afficher) {
    const dates = {}, retenir = () => $$('input[type=date]', form).forEach(i => { if (i.value) dates[i.name] = i.value; });
    retenir();
    form.addEventListener('submit', e => e.preventDefault());
    form.addEventListener('change', () => {
      retenir();
      const fd = new FormData(form); Object.keys(dates).forEach(k => fd.set(k, dates[k]));
      const hash = adresse(fd);
      history.replaceState(null, '', hash); afficher(new URLSearchParams(hash.split('?')[1] || ''));
    });
  }

  /** Tableaux plus larges que l'écran : on doit pouvoir les faire défiler sans souris ni doigt. */
  function defilables(root) {
    $$('.pa-defile, .pa-partie, .table-wrap, .planning-wrap, .imprimable', root).forEach(el => {
      if (el.scrollWidth <= el.clientWidth + 1 || $('a[href], button, input, select', el)) return;
      const t = $('h2, h3, caption', el) || $('h1', root);
      el.tabIndex = 0; el.setAttribute('role', 'region'); el.setAttribute('aria-label', (t ? t.textContent.trim() : 'Tableau') + ', à faire défiler');
    });
  }

  /** Copie un texte et l'annonce ; en cas de refus du navigateur, l'affiche pour le recopier. */
  function copier(texte, message) {
    const secours = () => {
      const t = document.createElement('textarea');
      t.value = texte; t.className = 'sr-only'; document.body.appendChild(t); t.select();
      const ok = document.execCommand('copy'); t.remove();
      toast(ok ? message : 'Copie impossible : ' + texte);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texte).then(() => toast(message), secours);
    else secours();
  }

  PR.ui = { $, $$, esc, pad, isoDate, parseISO, fmt, heure, nombre, pluriel, pourcent, toast, telLink, mailLink, formDialog, confirmer, boutonFichier, surFichiers, surFiltres, defilables, copier };
})(window.PR = window.PR || {});
