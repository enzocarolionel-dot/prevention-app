/*
 * Calculs statistiques — fonctions pures (testables sans navigateur).
 * Unités, les mêmes que dans le tableau Mobilipass du service :
 * - intervention : une classe vue pendant une séance (une séance commune à deux classes compte pour deux) ;
 * - séance, ou créneau : un déplacement de l'équipe ;
 * - élèves sensibilisés : effectifs des interventions réalisées (une classe vue pour deux actions compte deux fois) ;
 * - élèves différents : chaque classe n'est comptée qu'une fois (cf. récapitulatif PM01/PM02).
 * Une séance sans date ou reportée est « en attente ». Une séance annulée n'entre dans aucun total.
 */
(function (PR) {
  'use strict';

  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const COURTS = ['janv.', 'févr.', 'mars', 'avril', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const somme = (l, f) => l.reduce((n, x) => n + f(x), 0);
  const effectif = c => Number(c.eleves) || 0;
  const distincts = l => [...new Set(l)];

  function elevesSeance(seance, classesById) { return somme(seance.classeIds, id => effectif(classesById[id] || {})); }

  function indexBy(list) { return list.reduce((m, x) => (m[x.id] = x, m), {}); }

  /** Chiffres de la page d'accueil. Les séances annulées n'y sont pas comptées. */
  function synthese(db, today) {
    const classesById = indexBy(db.classes), actives = db.seances.filter(s => s.statut !== 'annule');
    const ecolesInscrites = new Set(db.classes.map(c => c.ecoleId));
    const elevesInscrits = db.classes.reduce((n, c) => n + effectif(c), 0);
    const realisees = db.seances.filter(s => s.statut === 'realise');
    const aVenir = db.seances
      .filter(s => s.statut === 'a_venir' && /^\d{4}-\d\d-\d\d$/.test(s.date || '') && s.date >= today) // une date illisible ne bloque pas l'accueil
      .sort((a, b) => (a.date + (a.heure || '')).localeCompare(b.date + (b.heure || '')));
    const parAction = {};
    actives.forEach(s => {
      parAction[s.actionId] = parAction[s.actionId] || { seances: 0, classes: 0, eleves: 0 };
      parAction[s.actionId].seances += 1;
      parAction[s.actionId].classes += s.classeIds.length;
      parAction[s.actionId].eleves += elevesSeance(s, classesById);
    });
    return {
      ecoles: ecolesInscrites.size,
      classes: db.classes.length,
      elevesInscrits,
      seances: actives.length,
      seancesRealisees: realisees.length,
      elevesSensibilises: realisees.reduce((n, s) => n + elevesSeance(s, classesById), 0),
      aPlanifier: db.seances.filter(s => s.statut === 'a_planifier' || s.statut === 'reporte').length,
      prochaines: aVenir,
      parAction
    };
  }

  // ----- Interventions ------------------------------------------------------------------
  /** Une ligne par classe et par séance. */
  function interventions(db) {
    const classes = indexBy(db.classes), etat = s => (s.statut === 'realise' || s.statut === 'annule' ? s.statut : s.statut === 'a_venir' && s.date ? 'a_venir' : 'attente');
    return db.seances.flatMap(s => s.classeIds.map(id => classes[id]).filter(Boolean).map(classe => ({ seance: s, classe, etat: etat(s) })));
  }

  function totaux(lignes) {
    const actives = lignes.filter(l => l.etat !== 'annule'), fixees = actives.filter(l => l.etat !== 'attente'), faites = fixees.filter(l => l.etat === 'realise');
    const nb = (l, cle) => distincts(l.map(cle)).length, eleves = l => somme(distincts(l.map(x => x.classe)), effectif), seance = l => l.seance.id, ecole = l => l.classe.ecoleId, classe = l => l.classe.id;
    return {
      demandees: actives.length, programmees: fixees.length, realisees: faites.length, aVenir: fixees.length - faites.length, attente: actives.length - fixees.length, annulees: lignes.length - actives.length,
      taux: fixees.length ? faites.length / fixees.length : 0, seances: nb(fixees, seance), seancesRealisees: nb(faites, seance),
      elevesProgrammes: somme(fixees, l => effectif(l.classe)), elevesSensibilises: somme(faites, l => effectif(l.classe)), elevesConcernes: eleves(actives), elevesDifferents: eleves(faites),
      classes: nb(actives, classe), classesVues: nb(faites, classe), ecoles: nb(actives, ecole), ecolesVues: nb(faites, ecole)
    };
  }

  // ----- Périodes --------------------------------------------------------------------------
  const libelleMois = id => { const m = MOIS[Number(id.slice(5)) - 1]; return m.charAt(0).toUpperCase() + m.slice(1) + ' ' + id.slice(0, 4); };
  const dateValide = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !isNaN(new Date(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;

  /** Périodes proposées pour l'année affichée. « entiere » : séances sans date comprises. « toutes » : séances de toutes les années enregistrées. */
  function periodes(db, today) {
    const b = PR.annees.bornes(db.annee), a = Number(db.annee.slice(0, 4)), annees = PR.annees.liste(db).map(x => x.id), G = ['Année', 'Trimestre', 'Mois', 'Année civile (bilan du Pôle)'];
    const civiles = Array.from({ length: Number(annees[0].slice(5)) - Number(annees.at(-1).slice(0, 4)) + 1 }, (_, i) => Number(annees.at(-1).slice(0, 4)) + i);
    return [
      { id: 'annee', groupe: G[0], libelle: 'Année scolaire ' + db.annee, debut: b.debut, fin: b.fin, entiere: true },
      today >= b.debut && today <= b.fin && { id: 'jour', groupe: G[0], libelle: 'De la rentrée à aujourd\'hui', debut: b.debut, fin: today },
      { id: 't1', groupe: G[1], libelle: '1er trimestre (septembre à décembre)', debut: b.debut, fin: a + '-12-31' },
      { id: 't2', groupe: G[1], libelle: '2e trimestre (janvier à mars)', debut: a + 1 + '-01-01', fin: a + 1 + '-03-31' },
      { id: 't3', groupe: G[1], libelle: '3e trimestre (avril à juillet)', debut: a + 1 + '-04-01', fin: b.fin }
    ].concat(
      distincts(db.seances.filter(s => s.date && s.statut !== 'annule').map(s => s.date.slice(0, 7))).sort().map(m => ({ id: 'mois-' + m, groupe: G[2], libelle: libelleMois(m), debut: m + '-01', fin: m + '-' + PR.agentsRegles.joursDuMois(m) })),
      civiles.map(y => ({ id: 'civile-' + y, groupe: G[3], libelle: 'Année civile ' + y, debut: y + '-01-01', fin: y + '-12-31', toutes: true }))
    ).filter(Boolean);
  }

  /** Période choisie ; « libre » avec deux dates valides (remises dans l'ordre), sinon l'année scolaire entière. */
  function periode(db, choix, today) {
    const liste = periodes(db, today);
    if (choix.id === 'libre' && dateValide(choix.debut) && dateValide(choix.fin)) {
      const [debut, fin] = [choix.debut, choix.fin].sort(), f = d => d.split('-').reverse().join('/');
      return { id: 'libre', libelle: 'Du ' + f(debut) + ' au ' + f(fin), debut, fin, toutes: true };
    }
    return liste.find(p => p.id === choix.id) || liste[0];
  }

  /** Mois de la période, sans ceux qui précèdent ou suivent les années enregistrées. Juillet et août n'apparaissent que s'ils contiennent une séance. */
  function moisDe(db, p, lignes) {
    const ids = PR.annees.liste(db).map(x => x.id), bornes = p.toutes ? [PR.annees.bornes(ids.at(-1)).debut, PR.annees.bornes(ids[0]).fin] : [p.debut, p.fin];
    const debut = p.debut > bornes[0] ? p.debut : bornes[0], fin = p.fin < bornes[1] ? p.fin : bornes[1], avec = new Set(lignes.filter(l => l.seance.date).map(l => l.seance.date.slice(0, 7))), liste = [...avec];
    for (let y = Number(debut.slice(0, 4)), m = Number(debut.slice(5, 7)); y + '-' + String(m).padStart(2, '0') <= fin.slice(0, 7); m === 12 ? (y++, m = 1) : m++) {
      const id = y + '-' + String(m).padStart(2, '0');
      if (!avec.has(id) && m !== 7 && m !== 8) liste.push(id);
    }
    return liste.sort();
  }

  // ----- Analyse ------------------------------------------------------------------------------
  /**
   * Statistiques d'une période. o = { periode (voir periode()), actionId, equipeId, today }.
   * Chaque répartition est une liste [{ id, libelle, …totaux }] ; sa somme est égale au total (sauf par agent : une séance compte pour chacun de ses agents).
   */
  function analyser(db, o) {
    const p = o.periode, T = PR.annees.toutes, source = p.toutes ? { classes: T(db, 'classes'), seances: T(db, 'seances') } : db, dedans = s => p.entiere || s.date && s.date >= p.debut && s.date <= p.fin;
    const lignes = interventions(source).filter(l => dedans(l.seance) && (!o.actionId || l.seance.actionId === o.actionId) && (!o.equipeId || l.seance.equipeId === o.equipeId));
    const ecoles = indexBy(db.ecoles), rang = n => PR.referentiel.NIVEAUX.indexOf(n), rangs = n => n.split('/').map(x => String.fromCharCode(97 + rang(x))).join('');
    const repartir = (cles, cle, libelle, plus) => cles.map(id => Object.assign({ id, libelle: libelle(id) }, plus && plus(id), totaux(lignes.filter(l => cle(l) === id))));
    const presents = cle => distincts(lignes.filter(l => l.etat !== 'annule').map(cle)), nommer = liste => { const i = indexBy(liste); return id => (i[id] || {}).libelle || id; };
    const dansOrdre = (liste, ids) => liste.map(x => x.id).filter(id => ids.includes(id)).concat(ids.filter(id => !liste.some(x => x.id === id)));

    const mois = moisDe(db, p, lignes), parMois = repartir(mois, l => (l.seance.date || '').slice(0, 7), libelleMois, id => ({ court: COURTS[Number(id.slice(5)) - 1] }));
    const seances = distincts(lignes.map(l => l.seance)), classes = indexBy(source.classes);
    const parAgent = db.agents.map(a => {
      const l = seances.filter(s => (s.agentIds || []).includes(a.id) && s.date && (s.statut === 'a_venir' || s.statut === 'realise')), faites = l.filter(s => s.statut === 'realise');
      return { id: a.id, libelle: a.nom, equipe: (db.equipes.find(e => e.id === a.equipeId) || {}).libelle || '', programmees: l.length, realisees: faites.length, aVenir: l.length - faites.length, elevesSensibilises: somme(faites, s => elevesSeance(s, classes)) };
    }).filter(a => a.programmees).sort((a, b) => b.programmees - a.programmees || a.libelle.localeCompare(b.libelle, 'fr'));
    return {
      periode: p, actionId: o.actionId || '', equipeId: o.equipeId || '', total: totaux(lignes), parMois,
      aCloturer: seances.filter(s => s.statut === 'a_venir' && s.date && s.date < o.today).length,
      parAction: repartir(dansOrdre(db.actions, presents(l => l.seance.actionId)), l => l.seance.actionId, nommer(db.actions)),
      parEquipe: repartir(dansOrdre(db.equipes, presents(l => l.seance.equipeId || '')), l => l.seance.equipeId || '', id => (id ? nommer(db.equipes)(id) : 'Équipe à définir')),
      parModule: repartir(dansOrdre(db.modules, presents(l => l.seance.moduleId)), l => l.seance.moduleId, id => nommer(db.modules)(id) + (id === 'MOBI' ? ' (module à préciser)' : '')),
      parNiveau: repartir(presents(l => l.classe.niveau).sort((a, b) => rangs(a).localeCompare(rangs(b))), l => l.classe.niveau, n => n.replace(/\//g, ' / ')),
      parEcole: repartir(presents(l => l.classe.ecoleId), l => l.classe.ecoleId, id => (ecoles[id] || {}).nom || id, id => ({ parAction: Object.fromEntries(db.actions.map(a => [a.id, totaux(lignes.filter(l => l.classe.ecoleId === id && l.seance.actionId === a.id))])) }))
        .sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr')),
      parAgent
    };
  }

  /** Une ligne par année scolaire enregistrée, de la plus ancienne à la plus récente. */
  const comparer = db => PR.annees.liste(db).map(a => Object.assign({ id: a.id, affichee: a.affichee }, totaux(interventions(a)))).reverse();

  /** Écoles élémentaires et primaires ouvertes sans action dans l'année affichée, avec la dernière année où elles en ont eu une. */
  function ecolesSansAction(db) {
    const vues = a => new Set(interventions(a).filter(l => l.etat !== 'annule').map(l => l.classe.ecoleId)), cetteAnnee = vues(db);
    const avant = PR.annees.liste(db).filter(a => a.id < db.annee).map(a => ({ id: a.id, ecoles: vues(a) }));
    return db.ecoles.filter(e => e.actif !== false && e.type !== 'maternelle' && !cetteAnnee.has(e.id)).map(ecole => ({ ecole, derniere: (avant.find(a => a.ecoles.has(ecole.id)) || {}).id || '' })).sort((a, b) => a.ecole.nom.localeCompare(b.ecole.nom, 'fr'));
  }

  PR.stats = { MOIS, synthese, elevesSeance, indexBy, interventions, totaux, periodes, periode, analyser, comparer, ecolesSansAction };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
