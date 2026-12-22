/*
 * Graphiques en HTML, sans dépendance : écran clair ou sombre, téléphone, impression.
 * colonnes(), barres() et piste() retournent du HTML ; activer(racine) fixe ensuite les longueurs et les infobulles, car la règle
 * de sécurité de l'application interdit les styles écrits dans le HTML.
 * Foncé : réalisé. Clair : à venir. Teintes contrôlées (contraste, daltonisme) sur fond clair, fond sombre et papier.
 * Les valeurs sont toujours écrites à côté ou dans un tableau : ni la couleur ni le survol ne sont nécessaires pour les lire.
 */
(function (PR) {
  'use strict';
  const { $$, esc, pluriel } = PR.ui;

  /** Haut de l'axe et graduations, en nombres entiers « ronds ». */
  function echelle(max) {
    const pas = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(p => max / p <= 4) || Math.ceil(max / 4), haut = Math.max(1, Math.ceil(max / pas)) * pas;
    return { haut, graduations: Array.from({ length: haut / pas + 1 }, (_, i) => i * pas) };
  }

  /** Barre horizontale : part réalisée puis part à venir, à l'échelle de max. */
  function piste(fait, aVenir, max) {
    const l = n => 100 * n / Math.max(1, max), s = (n, c, bout) => (n ? `<span class="${c}${bout ? ' gr-bout' : ''}" data-l="${l(n)}"></span>` : '');
    return `<span class="gr-piste" aria-hidden="true">${s(fait, 'gr-fait', !aVenir)}${s(aVenir, 'gr-prevu', true)}</span>`;
  }

  /** Colonnes par mois. items = [{ libelle, court, fait, aVenir, bulle: [lignes] }] */
  function colonnes(items) {
    const { haut, graduations } = echelle(Math.max(1, ...items.map(i => i.fait + i.aVenir))), h = n => 100 * n / haut;
    const s = (n, c, bout) => (n ? `<span class="${c}${bout ? ' gr-bout' : ''}" data-h="${h(n)}"></span>` : '');
    return `<div class="gr-colonnes">
      <div class="gr-axe" aria-hidden="true">${graduations.map(g => `<span data-b="${h(g)}">${g}</span>`).join('')}</div>
      <div class="gr-plan"><div class="gr-lignes" aria-hidden="true">${graduations.map(g => `<i data-b="${h(g)}"></i>`).join('')}</div>
        <ol>${items.map(i => `<li tabindex="0" data-bulle="${esc([i.libelle].concat(i.bulle).join('\n'))}"><span class="sr-only">${esc(i.libelle + ' : ' + i.bulle.join(', '))}</span>
          <span class="gr-pile" aria-hidden="true">${s(i.fait, 'gr-fait', !i.aVenir)}${s(i.aVenir, 'gr-prevu', true)}${i.fait + i.aVenir ? `<b>${i.fait + i.aVenir}</b>` : ''}</span><span class="gr-nom" aria-hidden="true">${esc(i.court)}</span></li>`).join('')}</ol></div>
    </div>`;
  }

  /** Barres horizontales. items = [{ libelle, sous, fait, aVenir, chiffre, bulle: [lignes] }] */
  function barres(items) {
    const max = Math.max(1, ...items.map(i => i.fait + i.aVenir));
    return `<ul class="gr-barres">${items.map(i => `<li tabindex="0" data-bulle="${esc([i.libelle].concat(i.bulle).join('\n'))}"><span class="gr-etiquette">${esc(i.libelle)}${i.sous ? ` <small>${esc(i.sous)}</small>` : ''}</span>${piste(i.fait, i.aVenir, max)}<span class="gr-chiffre">${esc(i.chiffre)}</span></li>`).join('')}</ul>`;
  }

  const legende = '<p class="gr-legende"><span><i class="gr-fait"></i>Réalisées</span><span><i class="gr-prevu"></i>À venir</span></p>';

  /** Lignes de l'infobulle, à partir des totaux de PR.stats. */
  const detail = (x, mot) => [pluriel(x.programmees, mot || 'intervention') + ' programmée' + (x.programmees > 1 ? 's' : ''), pluriel(x.realisees, 'réalisée') + ', ' + x.aVenir + ' à venir']
    .concat(x.attente ? [x.attente + ' en attente'] : [], pluriel(x.elevesSensibilises, 'élève') + ' sensibilisé' + (x.elevesSensibilises > 1 ? 's' : ''));

  /** Interventions par mois (parMois de PR.stats.analyser). */
  const parMois = liste => legende + colonnes(liste.map(x => ({ libelle: x.libelle, court: x.court, fait: x.realisees, aVenir: x.aVenir, bulle: detail(x) })));

  /** À appeler une fois le HTML en place. */
  function activer(racine) {
    [['l', 'width'], ['h', 'height'], ['b', 'bottom']].forEach(([cle, propriete]) => $$('[data-' + cle + ']', racine).forEach(e => { e.style[propriete] = e.dataset[cle] + '%'; }));
    const marques = $$('[data-bulle]', racine);
    if (!marques.length) return;
    const bulle = document.createElement('div');
    bulle.className = 'gr-bulle no-print'; bulle.hidden = true; bulle.setAttribute('aria-hidden', 'true'); // même texte que les chiffres affichés
    racine.appendChild(bulle);
    const cacher = () => { bulle.hidden = true; };
    const montrer = e => {
      const [titre, ...lignes] = e.dataset.bulle.split('\n');
      bulle.textContent = ''; [['b', titre]].concat(lignes.map(t => ['span', t])).forEach(([balise, t]) => { const x = document.createElement(balise); x.textContent = t; bulle.appendChild(x); });
      bulle.hidden = false;
      const m = (e.querySelector('.gr-pile > b') || e.querySelector('.gr-bout') || e.querySelector('.gr-piste') || e).getBoundingClientRect(), // au-dessus du total, pour ne pas le cacher
        b = bulle.getBoundingClientRect(), large = document.documentElement.clientWidth;
      bulle.style.left = Math.max(8, Math.min(large - b.width - 8, m.left + m.width / 2 - b.width / 2)) + 'px';
      bulle.style.top = (m.top - b.height - 10 > 72 ? m.top - b.height - 10 : m.bottom + 10) + 'px'; // sous la barre du haut
    };
    marques.forEach(e => {
      e.addEventListener('pointerenter', () => montrer(e)); e.addEventListener('focus', () => montrer(e));
      e.addEventListener('pointerleave', cacher); e.addEventListener('blur', cacher);
    });
  }

  PR.graphiques = { echelle, piste, colonnes, barres, legende, detail, parMois, activer };
})(window.PR = window.PR || {});
