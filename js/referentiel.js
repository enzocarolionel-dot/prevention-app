/*
 * Référentiel écoles & classes — règles métier, fonctions pures (testées).
 */
(function (PR) {
  'use strict';

  const NIVEAUX = ['TPS', 'PS', 'MS', 'GS', 'CP', 'CE1', 'CE2', 'CM1', 'CM2'];
  const NIVEAUX_MATERNELLE = ['TPS', 'PS', 'MS', 'GS'];

  const TYPES = {
    elementaire: 'Élémentaire',
    maternelle: 'Maternelle',
    primaire: 'Primaire'
  };

  // « CE1 / CE2 », « ce1/ce2 », ["CE1","CE2"] → "CE1/CE2" (ordre scolaire, sans doublon)
  function normaliserNiveau(v) {
    const parts = (Array.isArray(v) ? v : String(v || '').split(/[\/,;\s]+/))
      .map(x => String(x).trim().toUpperCase()).filter(Boolean);
    const valides = NIVEAUX.filter(n => parts.includes(n));
    return valides.join('/');
  }

  function niveauxDe(classe) { return normaliserNiveau(classe.niveau).split('/').filter(Boolean); }

  function normaliserTelephone(t) {
    let d = String(t || '').replace(/\D/g, '');
    if (d.startsWith('33') && d.length === 11) d = '0' + d.slice(2);
    if (d.length === 9) d = '0' + d;
    return d.length === 10 ? d.match(/../g).join(' ') : null;
  }

  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;

  /** Valide et normalise une classe. Retourne { ok, valeur, erreurs }. */
  function validerClasse(input, ecole) {
    const erreurs = {};
    const niveau = normaliserNiveau(input.niveau);
    if (!niveau) erreurs.niveau = 'Choisir au moins un niveau.';
    else if (ecole && ecole.type === 'maternelle' && niveau.split('/').some(n => !NIVEAUX_MATERNELLE.includes(n))) {
      erreurs.niveau = 'Une école maternelle n\'accueille que des niveaux TPS à GS.';
    } else if (ecole && ecole.type === 'elementaire' && niveau.split('/').some(n => NIVEAUX_MATERNELLE.includes(n))) {
      erreurs.niveau = 'Une école élémentaire n\'accueille que des niveaux CP à CM2.';
    }
    const eleves = Number(input.eleves);
    if (!Number.isInteger(eleves) || eleves < 1 || eleves > 40) erreurs.eleves = 'Effectif entre 1 et 40 (chiffre seul).';
    const ens = input.enseignant || {};
    const nom = String(ens.nom || '').trim().toUpperCase();
    if (!nom) erreurs.nom = 'Nom de l\'enseignant obligatoire.';
    let telephone = '';
    if (String(ens.telephone || '').trim()) {
      telephone = normaliserTelephone(ens.telephone);
      if (!telephone) { erreurs.telephone = 'Numéro à 10 chiffres attendu.'; telephone = ''; }
    }
    const email = String(ens.email || '').trim();
    if (email && !EMAIL_RE.test(email)) erreurs.email = 'Adresse e-mail invalide.';
    const prenom = String(ens.prenom || '').trim();
    const valeur = Object.assign({}, input, {
      niveau, eleves,
      enseignant: { civilite: ens.civilite === 'M.' ? 'M.' : 'Mme', nom, prenom: prenom ? prenom[0].toUpperCase() + prenom.slice(1) : '', telephone, email }
    });
    return { ok: Object.keys(erreurs).length === 0, valeur, erreurs };
  }

  /** Valide et normalise une école. classes = classes déjà rattachées (un type incompatible est refusé). */
  function validerEcole(input, classes) {
    const erreurs = {};
    const nom = String(input.nom || '').trim();
    if (!nom) erreurs.nom = 'Nom obligatoire.';
    if (!TYPES[input.type]) erreurs.type = 'Type invalide.';
    else {
      const bloquantes = (classes || []).filter(c => validerClasse(c, { type: input.type }).erreurs.niveau);
      if (bloquantes.length) erreurs.type = 'Type incompatible avec ' + bloquantes.length + ' classe(s) : ' + bloquantes.map(c => c.niveau + ' ' + ((c.enseignant || {}).nom || '')).join(', ') + '.';
    }
    let telephone = '';
    if (String(input.telephone || '').trim()) {
      telephone = normaliserTelephone(input.telephone);
      if (!telephone) { erreurs.telephone = 'Numéro à 10 chiffres attendu.'; telephone = ''; }
    }
    const email = String(input.email || '').trim();
    if (email && !EMAIL_RE.test(email)) erreurs.email = 'Adresse e-mail invalide.';
    const cp = String(input.codePostal || '').trim();
    if (cp && !/^\d{5}$/.test(cp)) erreurs.codePostal = 'Code postal à 5 chiffres.';
    const valeur = Object.assign({}, input, {
      nom, telephone, email, codePostal: cp,
      statut: input.statut === 'prive' ? 'prive' : 'public',
      secteur: String(input.secteur || '').trim(),
      adresse: String(input.adresse || '').trim(),
      directeur: String(input.directeur || '').trim(),
      notes: String(input.notes || '').trim(),
      actif: input.actif !== false
    });
    return { ok: Object.keys(erreurs).length === 0, valeur, erreurs };
  }

  /** Prochain identifiant libre : prefix + numéro sur 2 chiffres minimum (C31, C32…). */
  /** Identité du service, prête à afficher (nom complet, « de la ville », « à la ville »). Vide si elle n'est pas encore connue. */
  function service(db) {
    const s = db.service || {}, ville = s.ville || '', de = ville ? (/^[aeiouyàâéèêëîïôùû]/i.test(ville) ? 'd\'' : 'de ') + ville : '';
    return { titre: s.titre || 'Prévention', nom: s.nom || '', pole: s.pole || '', ville, de, a: ville ? 'à ' + ville : '', complet: [s.nom, de].filter(Boolean).join(' '), designation: s.designation || 'notre service', message: s.message || {}, dossierDropbox: s.dossierDropbox || '' };
  }

  function nouvelId(prefix, liste) {
    const re = new RegExp('^' + prefix + '(\\d+)$');
    const max = liste.reduce((m, x) => { const r = re.exec(x.id); return r ? Math.max(m, Number(r[1])) : m; }, 0);
    return prefix + String(max + 1).padStart(2, '0');
  }

  /** Une classe ne peut être supprimée que si aucune séance ne la référence. */
  function seancesDeClasse(classeId, seances) { return seances.filter(s => s.classeIds.includes(classeId)); }

  /** Une école ne peut être supprimée que si elle est saisie à la main et sans classe. */
  function peutSupprimerEcole(ecole, classes) {
    if (ecole.source === 'annuaire') return { ok: false, raison: 'École de l\'annuaire officiel : la désactiver plutôt que la supprimer.' };
    if (classes.some(c => c.ecoleId === ecole.id)) return { ok: false, raison: 'Des classes sont rattachées à cette école.' };
    return { ok: true };
  }

  /** Synthèse par école : classes, élèves, séances (toutes, réalisées), actions. */
  function syntheseEcoles(db) {
    const parEcole = {};
    db.ecoles.forEach(e => { parEcole[e.id] = { classes: 0, eleves: 0, seances: 0, realisees: 0, actions: new Set() }; });
    const classeEcole = {};
    db.classes.forEach(c => {
      classeEcole[c.id] = c.ecoleId;
      const p = parEcole[c.ecoleId]; if (!p) return;
      p.classes += 1; p.eleves += Number(c.eleves) || 0;
    });
    db.seances.forEach(s => {
      const ecoleId = classeEcole[s.classeIds[0]];
      const p = parEcole[ecoleId]; if (!p) return;
      p.seances += 1;
      if (s.statut === 'realise') p.realisees += 1;
      p.actions.add(s.actionId);
    });
    return parEcole;
  }

  /** Filtre d'écoles (recherche plein texte insensible aux accents). */
  function sansAccent(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function filtrerEcoles(ecoles, f, synthese) {
    const q = sansAccent(f.q || '').trim();
    return ecoles.filter(e => {
      if (f.type && e.type !== f.type) return false;
      if (f.statut && e.statut !== f.statut) return false;
      if (f.secteur && e.secteur !== f.secteur) return false;
      if (f.ep && !(f.ep === 'oui' ? e.educationPrioritaire : !e.educationPrioritaire)) return false;
      if (f.inscrites && !(synthese[e.id] && synthese[e.id].classes > 0)) return false;
      if (q && !sansAccent([e.nom, e.secteur, e.adresse, e.uai, e.directeur].join(' ')).includes(q)) return false;
      return true;
    });
  }

  PR.referentiel = {
    NIVEAUX, NIVEAUX_MATERNELLE, TYPES,
    normaliserNiveau, niveauxDe, normaliserTelephone,
    validerClasse, validerEcole, nouvelId, service, seancesDeClasse, peutSupprimerEcole,
    syntheseEcoles, filtrerEcoles, sansAccent
  };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
