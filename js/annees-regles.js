/*
 * Années scolaires — règles métier, fonctions pures (testées).
 * db.classes et db.seances contiennent toujours l'année AFFICHÉE (db.annee).
 * Les autres années sont rangées dans db.archives : [{ id: '2026-2027', classes, seances }].
 * Écoles, agents, planning et outils sont communs à toutes les années.
 */
(function (PR) {
  'use strict';

  const clone = o => JSON.parse(JSON.stringify(o));
  const debutDe = annee => Number(annee.slice(0, 4));
  const libelle = debut => debut + '-' + (debut + 1);

  /** Année scolaire d'une date ISO (1er septembre → 31 août). */
  function anneeDe(iso) { const y = Number(iso.slice(0, 4)); return libelle(Number(iso.slice(5, 7)) >= 9 ? y : y - 1); }
  const suivante = annee => libelle(debutDe(annee) + 1);
  const bornes = annee => ({ debut: debutDe(annee) + '-09-01', fin: (debutDe(annee) + 1) + '-08-31' });

  /** Toutes les années enregistrées, de la plus récente à la plus ancienne. */
  function liste(db) {
    return [{ id: db.annee, classes: db.classes, seances: db.seances, affichee: true }]
      .concat((db.archives || []).map(a => Object.assign({ affichee: false }, a)))
      .sort((a, b) => b.id.localeCompare(a.id));
  }

  /** Classes ou séances de toutes les années (identifiants uniques, protections contre la suppression). */
  function toutes(db, collection) { return (db.archives || []).reduce((l, a) => l.concat(a[collection]), db[collection].slice()); }

  /** Année à préparer : celle qui suit la plus récente. */
  const prochaine = db => suivante(liste(db)[0].id);

  function suiteIds(prefix, existants) {
    let n = Number(PR.referentiel.nouvelId(prefix, existants).slice(prefix.length)) - 1;
    return () => prefix + String(++n).padStart(2, '0');
  }

  /**
   * Prépare une nouvelle année à partir de l'année affichée (retourne une copie de db, rangée en archive).
   * opts = { annee, classeIds (classes reprises), seances (bool), outils (bool) }
   * - classes : copiées avec l'enseignant et l'effectif, marquées « à confirmer » ;
   * - séances : mêmes classes, action et module, SANS date, équipe ni agent (« à planifier ») ; annulées exclues ;
   * - outils « à refaire chaque année » : fiches « à adapter » liées au modèle d'origine.
   */
  function reconduire(db, opts) {
    if (!PR.documentsRegles.anneeValide(opts.annee)) return { ok: false, raison: 'Année invalide.' };
    if (liste(db).some(a => a.id === opts.annee)) return { ok: false, raison: 'L\'année ' + opts.annee + ' existe déjà.' };
    const res = clone(db);
    const idClasse = suiteIds('C', toutes(db, 'classes')), idSeance = suiteIds('S', toutes(db, 'seances'));
    const choisies = new Set(opts.classeIds || []);
    const corresp = {};
    const classes = db.classes.filter(c => choisies.has(c.id)).map(c => {
      const n = Object.assign(clone(c), { id: idClasse(), annee: opts.annee, origineId: c.id, aConfirmer: true });
      delete n.modifieLe; delete n.creeLe;
      corresp[c.id] = n.id;
      return n;
    });
    const seances = !opts.seances ? [] : db.seances
      .filter(s => s.statut !== 'annule' && s.classeIds.some(id => corresp[id]))
      .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.id.localeCompare(b.id))
      .map(s => ({
        id: idSeance(), annee: opts.annee, classeIds: s.classeIds.map(id => corresp[id]).filter(Boolean), actionId: s.actionId, moduleId: s.moduleId,
        date: null, heure: null, equipeId: null, agentIds: [], statut: 'a_planifier', note: '', historique: []
      }));
    let outils = 0;
    if (opts.outils) {
      db.documents.filter(d => d.annuel && d.actif !== false && d.annee === db.annee).forEach(d => {
        const r = PR.documentsRegles.reprendre(d, opts.annee, res.documents);
        if (r.ok) { res.documents.push(r.valeur); outils++; }
      });
    }
    res.archives = (res.archives || []).concat({ id: opts.annee, classes, seances });
    return { ok: true, valeur: res, bilan: { classes: classes.length, seances: seances.length, outils } };
  }

  /** Affiche une autre année : l'année affichée est rangée, l'autre prend sa place (copie de db). */
  function basculer(db, annee) {
    if (annee === db.annee) return { ok: false, raison: 'Cette année est déjà affichée.' };
    const cible = (db.archives || []).find(a => a.id === annee);
    if (!cible) return { ok: false, raison: 'Année inconnue.' };
    const res = Object.assign({}, db);
    res.archives = db.archives.filter(a => a !== cible).concat({ id: db.annee, classes: db.classes, seances: db.seances });
    res.annee = annee; res.classes = cible.classes; res.seances = cible.seances;
    return { ok: true, valeur: res };
  }

  /** Seule une année préparée, non affichée et dont aucune séance n'a été programmée, peut être supprimée. */
  function peutSupprimer(db, annee) {
    if (annee === db.annee) return { ok: false, raison: 'Afficher une autre année avant de supprimer celle-ci.' };
    const a = (db.archives || []).find(x => x.id === annee);
    if (!a) return { ok: false, raison: 'Année inconnue.' };
    if (annee !== liste(db)[0].id) return { ok: false, raison: 'Une année passée est conservée.' };
    if (a.seances.some(s => s.statut !== 'a_planifier' || (s.historique || []).length)) return { ok: false, raison: 'Des séances sont déjà programmées cette année-là.' };
    return { ok: true };
  }

  /** Supprime une année préparée et ses fiches « à adapter » restées sans fichier. */
  function supprimer(db, annee) {
    const p = peutSupprimer(db, annee);
    if (!p.ok) return p;
    const res = Object.assign({}, db);
    res.archives = db.archives.filter(a => a.id !== annee);
    res.documents = db.documents.filter(d => !(d.annee === annee && d.modeleId && d.etat === 'a_adapter' && !d.chemin));
    return { ok: true, valeur: res };
  }

  PR.annees = { anneeDe, suivante, bornes, liste, toutes, prochaine, reconduire, basculer, peutSupprimer, supprimer };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
