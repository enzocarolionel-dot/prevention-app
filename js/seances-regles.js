/*
 * Séances — règles métier, fonctions pures (testées).
 * Création / modification avec contrôles, changements de statut tracés (historique),
 * suppression limitée (R5), filtres, suivi (recensement, relances, feuille de route, bilan).
 * Dépend de PR.referentiel, PR.agentsRegles, PR.calendrier, PR.stats.
 */
(function (PR) {
  'use strict';

  const STATUTS = ['a_planifier', 'a_venir', 'realise', 'reporte', 'annule'];
  const LIBELLES = { a_planifier: 'À planifier', a_venir: 'À venir', realise: 'Réalisé', reporte: 'Reporté', annule: 'Annulé' };
  // État d'une classe pour une action (suivi / recensement)
  const ETATS = {
    a_planifier: 'À planifier', a_venir: 'Planifiée', realise: 'Réalisée', reporte: 'Reportée', annule: 'Annulée', sans: 'Sans séance'
  };
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const HEURE_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

  const ordreChrono = (a, b) => (a.date || '').localeCompare(b.date || '') || (a.heure || '').localeCompare(b.heure || '') || a.id.localeCompare(b.id);
  /** Tri : séances sans date en tête (« à planifier »), puis ordre chronologique. */
  function trier(liste) {
    return liste.slice().sort((a, b) => (!!a.date - !!b.date) || ordreChrono(a, b));
  }

  /** Niveaux couverts par une action : « CP → CE2 » → ['CP', 'CE1', 'CE2']. */
  function niveauxAction(action) {
    const N = PR.referentiel.NIVEAUX;
    const m = /([A-Z0-9]+)\s*(?:→|->|À)\s*([A-Z0-9]+)/.exec(String((action && action.niveaux) || '').toUpperCase());
    if (!m || N.indexOf(m[1]) < 0 || N.indexOf(m[2]) < 0) return N.slice();
    return N.slice(N.indexOf(m[1]), N.indexOf(m[2]) + 1);
  }

  /** Autres séances actives (non annulées) à la même date et heure. */
  function memeCreneau(seance, seances) {
    if (!seance.date || !seance.heure) return [];
    return seances.filter(s => s.id !== seance.id && s.statut !== 'annule' && s.date === seance.date && s.heure === seance.heure);
  }

  /**
   * Valide et normalise une séance.
   * Retourne { ok, valeur, erreurs (bloquantes, par champ), avertissements (liste de textes) }.
   */
  function validerSeance(input, db, today) {
    const R = PR.referentiel, A = PR.agentsRegles, C = PR.calendrier;
    const erreurs = {}, avertissements = [];
    const classes = PR.stats.indexBy(db.classes);
    const classeIds = Array.from(new Set((input.classeIds || []).filter(Boolean)));
    const date = String(input.date || '').trim() || null;
    const heure = String(input.heure || '').trim() || null;
    let statut = STATUTS.includes(input.statut) ? input.statut : (date ? 'a_venir' : 'a_planifier');
    if (date && statut === 'a_planifier') statut = 'a_venir';
    if (!date && statut === 'a_venir') statut = 'a_planifier';

    // Classes (une ou plusieurs = séance commune, R4), d'une même école
    if (!classeIds.length) erreurs.classes = 'Choisir au moins une classe.';
    else if (classeIds.some(id => !classes[id])) erreurs.classes = 'Classe inconnue.';
    else if (new Set(classeIds.map(id => classes[id].ecoleId)).size > 1) erreurs.classes = 'Une séance commune réunit des classes d\'une même école.';

    // Action et module
    const action = db.actions.find(a => a.id === input.actionId);
    const module = db.modules.find(m => m.id === input.moduleId);
    if (!action) erreurs.actionId = 'Choisir une action.';
    if (!module) erreurs.moduleId = 'Choisir un module.';
    else if (action && module.action !== action.id) erreurs.moduleId = 'Ce module n\'appartient pas à l\'action ' + action.id + '.';

    // Date et heure
    if (date) {
      if (!DATE_RE.test(date) || isNaN(Date.parse(date)) || new Date(date + 'T12:00:00Z').toISOString().slice(0, 10) !== date) erreurs.date = 'Date invalide.';
      else if (C.estWeekEnd(date)) erreurs.date = 'Les séances ont lieu en semaine (pas le samedi ni le dimanche).';
      else if (C.ferie(date)) erreurs.date = 'Jour férié : ' + C.ferie(date).libelle + '.';
      else {
        const b = db.annee && PR.annees.bornes(db.annee);
        if (b && (date < b.debut || date > b.fin)) avertissements.push('Date hors de l\'année scolaire affichée (' + db.annee + ').');
        const v = C.vacances(date);
        if (v) avertissements.push('Vacances scolaires (' + v.libelle + ', zone B) : l\'école est fermée ce jour-là.');
        else if (!C.anneeCouverte(date)) avertissements.push('Vacances scolaires non connues pour cette année : vérifier le calendrier.');
      }
      if (!heure) erreurs.heure = 'Heure obligatoire pour une séance datée.';
      else if (!HEURE_RE.test(heure)) erreurs.heure = 'Heure au format HH:MM.';
    } else if (statut === 'realise') {
      erreurs.date = 'Une séance réalisée doit avoir une date.';
    }
    if (statut === 'realise' && date && today && date > today) erreurs.statut = 'Une séance ne peut pas être réalisée avant sa date.';
    if (statut === 'a_venir' && date && today && date < today && !erreurs.date) avertissements.push('Date passée : penser à indiquer si la séance a été réalisée.');

    // Public de l'action (PM01 / PM02 = CP → CE2)
    if (action && !erreurs.classes) {
      const niveaux = niveauxAction(action);
      classeIds.forEach(id => {
        const hors = R.niveauxDe(classes[id]).filter(n => !niveaux.includes(n));
        if (hors.length) avertissements.push('Classe ' + classes[id].niveau + ' (' + classes[id].enseignant.nom + ') hors du public de ' + action.id + ' (' + action.niveaux + ').');
      });
    }

    // Pas deux fois la même classe sur la même action (hors séances annulées)
    if (action && !erreurs.classes && statut !== 'annule') {
      const doublons = db.seances.filter(s => s.id !== input.id && s.actionId === action.id && s.statut !== 'annule' && s.classeIds.some(id => classeIds.includes(id)));
      if (doublons.length) {
        const d = doublons[0];
        const c = classes[d.classeIds.find(id => classeIds.includes(id))];
        erreurs.classes = 'La classe ' + c.niveau + ' ' + c.enseignant.nom + ' a déjà une séance ' + action.id + ' (' + d.id + ', ' + LIBELLES[d.statut].toLowerCase() + ') : modifier cette séance.';
      }
    }

    // Équipe et agents
    const equipeId = input.equipeId || null;
    if (equipeId && !db.equipes.some(e => e.id === equipeId)) erreurs.equipeId = 'Équipe inconnue.';
    const agentIds = Array.from(new Set((input.agentIds || []).filter(Boolean)));
    if (agentIds.some(id => !db.agents.some(a => a.id === id))) erreurs.agents = 'Agent inconnu.';

    const valeur = Object.assign({}, input, {
      classeIds, actionId: action ? action.id : input.actionId, moduleId: module ? module.id : input.moduleId,
      date, heure: date ? heure : (heure || null), equipeId, agentIds, statut,
      note: String(input.note || '').trim(),
      historique: (input.historique || []).slice()
    });

    // Conflits sur le même créneau, puis alertes d'affectation existantes
    if (!Object.keys(erreurs).length && date && statut !== 'annule') {
      const autres = memeCreneau(valeur, db.seances);
      if (equipeId && autres.some(s => s.equipeId === equipeId)) {
        const s = autres.find(x => x.equipeId === equipeId);
        avertissements.push('Équipe ' + ((db.equipes.find(e => e.id === equipeId) || {}).libelle || equipeId) + ' déjà prise le même jour à la même heure (' + s.id + ').');
      }
      agentIds.forEach(id => {
        const s = autres.find(x => (x.agentIds || []).includes(id));
        if (s) avertissements.push(A.nomAgent(db.agents.find(a => a.id === id)) + ' déjà affecté(e) à la même heure (' + s.id + ').');
      });
      A.alertesSeance(valeur, db).filter(a => a.niveau === 'erreur').forEach(a => avertissements.push(a.texte + '.'));
    }

    return { ok: Object.keys(erreurs).length === 0, valeur, erreurs, avertissements };
  }

  /**
   * Trace les changements de statut et de date dans l'historique (copie).
   * avant = séance enregistrée (ou null pour une création).
   */
  function tracer(avant, apres, horodatage) {
    const item = Object.assign({}, apres, { historique: (apres.historique || []).slice() });
    if (!avant) return item;
    if (avant.statut !== item.statut) item.historique.push({ le: horodatage, champ: 'statut', de: avant.statut, vers: item.statut });
    if ((avant.date || null) !== (item.date || null) || (avant.heure || null) !== (item.heure || null)) {
      item.historique.push({ le: horodatage, champ: 'date', de: [avant.date, avant.heure].filter(Boolean).join(' '), vers: [item.date, item.heure].filter(Boolean).join(' ') });
    }
    return item;
  }

  /** Changement de statut rapide. Retourne { ok, valeur, raison }. */
  function changerStatut(seance, statut, today, horodatage) {
    if (!STATUTS.includes(statut)) return { ok: false, raison: 'Statut inconnu.' };
    if (seance.statut === statut) return { ok: false, raison: 'La séance est déjà « ' + LIBELLES[statut] + ' ».' };
    if (statut === 'realise' && !seance.date) return { ok: false, raison: 'Fixer d\'abord une date.' };
    if (statut === 'realise' && today && seance.date > today) return { ok: false, raison: 'Une séance ne peut pas être réalisée avant sa date.' };
    if (statut === 'a_venir' && !seance.date) return { ok: false, raison: 'Fixer d\'abord une date (modifier la séance).' };
    if (statut === 'a_planifier' && seance.date) return { ok: false, raison: 'Une séance datée est « à venir ».' };
    return { ok: true, valeur: tracer(seance, Object.assign({}, seance, { statut }), horodatage) };
  }

  /** Statuts proposés en changement rapide. */
  function statutsRapides(seance) {
    return ['realise', 'reporte', 'annule', 'a_venir'].filter(s => s !== seance.statut && (s !== 'a_venir' || seance.date));
  }

  /** R5 : une séance n'est supprimée que si elle est « à planifier » et sans historique. */
  function peutSupprimer(seance) {
    if (seance.statut !== 'a_planifier') return { ok: false, raison: 'Seule une séance « à planifier » peut être supprimée : changer plutôt son statut (Annulé).' };
    if ((seance.historique || []).length) return { ok: false, raison: 'Cette séance a un historique : l\'annuler plutôt que la supprimer.' };
    return { ok: true };
  }

  /** Informations d'affichage communes : école, classes, élèves, texte. */
  function decrire(seance, refs) {
    const classes = seance.classeIds.map(id => refs.classes[id]).filter(Boolean);
    const ecole = classes[0] ? refs.ecoles[classes[0].ecoleId] : null;
    return {
      ecole, classes,
      eleves: classes.reduce((n, c) => n + (Number(c.eleves) || 0), 0),
      texteClasses: classes.map(c => c.niveau + ' ' + c.enseignant.civilite + ' ' + c.enseignant.nom).join(' + ')
    };
  }

  function refsDe(db) {
    const I = PR.stats.indexBy;
    return { classes: I(db.classes), ecoles: I(db.ecoles), modules: I(db.modules), equipes: I(db.equipes), agents: I(db.agents), actions: I(db.actions) };
  }

  /**
   * Filtre : f = { statut, action, module, ecole, equipe, periode ('' | avenir | passees | AAAA-MM), q }.
   */
  function filtrer(seances, f, refs, today) {
    const sa = PR.referentiel.sansAccent;
    const q = sa(f.q || '').trim();
    return trier(seances.filter(s => {
      if (f.statut && s.statut !== f.statut) return false;
      if (f.action && s.actionId !== f.action) return false;
      if (f.module && s.moduleId !== f.module) return false;
      if (f.equipe && s.equipeId !== f.equipe) return false;
      const d = decrire(s, refs);
      if (f.ecole && !(d.ecole && d.ecole.id === f.ecole)) return false;
      if (f.periode === 'avenir' && s.date && s.date < today) return false;
      if (f.periode === 'passees' && !(s.date && s.date < today)) return false;
      if (/^\d{4}-\d{2}$/.test(f.periode || '') && !(s.date && s.date.startsWith(f.periode))) return false;
      if (q) {
        const mod = refs.modules[s.moduleId];
        const txt = [s.id, d.ecole && d.ecole.nom, d.texteClasses, s.note, mod && mod.libelle, (s.agentIds || []).map(id => refs.agents[id] && refs.agents[id].nom).join(' ')].join(' ');
        if (!sa(txt).includes(q)) return false;
      }
      return true;
    }));
  }

  // ------------------------------------------------------------------ Suivi
  /**
   * Recensement : état de chaque classe pour chaque action.
   * Une classe sans aucune séance est « sans séance » (recensée, pas encore programmée).
   * Si une classe a plusieurs séances pour une action, la séance non annulée l'emporte.
   */
  function recensement(db) {
    const priorite = { realise: 0, a_venir: 1, reporte: 2, a_planifier: 3, annule: 4 };
    const lignes = db.classes.map(c => {
      const etats = {};
      db.actions.forEach(a => {
        const liste = db.seances.filter(s => s.actionId === a.id && s.classeIds.includes(c.id))
          .sort((x, y) => priorite[x.statut] - priorite[y.statut]);
        etats[a.id] = liste.length ? { etat: liste[0].statut, seance: liste[0] } : null;
      });
      const aucune = Object.values(etats).every(e => !e);
      return { classe: c, etats, sansSeance: aucune };
    });
    const parAction = {};
    db.actions.forEach(a => {
      const t = { classes: 0, eleves: 0, a_planifier: 0, a_venir: 0, realise: 0, reporte: 0, annule: 0 };
      lignes.forEach(l => {
        const e = l.etats[a.id]; if (!e) return;
        t[e.etat] += 1;
        if (e.etat !== 'annule') { t.classes += 1; t.eleves += Number(l.classe.eleves) || 0; }
      });
      parAction[a.id] = t;
    });
    return { lignes, parAction, sansSeance: lignes.filter(l => l.sansSeance).length };
  }

  /** À relancer : séances à planifier, reportées, passées encore « à venir » (à clôturer). */
  function aRelancer(db, today) {
    return {
      aPlanifier: trier(db.seances.filter(s => s.statut === 'a_planifier')),
      reportees: trier(db.seances.filter(s => s.statut === 'reporte')),
      aCloturer: trier(db.seances.filter(s => s.statut === 'a_venir' && s.date && s.date < today))
    };
  }

  /** Feuille de route (R7) : séances « à venir » d'une période, éventuellement d'une équipe. */
  function feuilleDeRoute(db, debut, fin, equipeId) {
    return trier(db.seances.filter(s => s.statut === 'a_venir' && s.date && s.date >= debut && s.date <= fin && (!equipeId || s.equipeId === equipeId)));
  }

  /** Bilan (R3, R7) : séances réalisées d'une période et élèves sensibilisés. */
  function bilan(db, debut, fin) {
    const refs = refsDe(db);
    const liste = trier(db.seances.filter(s => s.statut === 'realise' && s.date && s.date >= debut && s.date <= fin));
    const parAction = {};
    let eleves = 0;
    liste.forEach(s => {
      const n = decrire(s, refs).eleves;
      eleves += n;
      parAction[s.actionId] = parAction[s.actionId] || { seances: 0, classes: 0, eleves: 0 };
      parAction[s.actionId].seances += 1;
      parAction[s.actionId].classes += s.classeIds.length;
      parAction[s.actionId].eleves += n;
    });
    return { liste, eleves, parAction };
  }

  PR.seancesRegles = {
    STATUTS, LIBELLES, ETATS, trier, niveauxAction, memeCreneau, validerSeance, tracer, changerStatut, statutsRapides,
    peutSupprimer, decrire, refsDe, filtrer, recensement, aRelancer, feuilleDeRoute, bilan
  };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
