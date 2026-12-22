/*
 * Module Statistiques (v0.7)
 * Chiffres d'une période : par mois, action, équipe, module, niveau, agent et école ; écoles sans action ; comparaison des années.
 * Les calculs sont dans PR.stats, les dessins dans PR.graphiques. Le bilan imprimable est dans Documents de l'année.
 * Adresse : #/statistiques?periode=annee|jour|t1|t2|t3|mois-AAAA-MM|civile-AAAA|libre&debut=…&fin=…&action=…&equipe=…
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, isoDate, pluriel, nombre, pourcent } = PR.ui;
  const S = PR.stats, G = PR.graphiques;

  function render(root, params) {
    const db = PR.store.snapshot(), today = isoDate(new Date()), connu = (liste, id) => (liste.some(x => x.id === id) ? id : '');
    root.innerHTML = `
      <div class="page-head">
        <div><h1>Statistiques</h1><p id="choix"></p></div>
        <div class="head-actions"><button class="btn" id="exporter">Exporter (Excel)</button><a class="btn btn-primary" href="#/editions?doc=bilan">Bilan annuel à imprimer</a></div>
      </div>
      ${filtres(db, today)}
      <div id="resultats"></div>
      <div class="grid two-cols-even">${sansAction(db)}${annees(db)}</div>
      ${definitions}`;
    const form = $('#fStats', root), resultats = $('#resultats', root);
    let a;
    function afficher(q) {
      const periode = S.periode(db, { id: q.get('periode'), debut: q.get('debut'), fin: q.get('fin') }, today), libre = periode.id === 'libre';
      a = S.analyser(db, { periode, actionId: connu(db.actions, q.get('action')), equipeId: connu(db.equipes, q.get('equipe')), today });
      form.periode.value = periode.id; $('[name=action]', form).value = a.actionId; form.equipe.value = a.equipeId;
      if (!libre) { form.debut.value = periode.debut; form.fin.value = periode.fin; } // dates proposées si l'on passe à « Dates au choix »
      $('#dates', form).hidden = !libre; $('#effacer', form).hidden = periode.id === 'annee' && !a.actionId && !a.equipeId;
      $('#choix', root).textContent = [periode.libelle, a.actionId, a.equipeId && db.equipes.find(e => e.id === a.equipeId).libelle].filter(Boolean).join(' · ');
      resultats.innerHTML = avertissement(a.aCloturer) + tuiles(a.total) + (a.total.demandees ? repartitions(db, a) : '<div class="card mb"><div class="empty">Aucune intervention pour ce choix.</div></div>');
      G.activer(resultats);
    }
    afficher(params);
    if (form.periode.value === 'libre') { const p = a.periode; form.debut.value = p.debut; form.fin.value = p.fin; }
    PR.ui.surFiltres(form, adresse, afficher);
    $('#exporter', root).addEventListener('click', () => PR.modules.donnees.exporterTableau('statistiques', 'xlsx', a));
  }

  const avertissement = n => (n ? `<p class="card note-relance">${pluriel(n, 'séance')} passée${n > 1 ? 's sont encore' : ' est encore'} « à venir » : ${n > 1 ? 'elles ne comptent' : 'elle ne compte'} pas comme réalisée${n > 1 ? 's' : ''}. <a href="#/suivi?vue=relances">Clôturer dans Suivi › À relancer</a></p>` : '');

  // ----- Filtres -----------------------------------------------------------------------
  function filtres(db, today) {
    const liste = S.periodes(db, today), opt = (id, libelle) => `<option value="${esc(id)}">${esc(libelle)}</option>`;
    return `<form class="filters card no-print" id="fStats">
      <label>Période <select name="periode">${[...new Set(liste.map(x => x.groupe))].map(g => `<optgroup label="${esc(g)}">${liste.filter(x => x.groupe === g).map(x => opt(x.id, x.libelle)).join('')}</optgroup>`).join('')}${opt('libre', 'Dates au choix…')}</select></label>
      <span id="dates" hidden><label>du <input type="date" name="debut"></label> <label>au <input type="date" name="fin"></label></span>
      <label>Action <select name="action">${opt('', 'Toutes')}${db.actions.map(x => opt(x.id, x.id + ' · ' + x.libelle.replace(/ \(.*/, ''))).join('')}</select></label>
      <label>Équipe <select name="equipe">${opt('', 'Toutes')}${db.equipes.map(x => opt(x.id, x.libelle)).join('')}</select></label>
      <a class="btn" id="effacer" href="#/statistiques">Effacer</a>
    </form>`;
  }
  function adresse(fd) {
    const q = new URLSearchParams(), libre = fd.get('periode') === 'libre';
    if (fd.get('periode') !== 'annee') q.set('periode', fd.get('periode'));
    (libre ? ['debut', 'fin'] : []).concat('action', 'equipe').forEach(k => { if (fd.get(k)) q.set(k, fd.get(k)); });
    return '#/statistiques' + (String(q) ? '?' + q : '');
  }

  // ----- Chiffres clés --------------------------------------------------------------------
  function tuiles(t) {
    const tuile = (label, valeur, ...sous) => `<div class="card kpi"><div class="label">${label}</div><div class="value">${valeur}</div>${sous.map(x => `<div class="sub">${x}</div>`).join('')}</div>`;
    return `<section class="grid kpis kpis-stat" aria-label="Chiffres clés">
      ${tuile('Interventions', nombre(t.realisees), `réalisée${t.realisees > 1 ? 's' : ''} sur ${nombre(t.programmees)}`, pourcent(t.taux) + ' du programme')}
      ${tuile('Élèves sensibilisés', nombre(t.elevesSensibilises), 'sur ' + pluriel(t.elevesProgrammes, 'prévu'), pluriel(t.elevesDifferents, 'élève') + ' différent' + (t.elevesDifferents > 1 ? 's' : ''))}
      ${tuile('Classes vues', nombre(t.classesVues), 'sur ' + pluriel(t.classes, 'classe'), pluriel(t.elevesConcernes, 'élève'))}
      ${tuile('Écoles vues', nombre(t.ecolesVues), 'sur ' + pluriel(t.ecoles, 'école'))}
      ${tuile('Séances réalisées', nombre(t.seancesRealisees), 'sur ' + pluriel(t.seances, 'créneau', 'x'))}
      ${tuile('En attente', nombre(t.attente), 'sans date ou reportée' + (t.attente > 1 ? 's' : ''), pluriel(t.annulees, 'annulée'))}
    </section>`;
  }

  // ----- Répartitions -----------------------------------------------------------------------
  /** « réalisées / programmées » ; rien n'est encore daté : « en attente ». */
  const chiffre = x => (x.programmees || !x.attente ? x.realisees + ' / ' + x.programmees : 'en attente');
  const barre = (x, plus) => Object.assign({ libelle: x.libelle, fait: x.realisees, aVenir: x.aVenir, chiffre: chiffre(x), bulle: G.detail(x) }, plus);

  /** Tableau de chiffres : colonnes = [[titre, valeur(ligne), classe]] ; pied = lignes de total. Classe « detail » : colonne masquée sur téléphone. */
  const tableau = (lignes, colonnes, pied) => `<table class="table">
    <thead><tr>${colonnes.map(([t], i) => `<th${classe(colonnes, i)}>${esc(t)}</th>`).join('')}</tr></thead>
    <tbody>${lignes.map(l => `<tr>${colonnes.map(([t, v], i) => `<td data-label="${esc(t)}"${classe(colonnes, i)}>${v(l)}</td>`).join('')}</tr>`).join('')}</tbody>
    ${pied ? `<tfoot>${pied.map(l => `<tr>${l.map((v, i) => `<td data-label="${esc(colonnes[i][0])}"${classe(colonnes, i)}>${v}</td>`).join('')}</tr>`).join('')}</tfoot>` : ''}</table>`;
  const classe = (colonnes, i) => (i ? ` class="num${colonnes[i][2] ? ' ' + colonnes[i][2] : ''}"` : '');
  const chiffres = html => `<details class="gr-chiffres"><summary>Voir les chiffres</summary><div class="table-wrap">${html}</div></details>`;
  const carte = (titre, corps, table) => `<section class="card mb gr-carte"><h2>${esc(titre)}</h2>${corps}${chiffres(table)}</section>`;
  const colonnesDe = titre => [[titre, x => esc(x.libelle)], ['Programmées', x => x.programmees], ['Réalisées', x => x.realisees], ['Taux', x => pourcent(x.taux)], ['En attente', x => x.attente], ['Élèves prévus', x => nombre(x.elevesProgrammes)], ['Élèves sensibilisés', x => nombre(x.elevesSensibilises)]];
  const total = t => ['Total', t.programmees, t.realisees, pourcent(t.taux), t.attente, nombre(t.elevesProgrammes), nombre(t.elevesSensibilises)];

  function repartitions(db, a) {
    const t = a.total, m = a.parMois, moyenne = v => (Math.round(10 * v / Math.max(1, m.length)) / 10).toLocaleString('fr-FR');
    const mois = tableau(m, [['Mois', x => esc(x.libelle)], ['Interventions programmées', x => x.programmees], ['Interventions réalisées', x => x.realisees], ['Élèves sensibilisés', x => nombre(x.elevesSensibilises)], ['Séances réalisées *', x => x.seancesRealisees]],
      [['Total', t.programmees, t.realisees, nombre(t.elevesSensibilises), t.seancesRealisees], ['Moyenne par mois', moyenne(t.programmees), moyenne(t.realisees), moyenne(t.elevesSensibilises), moyenne(t.seancesRealisees)]])
      + `<p class="small muted">* À reporter dans la colonne « Prév/R » du bilan${PR.referentiel.service(db).pole ? ' du ' + esc(PR.referentiel.service(db).pole) : ' d\'activité'}.</p>`;
    const simple = (titre, liste, colonne, libelles) => (liste.length ? carte(titre, G.barres(liste.map(x => barre(x, libelles && libelles(x)))), tableau(liste, colonnesDe(colonne), liste.length > 1 ? [total(t)] : null)) : '');
    return `${carte('Interventions par mois', m.length > 1 && t.programmees ? G.parMois(m) : `<p>${pluriel(t.programmees, 'intervention')} programmée${t.programmees > 1 ? 's' : ''}, ${pluriel(t.realisees, 'réalisée')}.</p>`, mois)}
      <div class="grid gr-grille">
        <div>${simple('Par action', a.parAction, 'Action', x => ({ libelle: x.libelle.replace(/ \(.*/, ''), sous: x.id }))}
        ${simple('Par équipe', a.parEquipe, 'Équipe')}
        ${simple('Par module', a.parModule, 'Module')}</div>
        <div>${simple('Par niveau de classe', a.parNiveau, 'Niveau')}
        ${a.parAgent.length ? carte('Par agent', G.barres(a.parAgent.map(x => barre(x, { sous: x.equipe, bulle: G.detail(x, 'séance') }))) + '<p class="small muted">En séances. Une séance compte pour chacun des agents affectés. Usage interne : ces chiffres ne figurent pas dans le bilan imprimable.</p>',
          tableau(a.parAgent, [['Agent', x => esc(x.libelle)], ['Équipe', x => esc(x.equipe)], ['Séances programmées', x => x.programmees], ['Réalisées', x => x.realisees], ['Élèves sensibilisés', x => nombre(x.elevesSensibilises)]])) : ''}</div>
      </div>
      ${ecoles(db, a)}`;
  }

  function ecoles(db, a) {
    const max = Math.max(...a.parEcole.map(x => x.programmees)), actions = db.actions.filter(x => !a.actionId || x.id === a.actionId);
    return `<section class="card mb gr-carte gr-ecoles"><h2>Par école</h2>${G.legende}<div class="table-wrap">${tableau(a.parEcole,
      [['École', x => `<a href="#/ecoles?id=${encodeURIComponent(x.id)}">${esc(x.libelle)}</a>`], ['Classes', x => x.classes, 'detail'], ['Élèves', x => x.elevesConcernes, 'detail']]
        .concat(actions.length > 1 ? actions.map(k => [k.id, x => (x.parAction[k.id].demandees ? chiffre(x.parAction[k.id]) : '<span class="muted">—</span>'), 'detail']) : [],
          [['Réalisées / programmées', x => `<span class="gr-cellule">${G.piste(x.realisees, x.aVenir, max)}${x.programmees ? `<b>${chiffre(x)}</b>` : `<span class="muted">${chiffre(x)}</span>`}</span>`], ['En attente', x => x.attente || '<span class="muted">—</span>', 'detail'], ['Élèves sensibilisés', x => nombre(x.elevesSensibilises)]]),
      [['Total : ' + pluriel(a.parEcole.length, 'école'), a.total.classes, nombre(a.total.elevesConcernes)].concat(actions.length > 1 ? actions.map(k => chiffre(a.parAction.find(x => x.id === k.id) || { realisees: 0, programmees: 0 })) : [], chiffre(a.total), a.total.attente || '—', nombre(a.total.elevesSensibilises))])}</div></section>`;
  }

  // ----- Écoles sans action, comparaison des années ------------------------------------------
  function sansAction(db) {
    const l = S.ecolesSansAction(db), nb = db.ecoles.filter(e => e.actif !== false && e.type !== 'maternelle').length;
    return `<section class="card mb"><h2>Écoles sans action en ${esc(db.annee)}</h2>
      <p class="small muted">${l.length ? `${l.length} des ${nb} écoles élémentaires et primaires. À contacter en priorité pour l'année suivante.` : 'Toutes les écoles élémentaires et primaires ont au moins une action.'}</p>
      ${l.length ? `<ul class="liste-ecoles">${l.map(({ ecole: e, derniere }) => `<li><a href="#/ecoles?id=${encodeURIComponent(e.id)}">${esc(e.nom)}</a>${e.statut === 'prive' ? ' <span class="badge badge-prive">Privée</span>' : ''}${derniere ? ` <small class="muted">dernière action : ${esc(derniere)}</small>` : ''}</li>`).join('')}</ul>` : ''}</section>`;
  }

  function annees(db) {
    const l = S.comparer(db);
    return `<section class="card mb"><h2>Comparaison des années</h2>${l.length > 1 ? `<div class="table-wrap">${tableau(l, [['Année', x => (x.affichee ? `<b>${esc(x.id)}</b>` : esc(x.id))], ['Écoles', x => x.ecoles], ['Classes', x => x.classes], ['Programmées', x => x.programmees], ['Réalisées', x => x.realisees], ['Taux', x => pourcent(x.taux)], ['Élèves sensibilisés', x => nombre(x.elevesSensibilises)]])}</div><p class="small muted">Années entières, toutes actions et équipes.</p>`
      : `<p class="small muted">Elle apparaîtra dès qu'une deuxième année sera préparée dans <a href="#/annees">Années scolaires</a>.</p>`}</section>`;
  }

  const definitions = `<details class="card mb gr-definitions"><summary>Comment ces chiffres sont comptés</summary><ul>
    <li><b>Intervention</b> : une classe vue pendant une séance. Une séance commune à deux classes compte pour deux, comme dans le tableau Mobilipass.</li>
    <li><b>Séance</b> : un déplacement de l'équipe (un créneau).</li>
    <li><b>Programmée</b> : avec une date. <b>En attente</b> : sans date, ou reportée sans nouvelle date (l'onglet 3 du tableau Mobilipass, lui, la garde parmi les programmées). Une séance annulée n'est comptée nulle part.</li>
    <li><b>Élèves sensibilisés</b> : effectifs des interventions réalisées. Une classe vue pour deux actions compte deux fois ; les <b>élèves différents</b> ne la comptent qu'une fois.</li>
  </ul></details>`;

  PR.modules = PR.modules || {};
  PR.modules.statistiques = { render };
})(window.PR = window.PR || {});
