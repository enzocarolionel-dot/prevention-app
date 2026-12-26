/*
 * Protection des données personnelles — règles métier, fonctions pures (testées).
 * - Arrêts maladie : l'application a seulement besoin de savoir qu'un agent est absent ; le motif relève de sa santé.
 * - Notes libres : signaler celles qui parlent de la santé d'une personne.
 * - Année terminée : effacer noms, coordonnées, notes, agents et planning ; garder classes, effectifs et séances, donc les statistiques.
 * Rien n'est modifié ici sans une demande : ces fonctions rendent une copie de db.
 */
(function (PR) {
  'use strict';

  const NEUTRE = { id: 'ABS', libelle: 'Absence', categorie: 'absence' };
  /** « AM » ou « AM 8h/12h ». « CEX AM » (après-midi) n'est pas un arrêt. */
  const estArret = code => /^AM( |$)/.test(String(code || ''));
  const neutre = code => (estArret(code) ? NEUTRE.id + String(code).slice(2) : code);
  const SANTE = /\bmaladi|\bmalade|hospitalis|grossesse|enceinte|maternité|handicap|dépressi|burn.?out|arrêt de travail/i;
  const VIDE = () => ({ civilite: '', nom: '', prenom: '', telephone: '', email: '' });

  // ----- Arrêts maladie ---------------------------------------------------------
  /** Nombre de jours de planning qui précisent un arrêt ; -1 si seul le code est proposé dans la liste. */
  function arrets(db) {
    let n = 0;
    db.planning.forEach(m => Object.keys(m.agents).forEach(a => { n += m.agents[a].filter(estArret).length; }));
    return n || (db.codes.some(c => c.id === 'AM') ? -1 : 0);
  }
  function neutraliserArrets(db) {
    const codes = db.codes.some(c => c.id === NEUTRE.id) ? db.codes.filter(c => c.id !== 'AM') : db.codes.map(c => (c.id === 'AM' ? Object.assign({}, NEUTRE) : c));
    const planning = db.planning.map(m => (!Object.keys(m.agents).some(a => m.agents[a].some(estArret)) ? m
      : Object.assign({}, m, { agents: Object.fromEntries(Object.entries(m.agents).map(([a, j]) => [a, j.map(neutre)])) })));
    return Object.assign({}, db, { codes: codes.some(c => c.id === NEUTRE.id) ? codes : codes.concat(Object.assign({}, NEUTRE)), planning });
  }
  /** Code lu dans un fichier : « AM » devient « ABS » quand l'application ne connaît plus que l'absence. */
  const lireCode = (code, codes) => (estArret(code) && !codes.some(c => c.id === 'AM') && codes.some(c => c.id === NEUTRE.id) ? neutre(code) : code);

  // ----- Notes libres ------------------------------------------------------------
  /** Notes qui parlent de la santé d'une personne : [{ texte, lien }]. */
  function notesSante(db) {
    const l = [], parle = t => SANTE.test(String(t || ''));
    PR.annees.liste(db).forEach(a => a.seances.filter(s => parle(s.note)).forEach(s => l.push({ texte: 'Séance ' + s.id + (a.affichee ? '' : ' (' + a.id + ')'), lien: a.affichee ? '#/seances?id=' + encodeURIComponent(s.id) : '#/annees' })));
    db.agents.filter(a => parle(a.notes)).forEach(a => l.push({ texte: 'Agent ' + a.nom, lien: '#/agents?id=' + encodeURIComponent(a.id) }));
    db.ecoles.filter(e => parle(e.notes)).forEach(e => l.push({ texte: 'École ' + e.nom, lien: '#/ecoles?id=' + encodeURIComponent(e.id) }));
    return l;
  }

  // ----- Années terminées ----------------------------------------------------------
  const moisDe = (db, annee) => { const b = PR.annees.bornes(annee); return db.planning.filter(m => m.id >= b.debut.slice(0, 7) && m.id <= b.fin.slice(0, 7)); };
  const remplie = e => !!e && Object.keys(e).some(k => k !== 'civilite' && e[k]);
  /** Il ne reste ni nom, ni coordonnée, ni note, ni agent, ni planning pour cette année. */
  function effacee(db, annee) {
    const a = PR.annees.liste(db).find(x => x.id === annee);
    return !!a && a.classes.length > 0 && !a.classes.some(c => remplie(c.enseignant)) && !a.seances.some(s => s.note || (s.agentIds || []).length) && !moisDe(db, annee).length;
  }
  /** État d'une année : 'encours', 'affichee' (terminée mais affichée), 'effacable' ou 'effacee'. */
  function etat(db, annee, today) {
    if (today <= PR.annees.bornes(annee).fin) return 'encours';
    if (effacee(db, annee)) return 'effacee';
    return annee === db.annee ? 'affichee' : 'effacable';
  }
  /** Documents importés signalés « données personnelles ». L'application ne lit pas leur contenu : c'est l'utilisateur qui le dit. */
  const sensibles = db => db.documents.filter(d => d.donneesPerso && PR.documentsRegles.estImporte(d));
  /** Ceux dont l'année est terminée : à supprimer s'ils ne servent plus. */
  const documentsFinis = (db, today) => sensibles(db).filter(d => PR.documentsRegles.anneeValide(d.annee) && today > PR.annees.bornes(d.annee).fin);
  /** Ce qui sera effacé, pour la question posée avant. */
  function bilan(db, annee) {
    const a = PR.annees.liste(db).find(x => x.id === annee) || { classes: [], seances: [] };
    return { enseignants: a.classes.filter(c => remplie(c.enseignant)).length, notes: a.seances.filter(s => s.note).length, mois: moisDe(db, annee).length,
      ouvertes: a.seances.filter(s => s.statut === 'a_venir' || s.statut === 'reporte').length, fichiers: db.documents.filter(d => d.donneesPerso && d.annee === annee && d.chemin).length, importes: sensibles(db).filter(d => d.annee === annee).length };
  }
  function effacer(db, annee, today) {
    const e = etat(db, annee, today);
    if (e !== 'effacable') return { ok: false, raison: { encours: 'Cette année n\'est pas terminée.', affichee: 'Afficher d\'abord une autre année.', effacee: 'Ses données personnelles sont déjà effacées.' }[e] };
    if (!(db.archives || []).some(a => a.id === annee)) return { ok: false, raison: 'Année inconnue.' };
    const mois = new Set(moisDe(db, annee).map(m => m.id));
    return { ok: true, bilan: bilan(db, annee), valeur: Object.assign({}, db, {
      archives: db.archives.map(a => (a.id !== annee ? a : Object.assign({}, a, {
        classes: a.classes.map(c => Object.assign({}, c, { enseignant: VIDE() })),
        seances: a.seances.map(s => Object.assign({}, s, { note: '', agentIds: [] }))
      }))),
      planning: db.planning.filter(m => !mois.has(m.id))
    }) };
  }
  /** Mois d'une année effacée : un ancien planning importé ne doit pas les faire revenir. */
  const moisEfface = (db, idMois) => { const a = PR.annees.anneeDe(idMois + '-15'); return (db.archives || []).some(x => x.id === a) && effacee(db, a); };

  /** Personnes citées dans les données, pour la page Import / Export. */
  function inventaire(db) {
    const mois = db.planning.map(m => m.id).sort();
    return { enseignants: PR.annees.toutes(db, 'classes').filter(c => remplie(c.enseignant)).length, agents: db.agents.length, directions: db.ecoles.filter(e => e.directeur).length, documents: sensibles(db).length, planningDe: mois[0] || '', planningA: mois[mois.length - 1] || '' };
  }

  PR.protection = { NEUTRE, arrets, neutraliserArrets, lireCode, notesSante, etat, effacee, bilan, effacer, moisEfface, inventaire, documentsFinis };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
