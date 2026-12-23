/*
 * Module Calendrier (v0.4)
 * Vues mois et semaine, navigation, aujourd'hui. Séances colorées par action,
 * jours fériés, vacances scolaires zone B (académie d'Aix-Marseille).
 * Clic sur un jour → nouvelle séance à cette date ; clic sur une séance → la modifier.
 * Adresse : #/calendrier?vue=mois|semaine&date=AAAA-MM-JJ
 */
(function (PR) {
  'use strict';
  const { $$, esc, isoDate, parseISO, fmt, heure, toast } = PR.ui;
  const C = PR.calendrier;
  const S = PR.seancesRegles;

  const JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  const dateValide = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !isNaN(Date.parse(d)) && isoDate(parseISO(d)) === d;
  const lien = (vue, date) => '#/calendrier?vue=' + vue + '&date=' + date;

  function render(root, params) {
    const today = isoDate(new Date());
    const vue = params.get('vue') === 'semaine' ? 'semaine' : 'mois';
    const db = PR.store.snapshot();
    // Sans date demandée : aujourd'hui, ou la rentrée si une autre année est affichée
    const date = dateValide(params.get('date')) ? params.get('date') : (PR.annees.anneeDe(today) === db.annee ? today : PR.annees.bornes(db.annee).debut);
    const refs = S.refsDe(db);
    const jours = C.joursVue(vue, date);
    const parJour = {};
    S.trier(db.seances.filter(s => s.date && s.date >= jours[0] && s.date <= jours[jours.length - 1]))
      .forEach(s => { (parJour[s.date] = parJour[s.date] || []).push(s); });
    const moisCourant = date.slice(0, 7);
    const titre = vue === 'mois'
      ? fmt.moisAnnee.format(parseISO(moisCourant + '-01'))
      : 'Semaine du ' + parseISO(jours[0]).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) + ' au ' + parseISO(jours[6]).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    const vacancesVues = Array.from(new Set(jours.map(j => C.vacances(j)).filter(Boolean)));
    const feriesVus = jours.map(j => C.ferie(j)).filter(Boolean).filter(f => vue === 'semaine' || f.date.startsWith(moisCourant));
    const nbSeances = jours.filter(j => vue === 'semaine' || j.startsWith(moisCourant)).reduce((n, j) => n + (parJour[j] || []).filter(s => s.statut !== 'annule').length, 0);

    const puce = (s, detail) => {
      const d = S.decrire(s, refs);
      const mod = refs.modules[s.moduleId];
      const eq = refs.equipes[s.equipeId];
      const agents = (s.agentIds || []).map(id => refs.agents[id] ? refs.agents[id].nom : id).join(', ');
      const titreP = [s.id + ' · ' + S.LIBELLES[s.statut], heure(s.heure) + ' — ' + (d.ecole ? d.ecole.nom : '?'), d.texteClasses, s.actionId + ' · ' + (mod ? mod.libelle : ''), eq ? eq.libelle + (agents ? ' : ' + agents : '') : ''].filter(Boolean).join('\n');
      return `<button type="button" class="cs cs-${esc(s.actionId.toLowerCase())} st-${esc(s.statut)}" data-seance="${esc(s.id)}" title="${esc(titreP)}">
        <span class="cs-h">${s.statut === 'realise' ? '✓ ' : ''}${esc(heure(s.heure))}</span> <span class="cs-t">${esc(d.ecole ? d.ecole.nom : '?')}</span>
        ${detail ? `<span class="cs-d">${esc(d.texteClasses)} · ${d.eleves} élèves</span><span class="cs-d">${esc(s.actionId)} · ${esc(mod ? mod.libelle : '')}</span><span class="cs-d">${esc(eq ? eq.libelle : 'Équipe ?')}${agents ? ' : ' + esc(agents) : ''}</span><span class="cs-d"><span class="statut statut-${esc(s.statut)}">${esc(S.LIBELLES[s.statut])}</span></span>` : ''}
      </button>`;
    };

    const cellule = (j, i) => {
      const dt = parseISO(j);
      const f = C.ferie(j), v = C.vacances(j);
      const cls = ['cj'];
      if (vue === 'mois' && !j.startsWith(moisCourant)) cls.push('out');
      if (C.estWeekEnd(j)) cls.push('we');
      if (j === today) cls.push('today');
      if (f) cls.push('ferie');
      if (v) cls.push('vac');
      // Libellé des vacances : premier jour, lundi de chaque ligne, ou 1er du mois
      const libVac = v && (j === v.debut || i % 7 === 0 || dt.getDate() === 1) ? `<span class="cj-vac">${esc(v.libelle)}</span>` : '';
      const libJour = vue === 'semaine' ? `${esc(JOURS[i])} <b>${dt.getDate()}</b> ${esc(fmt.moisCourt.format(dt))}` : `<b>${dt.getDate()}</b>`;
      return `<div class="${cls.join(' ')}" data-jour="${j}">
        <button type="button" class="cj-num" data-creer="${j}" aria-label="${vue === 'semaine' ? esc(JOURS[i] + ' ' + dt.getDate() + ' ' + fmt.moisCourt.format(dt)) + ' : ' : ''}${esc(fmt.long.format(dt))}${f ? ' (férié : ' + esc(f.libelle) + ')' : ''}${v ? ' (' + esc(v.libelle) + ')' : ''} — nouvelle séance">${libJour}</button>
        ${f ? `<span class="cj-ferie">${esc(f.libelle)}</span>` : ''}${libVac}
        <div class="cj-seances">${(parJour[j] || []).map(s => puce(s, vue === 'semaine')).join('')}</div>
      </div>`;
    };

    root.innerHTML = `
      <div class="page-head">
        <div><h1>Calendrier</h1><p class="cal-titre-page">${esc(titre)} · ${nbSeances} séance${nbSeances > 1 ? 's' : ''}${vacancesVues.length ? ' · ' + esc(vacancesVues.map(v => v.libelle).join(', ')) : ''}${feriesVus.length ? ' · férié : ' + esc(feriesVus.map(f => f.libelle).join(', ')) : ''}</p></div>
        <div class="head-actions">
          <a class="btn" href="${lien(vue, C.decaler(vue, date, -1))}" aria-label="${vue === 'mois' ? 'Mois' : 'Semaine'} précédent${vue === 'mois' ? '' : 'e'}">‹</a>
          <a class="btn" href="${lien(vue, today)}">Aujourd'hui</a>
          <a class="btn" href="${lien(vue, C.decaler(vue, date, 1))}" aria-label="${vue === 'mois' ? 'Mois' : 'Semaine'} suivant${vue === 'mois' ? '' : 'e'}">›</a>
          <div class="segmente" role="group" aria-label="Vue">
            <a class="btn" href="${lien('mois', date)}"${vue === 'mois' ? ' aria-current="page"' : ''}>Mois</a>
            <a class="btn" href="${lien('semaine', date)}"${vue === 'semaine' ? ' aria-current="page"' : ''}>Semaine</a>
          </div>
        </div>
      </div>
      <div class="legende">
        <span class="leg leg-pm01">PM01 sécurité routière</span><span class="leg leg-pm02">PM02 donner l'alerte</span>
        <span class="leg leg-vac">Vacances scolaires (zone B)</span><span class="leg leg-ferie">Jour férié</span>
        <span class="leg">✓ réalisée</span><span class="leg leg-annule">annulée</span>
      </div>
      <div class="card calendrier cal-${vue}">
        ${JOURS.map((d, i) => `<div class="cj-dow${i > 4 ? ' we' : ''}">${esc(vue === 'mois' ? d.slice(0, 3) + '.' : d)}</div>`).join('')}
        ${jours.map(cellule).join('')}
      </div>
      <p class="muted small">Cliquer sur un jour pour programmer une séance à cette date, sur une séance pour la modifier. Vacances : académie d'Aix-Marseille (source data.education.gouv.fr).</p>`;

    const rafraichir = () => render(root, params);
    $$('[data-seance]', root).forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      PR.modules.seances.ouvrir(PR.store.get('seances', b.dataset.seance), null, rafraichir);
    }));
    $$('.cj', root).forEach(c => c.addEventListener('click', e => {
      if (e.target.closest('[data-seance]')) return;
      creer(c.dataset.jour, rafraichir);
    }));
  }

  function creer(j, apres) {
    if (C.estWeekEnd(j)) { toast('Pas de séance le week-end.'); return; }
    const f = C.ferie(j);
    if (f) { toast('Jour férié : ' + f.libelle + '.'); return; }
    PR.modules.seances.ouvrir(null, { date: j }, apres);
  }

  PR.modules = PR.modules || {};
  PR.modules.calendrier = { render };
})(window.PR = window.PR || {});
