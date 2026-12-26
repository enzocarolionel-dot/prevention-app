/*
 * Contrôle des données — fonctions pures (testées).
 * structure(db)  : forme de chaque fiche. Un fichier abîmé ou modifié à la main est refusé à l'entrée (import, autre appareil), avant de
 *                  remplacer quoi que ce soit ; c'est aussi ce qui garantit qu'aucun texte reçu ne peut être pris pour du code.
 * coherence(db)  : ce qui s'ouvre sans erreur mais mérite d'être corrigé (classe sans école, séance sans date…), montré dans Import / Export.
 */
(function (PR) {
  'use strict';

  const MAX = 12; // messages au plus : au-delà, le fichier entier est en cause
  const texte = v => v == null || typeof v === 'string';
  const nombre = v => v == null || (typeof v === 'number' && isFinite(v));
  const vraiFaux = v => v == null || typeof v === 'boolean';
  const identifiant = v => typeof v === 'string' && /^[^<>"`&\u0000-\u001f]{1,120}$/.test(v) && !(v in {}); // « constructor »… sont des noms réservés
  const renvoi = v => v == null || v === '' || identifiant(v);
  const renvois = v => v == null || (Array.isArray(v) && v.every(identifiant));
  const jourExiste = v => { const d = new Date(v + 'T12:00:00Z'); return /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(d) && d.toISOString().slice(0, 10) === v; };
  const date = v => v == null || v === '' || (typeof v === 'string' && jourExiste(v));
  const heure = v => v == null || v === '' || (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v));
  const annee = v => typeof v === 'string' && /^\d{4}-\d{4}$/.test(v) && Number(v.slice(5)) === Number(v.slice(0, 4)) + 1;
  const parmi = liste => v => v == null || v === '' || liste().includes(v);
  const objet = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const textesDe = (...cles) => v => v == null || (objet(v) && cles.every(k => texte(v[k])));
  const historique = v => v == null || (Array.isArray(v) && v.every(h => objet(h) && ['le', 'champ', 'de', 'vers'].every(k => texte(h[k]))));

  /** Adresse où le code QR envoie le téléphone : https seulement, sans identifiant caché devant le nom du site. */
  const adresseSure = v => typeof v === 'string' && /^https:\/\/[\w.-]+\/[\w./~-]*$/.test(v);

  // Champs contrôlés ; un champ absent de cette liste n'est ni affiché ni calculé par l'application.
  const LIBRES = (...cles) => Object.fromEntries(cles.map(k => [k, texte]));
  const FORMES = {
    actions: ['Action', LIBRES('code', 'libelle', 'niveaux')],
    modules: ['Module', Object.assign(LIBRES('libelle', 'abrege'), { action: renvoi })],
    ecoles: ['École', Object.assign(LIBRES('uai', 'nom', 'educationPrioritaire', 'secteur', 'adresse', 'codePostal', 'telephone', 'email', 'directeur', 'notes', 'source'),
      { type: parmi(() => Object.keys(PR.referentiel.TYPES)), statut: parmi(() => ['public', 'prive']), lat: nombre, lon: nombre, actif: vraiFaux })],
    agents: ['Agent', Object.assign(LIBRES('nom', 'prenom', 'grade', 'matricule', 'telephone', 'notes'), { equipeId: renvoi, actif: vraiFaux })],
    equipes: ['Équipe', LIBRES('libelle', 'groupe')],
    codes: ['Code du planning', Object.assign(LIBRES('libelle'), { categorie: parmi(() => Object.keys(PR.agentsRegles.CATEGORIES)) })],
    classes: ['Classe', { ecoleId: renvoi, annee: texte, niveau: texte, eleves: nombre, enseignant: v => objet(v) && textesDe('civilite', 'nom', 'prenom', 'telephone', 'email')(v), aConfirmer: vraiFaux, origineId: renvoi }],
    seances: ['Séance', { annee: texte, classeIds: v => Array.isArray(v) && v.every(identifiant), actionId: renvoi, moduleId: renvoi, date, heure, equipeId: renvoi, agentIds: renvois,
      statut: v => ['a_planifier', 'a_venir', 'realise', 'reporte', 'annule'].includes(v), note: texte, historique }],
    statuts: ['Statut', LIBRES('libelle')],
    documents: ['Outil', Object.assign(LIBRES('titre', 'annee', 'chemin', 'notes', 'source'), { type: renvoi, groupe: renvoi, etat: renvoi, actionId: renvoi, moduleId: renvoi, modeleId: renvoi, taille: nombre, date, annuel: vraiFaux, donneesPerso: vraiFaux, actif: vraiFaux,
      fichier: v => v == null || PR.documentsRegles.fichierValide(v) })], // document importé : son nom de dépôt ne doit pas pouvoir désigner autre chose dans Dropbox
    planning: ['Planning', { agents: v => objet(v) && Object.keys(v).every(identifiant) && Object.values(v).every(l => Array.isArray(l) && l.length <= 31 && l.every(texte)) }]
  };
  const LIBELLES = { classeIds: 'classes', actionId: 'action', moduleId: 'module', equipeId: 'équipe', agentIds: 'agents', ecoleId: 'école', eleves: 'effectif', categorie: 'catégorie', agents: 'jours', annee: 'année' };

  function structure(db) {
    const l = [], dire = t => { if (l.length < MAX) l.push(t); };
    const fiches = (liste, c, ou = '') => {
      const [nom, champs] = FORMES[c], vus = new Set();
      if (!Array.isArray(liste)) { dire('Liste manquante : ' + c + ou); return; }
      liste.forEach((x, i) => {
        if (!objet(x) || !identifiant(x.id)) { dire(nom + ' n° ' + (i + 1) + ou + ' : fiche illisible'); return; }
        if (vus.has(x.id)) dire(nom + ' ' + x.id + ou + ' : présente deux fois');
        vus.add(x.id);
        Object.keys(champs).forEach(k => { if (!champs[k](x[k])) dire(nom + ' ' + x.id + ou + ' : ' + (LIBELLES[k] || k) + ' illisible'); });
        ['creeLe', 'modifieLe'].forEach(k => { if (!texte(x[k])) dire(nom + ' ' + x.id + ou + ' : date de modification illisible'); });
      });
    };
    if (!objet(db)) return ['Fichier illisible'];
    if (!annee(db.annee)) dire('Année affichée illisible');
    Object.keys(FORMES).forEach(c => fiches(db[c], c));
    (db.planning || []).forEach(m => { if (objet(m) && !/^\d{4}-(0[1-9]|1[0-2])$/.test(m.id)) dire('Planning : mois illisible'); });
    if (!Array.isArray(db.archives)) dire('Liste manquante : autres années');
    else db.archives.forEach(a => { if (!objet(a) || !annee(a.id)) dire('Autre année illisible'); else { fiches(a.classes, 'classes', ' (' + a.id + ')'); fiches(a.seances, 'seances', ' (' + a.id + ')'); } });
    const s = db.service;
    if (s != null && !(textesDe('titre', 'nom', 'ville', 'pole', 'designation', 'dossierDropbox')(s) && textesDe('objet', 'fin')(s.message))) dire('Identité du service illisible');
    const adresse = objet(db.reglages) ? db.reglages.adresseTelephone : '';
    if (db.reglages != null && !objet(db.reglages)) dire('Réglages illisibles');
    else if (adresse && !adresseSure(adresse)) dire('Adresse de l\'application du téléphone refusée');
    if (db.meta != null && !objet(db.meta)) dire('Fiche technique illisible');
    return l;
  }

  /** Refuse des données illisibles avec une phrase claire. */
  function exiger(db) {
    const l = structure(db);
    if (l.length) throw Object.assign(new Error('données abîmées, rien n\'a été modifié (' + l.slice(0, 3).join(' ; ') + (l.length > 3 ? ' ; …' : '') + ')'), { details: l });
    return db;
  }

  /** Points à corriger : [{ texte, lien }]. Toutes les années sont vérifiées ; le lien mène à la fiche quand elle est affichée. */
  function coherence(db) {
    const r = [], ids = c => new Set(db[c].map(x => x.id)), ecoles = ids('ecoles'), agents = ids('agents'), equipes = ids('equipes'), actions = ids('actions'), fr = d => d.split('-').reverse().join('/');
    const modules = PR.stats.indexBy(db.modules), noms = PR.stats.indexBy(db.ecoles), A = PR.agentsRegles;
    const dire = (texte, lien) => r.push({ texte, lien: lien || '' });
    db.modules.forEach(m => { if (!actions.has(m.action)) dire('Module « ' + (m.libelle || m.id) + ' » : action inconnue'); });
    db.agents.forEach(a => { if (a.equipeId && !equipes.has(a.equipeId)) dire('Agent ' + (a.nom || a.id) + ' : équipe inconnue', '#/agents?id=' + encodeURIComponent(a.id)); });
    PR.annees.liste(db).forEach(an => {
      const classes = PR.stats.indexBy(an.classes), b = PR.annees.bornes(an.id), suite = an.affichee ? '' : ' (' + an.id + ')', prises = new Map();
      an.classes.forEach(c => {
        const nom = 'Classe ' + (c.niveau || '?') + ' ' + (c.enseignant.nom || '') + (noms[c.ecoleId] ? ', ' + noms[c.ecoleId].nom : '') + suite, lien = an.affichee && ecoles.has(c.ecoleId) ? '#/ecoles?id=' + encodeURIComponent(c.ecoleId) : '';
        if (!ecoles.has(c.ecoleId)) dire(nom + ' : école inconnue', lien);
        if (!PR.referentiel.normaliserNiveau(c.niveau)) dire(nom + ' : niveau absent', lien);
        if (!(c.eleves > 0)) dire(nom + ' : effectif absent', lien);
      });
      an.seances.forEach(s => {
        const nom = 'Séance ' + s.id + (s.date ? ' du ' + fr(s.date) : '') + suite, lien = an.affichee ? '#/seances?id=' + encodeURIComponent(s.id) : '', m = modules[s.moduleId];
        if (!s.classeIds.length) dire(nom + ' : aucune classe', lien); else if (s.classeIds.some(id => !classes[id])) dire(nom + ' : classe inconnue', lien);
        if (!actions.has(s.actionId) || !m) dire(nom + ' : action ou module inconnu', lien); else if (m.action !== s.actionId) dire(nom + ' : le module ne correspond pas à l\'action', lien);
        if (s.equipeId && !equipes.has(s.equipeId)) dire(nom + ' : équipe inconnue', lien);
        if ((s.agentIds || []).some(id => !agents.has(id))) dire(nom + ' : agent inconnu', lien);
        if (!s.date && (s.statut === 'a_venir' || s.statut === 'realise')) dire(nom + ' : date absente', lien);
        if (s.date && (s.date < b.debut || s.date > b.fin)) dire(nom + ' : date en dehors de l\'année scolaire ' + an.id, lien);
        if (s.statut !== 'annule') s.classeIds.forEach(id => { const k = id + ' ' + s.actionId, autre = prises.get(k); if (autre) dire(nom + ' : même classe et même action que la séance ' + autre, lien); else prises.set(k, s.id); });
      });
    });
    const codes = new Set(); let courts = 0;
    db.planning.forEach(m => Object.entries(m.agents).forEach(([id, jours]) => {
      if (!agents.has(id)) codes.add('agent ' + id);
      if (jours.length !== A.joursDuMois(m.id)) courts++;
      jours.forEach(c => { if (c && A.categorieCode(c, db.codes) === 'inconnu') codes.add('code « ' + c + ' »'); });
    }));
    if (codes.size) dire('Planning, éléments non reconnus : ' + [...codes].slice(0, 6).join(', ') + (codes.size > 6 ? '…' : ''), '#/agents?vue=planning');
    if (courts) dire('Planning : ' + courts + ' mois incomplet' + (courts > 1 ? 's' : ''), '#/agents?vue=planning');
    return r;
  }

  PR.controle = { structure, exiger, coherence, adresseSure };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
