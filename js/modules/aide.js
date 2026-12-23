/*
 * Module Aide (v1.0)
 * Une réponse courte par sujet, à déplier. Le bouton « ? » du haut n'affiche d'abord que les sujets de la page où l'on se trouve.
 * Adresse : #/aide?page=seances | ?q=… | ?sujet=programmer
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, toast } = PR.ui;
  const A = PR.aide;

  const tel = () => !!PR.donnees.vide;
  const gras = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const action = s => (s.action === 'icone' ? (PR.lanceur.possible() ? '<button class="btn btn-primary btn-sm" data-icone>Créer l\'icône</button>' : '')
    : s.page && s.page !== 'accueil' ? `<a class="btn btn-sm" href="#/${esc(s.page)}">Ouvrir ${esc(PR.app.nomPage(s.page))}</a>` : '');
  const carte = (s, ouvert) => `<details class="card aide-sujet" id="aide-${esc(s.id)}"${ouvert ? ' open' : ''}><summary>${esc(s.titre)}</summary>
      <ol class="etapes-simples">${s.etapes.map(e => `<li>${gras(e)}</li>`).join('')}</ol>
      ${s.savoir ? `<p class="aide-savoir">${gras(s.savoir)}</p>` : ''}${action(s)}</details>`;
  const visibles = () => A.pour(tel()).filter(s => s.action !== 'icone' || PR.lanceur.possible());

  function render(root, params) {
    const page = params.get('page') || '', sujet = params.get('sujet') || '', nom = page && PR.app.nomPage(page);
    root.innerHTML = `
      <div class="page-head"><div><h1>Aide</h1><p>${nom ? `Pour la page « ${esc(nom)} »` : 'Choisissez un sujet, ou tapez un mot'}</p></div>
        <div class="head-actions">${nom ? '<a class="btn" href="#/aide">Voir toute l\'aide</a>' : ''}${location.protocol === 'file:' && !PR.donnees.demo ? '<a class="btn" href="../docs/Guide_utilisation.pdf" target="_blank" rel="noopener">Guide à imprimer (PDF)</a>' : ''}</div></div>
      <form class="card filters" id="fAide" role="search"><input type="search" name="q" value="${esc(params.get('q') || '')}" placeholder="Exemples : congé, imprimer, téléphone perdu…" aria-label="Chercher dans l'aide" autocomplete="off"></form>
      <div id="sujets" aria-live="polite"></div>`;
    const champ = $('[name=q]', root), zone = $('#sujets', root);
    const lister = () => {
      const permis = new Set(visibles().map(s => s.id)), q = champ.value.trim();
      if (q || nom) {
        const l = (q ? A.chercher(q, tel()) : A.pour(tel()).filter(s => s.page === page)).filter(s => permis.has(s.id));
        zone.innerHTML = l.length ? l.map(s => carte(s, l.length === 1)).join('')
          : `<div class="card"><div class="empty">Aucun sujet avec « ${esc(q)} ». Essayez un autre mot, ou <a href="#/aide">parcourez toute l'aide</a>.</div></div>`;
      } else zone.innerHTML = A.GROUPES.map(g => { const l = visibles().filter(s => s.groupe === g.titre); return l.length ? `<section class="aide-groupe"><h2>${esc(g.titre)}</h2>${l.map(s => carte(s, s.id === sujet)).join('')}</section>` : ''; }).join('');
      $$('[data-icone]', zone).forEach(b => b.addEventListener('click', creerIcone));
    };
    $('#fAide', root).addEventListener('submit', e => e.preventDefault());
    champ.addEventListener('input', () => { const q = champ.value.trim(); history.replaceState(null, '', '#/aide' + (q ? '?q=' + encodeURIComponent(q) : '')); lister(); });
    lister();
    const vise = sujet && $('#aide-' + CSS.escape(sujet), root); if (vise) setTimeout(() => vise.scrollIntoView({ block: 'center' }), 0);
  }

  function creerIcone() {
    PR.lanceur.creer(location.href.split(/[?#]/)[0], PR.referentiel.service(PR.store.snapshot()).titre)
      .then(fait => { if (fait) toast('Icône créée : un double-clic dessus ouvre l\'application'); }, e => toast('Icône non créée : ' + e.message));
  }

  PR.modules = PR.modules || {};
  PR.modules.aide = { render };
})(window.PR = window.PR || {});
