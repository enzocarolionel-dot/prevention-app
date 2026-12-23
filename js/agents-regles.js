/*
 * Agents, équipes et planning — règles métier, fonctions pures (testées).
 * Un agent est « en service » un jour donné si son code planning est un horaire,
 * « P routière » ou des heures supplémentaires. Repos, congés, absences et formations
 * le rendent indisponible pour une séance.
 */
(function (PR) {
  'use strict';

  const CATEGORIES = {
    prevention: { libelle: 'Prévention routière', disponible: true },
    service:    { libelle: 'En service',          disponible: true },
    repos:      { libelle: 'Repos',               disponible: false },
    conge:      { libelle: 'Congé',               disponible: false },
    absence:    { libelle: 'Absence',             disponible: false },
    formation:  { libelle: 'Formation',           disponible: false },
    inconnu:    { libelle: 'Non renseigné',       disponible: false }
  };

  const HORAIRE_RE = /^\d{1,2}h(\d{2})?\/\d{1,2}h(\d{2})?$/;

  /**
   * Catégorie d'un code planning. Accepte « HS 7h/13h », « CA 8h/12h » :
   * un code suivi d'un horaire garde la catégorie du code (mode d'emploi du planning).
   */
  function categorieCode(code, codes) {
    const c = String(code || '').trim();
    if (!c) return 'inconnu';
    if (HORAIRE_RE.test(c)) return 'service';
    const ref = (codes || []).find(x => x.id === c)
      || (codes || []).filter(x => c.startsWith(x.id + ' ')).sort((a, b) => b.id.length - a.id.length)[0];
    return ref && CATEGORIES[ref.categorie] ? ref.categorie : 'inconnu';
  }

  function estDisponible(code, codes) { return CATEGORIES[categorieCode(code, codes)].disponible; }

  function libelleCode(code, codes) {
    const ref = (codes || []).find(x => x.id === code);
    if (ref) return ref.libelle;
    if (HORAIRE_RE.test(String(code || ''))) return 'Service ' + code.replace('/', ' – ');
    return code || 'Non renseigné';
  }

  /** Code planning d'un agent pour une date ISO ('' si hors planning). */
  function codeAgent(planning, agentId, iso) {
    if (!iso) return '';
    const mois = planning.find(m => m.id === iso.slice(0, 7));
    const jours = mois && mois.agents[agentId];
    return jours ? (jours[Number(iso.slice(8, 10)) - 1] || '') : '';
  }

  function joursDuMois(idMois) {
    const [y, m] = idMois.split('-').map(Number);
    return new Date(y, m, 0).getDate();
  }

  /** Modifie le code d'un agent pour une date ; retourne l'enregistrement mensuel mis à jour (copie). */
  function definirCode(planning, agentId, iso, code) {
    const id = iso.slice(0, 7);
    const existant = planning.find(m => m.id === id);
    const mois = existant ? JSON.parse(JSON.stringify(existant)) : { id, agents: {} };
    if (!mois.agents[agentId]) mois.agents[agentId] = Array(joursDuMois(id)).fill('');
    mois.agents[agentId][Number(iso.slice(8, 10)) - 1] = String(code || '').trim();
    return mois;
  }

  const jourSuivant = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); };
  /**
   * Même code du premier au dernier jour (congé, formation, absence). Comme dans le planning du service, les jours de repos ne changent pas,
   * sauf si le nouveau code est lui-même un repos. Retourne les mois modifiés (copies), les jours changés et les jours de repos laissés.
   */
  function definirPeriode(db, agentId, debut, fin, code) {
    const mois = new Map(), garder = fin > debut && categorieCode(code, db.codes) !== 'repos', r = { jours: 0, repos: 0 };
    for (let j = debut; j <= fin; j = jourSuivant(j)) {
      const id = j.slice(0, 7), plan = mois.has(id) ? [mois.get(id)] : db.planning;
      if (garder && categorieCode(codeAgent(plan, agentId, j), db.codes) === 'repos') { r.repos++; continue; }
      mois.set(id, definirCode(plan, agentId, j, code)); r.jours++;
    }
    return Object.assign(r, { mois: [...mois.values()] });
  }

  const agentsEquipe = (db, equipeId) => db.agents.filter(a => a.equipeId === equipeId && a.actif !== false);

  /**
   * Alertes d'affectation d'une séance datée :
   * - agent affecté qui n'est pas en service ce jour-là ;
   * - moins de 2 agents affectés (binôme minimum) ;
   * - agent affecté hors de l'équipe prévue (information).
   */
  function alertesSeance(seance, db) {
    const alertes = [];
    if (!seance.date || seance.statut === 'annule' || seance.statut === 'realise') return alertes;
    const agents = PR.stats.indexBy(db.agents);
    (seance.agentIds || []).forEach(id => {
      const ag = agents[id];
      if (!ag) { alertes.push({ niveau: 'erreur', agentId: id, texte: 'Agent inconnu (' + id + ')' }); return; }
      const code = codeAgent(db.planning, id, seance.date);
      if (!code) alertes.push({ niveau: 'info', agentId: id, texte: ag.nom + ' : planning non renseigné ce jour' });
      else if (!estDisponible(code, db.codes)) alertes.push({ niveau: 'erreur', agentId: id, texte: ag.nom + ' indisponible : ' + libelleCode(code, db.codes) });
      if (seance.equipeId && ag.equipeId !== seance.equipeId) alertes.push({ niveau: 'info', agentId: id, texte: ag.nom + ' hors équipe prévue' });
    });
    if ((seance.agentIds || []).length < 2) alertes.push({ niveau: 'erreur', texte: 'Binôme incomplet : ' + (seance.agentIds || []).length + ' agent affecté' });
    return alertes;
  }

  /** Disponibilité de tous les agents actifs pour une date (pour le choix d'affectation). */
  function disponibilites(db, iso) {
    return db.agents.filter(a => a.actif !== false).map(a => {
      const code = codeAgent(db.planning, a.id, iso);
      return { agent: a, code, categorie: categorieCode(code, db.codes), disponible: !!code && estDisponible(code, db.codes) };
    });
  }

  /** Séances d'un agent (triées) et nombre de séances réalisées. */
  function seancesAgent(db, agentId) {
    const liste = db.seances.filter(s => (s.agentIds || []).includes(agentId))
      .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
    return { liste, realisees: liste.filter(s => s.statut === 'realise').length };
  }

  /** Compte des codes d'un agent sur une période [debut, fin] (ISO inclus). */
  function bilanAgent(db, agentId, debut, fin) {
    const parCategorie = {};
    db.planning.forEach(m => {
      const jours = m.agents[agentId]; if (!jours) return;
      jours.forEach((code, i) => {
        const iso = m.id + '-' + String(i + 1).padStart(2, '0');
        if (iso < debut || iso > fin) return;
        const cat = categorieCode(code, db.codes);
        parCategorie[cat] = (parCategorie[cat] || 0) + 1;
      });
    });
    return parCategorie;
  }

  const EQUIPES_VALIDES = db => new Set(db.equipes.map(e => e.id));

  /** Valide et normalise un agent. */
  function validerAgent(input, db) {
    const erreurs = {};
    const nom = String(input.nom || '').trim().toUpperCase();
    if (!nom) erreurs.nom = 'Nom obligatoire.';
    else if (db.agents.some(a => a.nom === nom && a.id !== input.id)) erreurs.nom = 'Un agent porte déjà ce nom.';
    const equipeId = input.equipeId || '';
    if (equipeId && !EQUIPES_VALIDES(db).has(equipeId)) erreurs.equipeId = 'Équipe inconnue.';
    let telephone = '';
    if (String(input.telephone || '').trim()) {
      telephone = PR.referentiel.normaliserTelephone(input.telephone);
      if (!telephone) { erreurs.telephone = 'Numéro à 10 chiffres attendu.'; telephone = ''; }
    }
    const prenom = String(input.prenom || '').trim();
    const valeur = Object.assign({}, input, {
      nom, equipeId, telephone,
      prenom: prenom ? prenom[0].toUpperCase() + prenom.slice(1) : '',
      grade: String(input.grade || '').trim(),
      matricule: String(input.matricule || '').trim(),
      notes: String(input.notes || '').trim(),
      actif: input.actif !== false
    });
    return { ok: Object.keys(erreurs).length === 0, valeur, erreurs };
  }

  /** Un agent affecté à des séances ne peut pas être supprimé (le désactiver). */
  function peutSupprimerAgent(agentId, db) {
    const n = PR.annees.toutes(db, 'seances').filter(s => (s.agentIds || []).includes(agentId)).length;
    return n ? { ok: false, raison: n + ' séance(s) lui sont affectées : le désactiver plutôt que le supprimer.' } : { ok: true };
  }

  /** Nom affiché d'un agent : « NOM Prénom » ou « NOM ». */
  const nomAgent = a => a ? (a.nom + (a.prenom ? ' ' + a.prenom : '')) : '?';

  PR.agentsRegles = {
    CATEGORIES, categorieCode, estDisponible, libelleCode, codeAgent, joursDuMois, definirCode, definirPeriode,
    agentsEquipe, alertesSeance, disponibilites, seancesAgent, bilanAgent, validerAgent, peutSupprimerAgent, nomAgent
  };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
