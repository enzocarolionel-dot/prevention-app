/*
 * Module Suivi des données (v0.4)
 * - Recensement : classes inscrites par action et leur état
 * - À relancer : séances à planifier, reportées, passées encore « à venir » (à clôturer)
 * - Feuille de route imprimable A4 paysage (séances à venir, R7)
 * - Bilan imprimable des séances réalisées (R3, R7)
 * Adresse : #/suivi?vue=recensement|relances|feuille|bilan&debut=…&fin=…&equipe=…
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, isoDate, parseISO, fmt, heure, pluriel, toast, telLink, mailLink, surFiltres } = PR.ui;
  const S = PR.seancesRegles;
  const C = PR.calendrier;

  const VUES = [['recensement', 'Recensement'], ['relances', 'À relancer'], ['feuille', 'Feuille de route'], ['bilan', 'Bilan']];
  const dateValide = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && isoDate(parseISO(d)) === d;
  const tagAction = id => `<span class="tag tag-${esc(String(id).toLowerCase())}">${esc(id)}</span>`;
  const dateLongue = d => fmt.jour.format(parseISO(d));
  const entier = t => esc(t).replace(/ /g, '\u00a0'); // un numéro de téléphone ne se coupe pas en fin de ligne

  function onglets(actif, nb) {
    return `<nav class="tabs" aria-label="Vues du suivi">${VUES.map(([id, l]) => `<a href="#/suivi?vue=${id}"${id === actif ? ' aria-current="page"' : ''}>${esc(l)}${id === 'relances' && nb ? ` <span class="pastille">${nb}</span>` : ''}</a>`).join('')}</nav>`;
  }

  function render(root, params) {
    const vue = VUES.some(v => v[0] === params.get('vue')) ? params.get('vue') : 'recensement';
    const db = PR.store.snapshot();
    const today = isoDate(new Date());
    const rel = S.aRelancer(db, today);
    const nbRel = rel.aPlanifier.length + rel.reportees.length + rel.aCloturer.length;
    const ctx = { db, today, refs: S.refsDe(db), params, root, rel };
    const corps = { recensement, relances, feuille, bilan }[vue](ctx);
    root.innerHTML = `
      <div class="page-head no-print">
        <div><h1>Suivi des données</h1><p>Année scolaire ${esc(db.annee)} · recensement, relances, feuille de route et bilan imprimables</p></div>
      </div>
      ${onglets(vue, nbRel)}
      ${corps}`;
    $$('[data-statut]', root).forEach(b => b.addEventListener('click', () => PR.modules.seances.changerStatut(b.dataset.id, b.dataset.statut, () => render(root, params))));
    $$('[data-ouvrir]', root).forEach(b => b.addEventListener('click', () => PR.modules.seances.ouvrir(PR.store.get('seances', b.dataset.ouvrir), null, () => render(root, params))));
    const imp = $('#imprimer', root);
    if (imp) imp.addEventListener('click', () => window.print());
    const per = $('#fPeriode', root);
    if (per) surFiltres(per, fd => {
      const q = new URLSearchParams({ vue });
      ['debut', 'fin', 'equipe'].forEach(k => { if (fd.get(k)) q.set(k, fd.get(k)); });
      return '#/suivi?' + q;
    }, q => {
      const page = document.createElement('div'); page.innerHTML = { feuille, bilan }[vue](Object.assign({}, ctx, { params: q }));
      $('.imprimable', root).replaceWith($('.imprimable', page));
    });
    const suite = $('#jusquaFin', root);
    if (suite) suite.addEventListener('click', () => {
      const { debut, fin, equipe } = per.elements, liste = S.feuilleDeRoute(db, debut.value || today, '9999-12-31', equipe.value);
      if (!liste.length || liste.at(-1).date <= fin.value) return toast(liste.length ? 'La dernière séance est déjà affichée.' : 'Aucune séance à venir après cette date.');
      fin.value = liste.at(-1).date; per.dispatchEvent(new Event('change'));
      toast(pluriel(liste.length, 'séance') + ', jusqu\'au ' + dateLongue(fin.value));
    });
  }

  // ===================================================================== RECENSEMENT
  function recensement({ db, refs }) {
    const rec = S.recensement(db);
    const carte = a => {
      const t = rec.parAction[a.id];
      return `<div class="card">
        <h2>${tagAction(a.id)} ${esc(a.libelle)}</h2>
        <div class="mini-kpis kpis-6">
          <div><b>${t.classes}</b><span>classes inscrites</span></div>
          <div><b>${t.eleves}</b><span>élèves</span></div>
          <div><b>${t.a_venir}</b><span>planifiées</span></div>
          <div><b>${t.realise}</b><span>réalisées</span></div>
          <div class="${t.a_planifier + t.reporte ? 'warn' : ''}"><b>${t.a_planifier + t.reporte}</b><span>à planifier / reportées</span></div>
          <div><b>${t.annule}</b><span>annulées</span></div>
        </div>
      </div>`;
    };
    const etat = (l, a) => {
      const e = l.etats[a.id];
      if (!e) return '<span class="muted">—</span>';
      return `<a class="statut statut-${esc(e.etat)}" href="#/seances?id=${encodeURIComponent(e.seance.id)}" title="Séance ${esc(e.seance.id)}${e.seance.date ? ' du ' + esc(fmt.court.format(parseISO(e.seance.date))) : ''}">${esc(S.ETATS[e.etat])}</a>`;
    };
    const lignes = rec.lignes.slice().sort((x, y) => {
      const ex = refs.ecoles[x.classe.ecoleId], ey = refs.ecoles[y.classe.ecoleId];
      return (ex ? ex.nom : '').localeCompare(ey ? ey.nom : '', 'fr') || x.classe.niveau.localeCompare(y.classe.niveau);
    });
    const elevesUniques = db.classes.reduce((n, c) => n + (Number(c.eleves) || 0), 0);
    return `
      <section class="grid two-cols-even">${db.actions.map(carte).join('')}</section>
      <p class="count mt">${rec.lignes.length} classes recensées · ${elevesUniques} élèves (une classe inscrite aux deux actions n'est comptée qu'une fois)${rec.sansSeance ? ` · <b class="alerte-txt">${rec.sansSeance} classe${rec.sansSeance > 1 ? 's' : ''} sans séance</b>` : ''}</p>
      <div class="card table-wrap"><table class="table table-recensement">
        <thead><tr><th>École</th><th>Classe</th><th>Enseignant(e)</th><th class="num">Élèves</th>${db.actions.map(a => `<th>${esc(a.id)}</th>`).join('')}<th><span class="sr-only">Gestion</span></th></tr></thead>
        <tbody>${lignes.map(l => {
          const e = refs.ecoles[l.classe.ecoleId];
          return `<tr${l.sansSeance ? ' class="sans-seance"' : ''}>
            <td data-label="École">${e ? `<a href="#/ecoles?id=${encodeURIComponent(e.id)}">${esc(e.nom)}</a>` : '—'}</td>
            <td data-label="Classe"><b>${esc(l.classe.niveau)}</b></td>
            <td data-label="Enseignant(e)">${esc(l.classe.enseignant.civilite + ' ' + l.classe.enseignant.nom)}</td>
            <td data-label="Élèves" class="num">${esc(l.classe.eleves)}</td>
            ${db.actions.map(a => `<td data-label="${esc(a.id)}">${etat(l, a)}</td>`).join('')}
            <td class="row-actions">${l.sansSeance ? `<span class="badge badge-off">Sans séance</span> ` : ''}${e && db.actions.some(a => !l.etats[a.id] || l.etats[a.id].etat === 'annule') ? `<a class="btn btn-sm" href="#/seances?nouveau=1&ecole=${encodeURIComponent(e.id)}">Programmer</a>` : ''}</td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>`;
  }

  // ===================================================================== RELANCES
  function relances({ rel, refs }) {
    const bloc = (titre, aide, liste, rapides) => `
      <section class="card mt">
        <h2>${esc(titre)} <span class="muted small">${liste.length}</span></h2>
        <p class="muted small">${esc(aide)}</p>
        ${liste.length ? `<ul class="list relances">${liste.map(s => {
          const d = S.decrire(s, refs);
          const mod = refs.modules[s.moduleId];
          const ens = d.classes.map(c => `${esc(c.enseignant.civilite + ' ' + c.enseignant.nom)} ${telLink(c.enseignant.telephone)} ${c.enseignant.email ? mailLink(c.enseignant.email) : ''}`).join('<br>');
          return `<li class="relance">
            <div><b>${s.date ? esc(fmt.court.format(parseISO(s.date))) + ' · ' + esc(heure(s.heure)) : 'Date à fixer'}</b> <span class="muted small">${esc(s.id)}</span>
              <div>${d.ecole ? `<a href="#/ecoles?id=${encodeURIComponent(d.ecole.id)}">${esc(d.ecole.nom)}</a>` : '—'} · ${esc(d.texteClasses)} · ${tagAction(s.actionId)} ${esc(mod ? mod.libelle : '')}</div>
              ${s.note ? `<div class="muted small">${esc(s.note)}</div>` : ''}</div>
            <div class="small contact">${ens}</div>
            <div class="row-actions">
              <button class="btn btn-sm" data-ouvrir="${esc(s.id)}">${s.date ? 'Modifier' : 'Planifier'}</button>
              ${rapides.map(st => `<button class="btn btn-sm st-btn st-btn-${st}" data-id="${esc(s.id)}" data-statut="${st}">${esc({ realise: '✓ Réalisé', reporte: '↻ Reporté', annule: '✕ Annulé' }[st])}</button>`).join('')}
            </div>
          </li>`;
        }).join('')}</ul>` : '<div class="empty">Rien à signaler.</div>'}
      </section>`;
    return bloc('À clôturer', 'Séances passées encore « à venir » : indiquer si elles ont été réalisées, reportées ou annulées.', rel.aCloturer, ['realise', 'reporte', 'annule'])
      + bloc('À planifier', 'Séances sans date : recontacter l\'enseignant(e) pour fixer une date.', rel.aPlanifier, ['annule'])
      + bloc('Reportées', 'Séances reportées : fixer une nouvelle date (Modifier).', rel.reportees, ['annule']);
  }

  // ===================================================================== FEUILLE DE ROUTE
  function feuille({ db, today, refs, params }) {
    const debut = dateValide(params.get('debut')) ? params.get('debut') : (PR.annees.anneeDe(today) === db.annee ? today : PR.annees.bornes(db.annee).debut);
    const fin = dateValide(params.get('fin')) ? params.get('fin') : C.ajouterJours(debut, 27);
    const equipeId = db.equipes.some(e => e.id === params.get('equipe')) ? params.get('equipe') : '';
    const liste = S.feuilleDeRoute(db, debut, fin, equipeId);
    const eq = db.equipes.find(e => e.id === equipeId);
    return `
      ${filtrePeriode(db, debut, fin, equipeId, true)}
      <div class="imprimable">
        <div class="print-head">
          <div><b>${esc(PR.referentiel.service(db).complet)}</b> · ${esc(PR.referentiel.service(db).titre)}</div>
          <h2>Feuille de route — du ${esc(dateLongue(debut))} au ${esc(dateLongue(fin))}${eq ? ' · ' + esc(eq.libelle) : ''}</h2>
          <div class="muted small">${liste.length} séance${liste.length > 1 ? 's' : ''} à venir · ${liste.reduce((n, s) => n + S.decrire(s, refs).eleves, 0)} élèves · éditée le ${esc(new Date().toLocaleDateString('fr-FR'))}</div>
        </div>
        ${liste.length ? `<table class="table table-print">
          <thead><tr><th>Date</th><th>Heure</th><th>École · adresse</th><th>Classe(s) · enseignant(e)</th><th class="num">Élèves</th><th>Module</th><th>Équipe · agents</th><th>Observations</th></tr></thead>
          <tbody>${liste.map(s => {
            const d = S.decrire(s, refs);
            const mod = refs.modules[s.moduleId];
            const e = refs.equipes[s.equipeId];
            return `<tr>
              <td data-label="Date"><b>${esc(fmt.court.format(parseISO(s.date)))}</b></td>
              <td data-label="Heure">${esc(heure(s.heure))}</td>
              <td data-label="École"><b>${esc(d.ecole ? d.ecole.nom : '—')}</b><div class="small">${d.ecole ? esc(d.ecole.adresse) + (d.ecole.telephone ? ' · ' + entier(d.ecole.telephone) : '') : ''}</div></td>
              <td data-label="Classe(s)">${d.classes.map(c => `${esc(c.niveau)} · ${esc(c.enseignant.civilite + ' ' + c.enseignant.nom)}${c.enseignant.telephone ? ' · ' + entier(c.enseignant.telephone) : ''}`).join('<br>')}</td>
              <td data-label="Élèves" class="num">${esc(d.eleves)}</td>
              <td data-label="Module">${esc(s.actionId)} · ${esc(mod ? mod.libelle : '')}</td>
              <td data-label="Agents">${esc(e ? e.libelle : '—')}<div class="small">${esc((s.agentIds || []).map(id => refs.agents[id] ? refs.agents[id].nom : id).join(', '))}</div></td>
              <td data-label="Observations" class="obs">${esc(s.note)}</td>
            </tr>`;
          }).join('')}</tbody></table>` : '<div class="empty">Aucune séance à venir sur cette période.</div>'}
      </div>`;
  }

  // ===================================================================== BILAN
  function bilan({ db, refs, params }) {
    const as = PR.annees.bornes(db.annee);
    const debut = dateValide(params.get('debut')) ? params.get('debut') : as.debut;
    const fin = dateValide(params.get('fin')) ? params.get('fin') : as.fin;
    const b = S.bilan(db, debut, fin);
    return `
      ${filtrePeriode(db, debut, fin, '', false)}
      <p class="small no-print">Liste des séances réalisées. Pour les chiffres et le document à remettre : <a href="#/statistiques">Statistiques</a> et <a href="#/editions?doc=bilan">Bilan de l'année</a>.</p>
      <div class="imprimable">
        <div class="print-head">
          <div><b>${esc(PR.referentiel.service(db).complet)}</b> · ${esc(PR.referentiel.service(db).titre)}</div>
          <h2>Bilan des séances réalisées — du ${esc(dateLongue(debut))} au ${esc(dateLongue(fin))}</h2>
        </div>
        <div class="mini-kpis bilan-kpis">
          <div><b>${b.liste.length}</b><span>séance${b.liste.length > 1 ? 's' : ''} réalisée${b.liste.length > 1 ? 's' : ''}</span></div>
          <div><b>${b.eleves}</b><span>élèves sensibilisés</span></div>
          ${db.actions.map(a => { const t = b.parAction[a.id] || { seances: 0, eleves: 0 }; return `<div><b>${t.seances}</b><span>${esc(a.id)} · ${t.eleves} élèves</span></div>`; }).join('')}
        </div>
        ${b.liste.length ? `<table class="table table-print">
          <thead><tr><th>Date</th><th>École</th><th>Classe(s)</th><th class="num">Élèves</th><th>Module</th><th>Agents</th></tr></thead>
          <tbody>${b.liste.map(s => {
            const d = S.decrire(s, refs);
            const mod = refs.modules[s.moduleId];
            return `<tr>
              <td data-label="Date">${esc(fmt.court.format(parseISO(s.date)))}</td>
              <td data-label="École">${esc(d.ecole ? d.ecole.nom : '—')}</td>
              <td data-label="Classe(s)">${esc(d.texteClasses)}</td>
              <td data-label="Élèves" class="num">${esc(d.eleves)}</td>
              <td data-label="Module">${esc(s.actionId)} · ${esc(mod ? mod.libelle : '')}</td>
              <td data-label="Agents">${esc((s.agentIds || []).map(id => refs.agents[id] ? refs.agents[id].nom : id).join(', '))}</td>
            </tr>`;
          }).join('')}</tbody>
          <tfoot><tr><td colspan="3">Total</td><td class="num">${b.eleves}</td><td colspan="2"></td></tr></tfoot></table>`
          : '<div class="empty">Aucune séance réalisée sur cette période. Indiquer les séances réalisées dans « À relancer » ou dans la liste des séances.</div>'}
      </div>`;
  }

  function filtrePeriode(db, debut, fin, equipeId, avecEquipe) {
    return `<form class="filters card no-print" id="fPeriode">
      <label class="check">Du <input type="date" name="debut" value="${esc(debut)}"></label>
      <label class="check">au <input type="date" name="fin" value="${esc(fin)}"></label>
      ${avecEquipe ? `<select name="equipe" aria-label="Équipe"><option value="">Toutes les équipes</option>${db.equipes.map(e => `<option value="${esc(e.id)}"${e.id === equipeId ? ' selected' : ''}>${esc(e.libelle)}</option>`).join('')}</select>
      <button type="button" class="btn" id="jusquaFin">Voir jusqu'à la fin</button>` : ''}
      <button type="button" class="btn btn-primary" id="imprimer">🖶 Imprimer (A4 paysage)</button>
    </form>`;
  }

  PR.modules = PR.modules || {};
  PR.modules.suivi = { render };
})(window.PR = window.PR || {});
