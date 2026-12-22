/*
 * Bibliothèque d'outils — règles métier, fonctions pures (testées).
 * Un outil est un LIEN vers un fichier (chemin relatif au dossier des documents du service)
 * ou une adresse web. Aucun fichier n'est copié, déplacé ni supprimé par l'application.
 */
(function (PR) {
  'use strict';

  const TYPES = {
    deroule: 'Déroulé / fiche pédagogique', evaluation: 'Évaluation', parents: 'Mot aux parents', exercice: 'Exercices',
    presentation: 'Présentation', interactif: 'Page interactive', video: 'Vidéo', affiche: 'Affiche', diplome: 'Diplôme / permis',
    livret: 'Livret / guide', courrier: 'Courrier / message', tableau: 'Tableau de suivi', dossier: 'Dossier', autre: 'Autre'
  };
  const GROUPES = { modele: 'Modèle', ressource: 'Ressource pédagogique', archive: 'Archive' };
  const ETATS = { pret: 'Prêt', a_adapter: 'À adapter' };
  const ANNEE_RE = /^(\d{4})-(\d{4})$/;

  const anneeValide = a => { const m = ANNEE_RE.exec(a || ''); return !!m && Number(m[2]) === Number(m[1]) + 1; };
  const estWeb = c => /^https?:\/\//i.test(c || '');
  const barres = c => String(c || '').replace(/\\/g, '/');
  const estAbsolu = c => /^[a-z]:\//i.test(c) || c.startsWith('//');

  /** Nettoie un dossier racine : guillemets de « Copier en tant que chemin », barres, barre finale. */
  function nettoyerRacine(r) { return barres(String(r || '').trim().replace(/^"|"$/g, '').trim()).replace(/\/+$/, ''); }

  /** Chemin saisi → chemin enregistré : relatif si le fichier est dans le dossier racine. */
  function normaliserChemin(chemin, racine) {
    const c = String(chemin || '').trim().replace(/^"|"$/g, '').trim();
    if (!c || estWeb(c)) return c;
    const p = barres(c), r = nettoyerRacine(racine);
    if (r && p.toLowerCase().startsWith(r.toLowerCase() + '/')) return p.slice(r.length + 1);
    return p;
  }

  /** Chemin complet à ouvrir ('' si le dossier racine est inconnu). */
  function cheminComplet(doc, racine) {
    const c = barres(doc.chemin);
    if (!c || estWeb(c) || estAbsolu(c)) return c;
    const r = nettoyerRacine(racine);
    return r ? r + '/' + c : '';
  }

  /** Adresse d'ouverture : https://… ou file:///… ('' si impossible). Seuls ces deux types sont produits. */
  function lien(doc, racine) {
    const c = cheminComplet(doc, racine);
    if (!c) return '';
    if (estWeb(c)) { try { return new URL(c).href; } catch (e) { return ''; } }
    if (!/^[a-z]:\//i.test(c)) return '';
    return 'file:///' + c.split('/').map((s, i) => i === 0 ? s : encodeURIComponent(s)).join('/');
  }

  /** Adresse du même fichier sur le site de Dropbox, pour le téléphone ('' si le fichier n'est pas dans le Dropbox du service). dossier : service.dossierDropbox. */
  function lienDropbox(doc, dossier) {
    const c = barres(doc.chemin);
    if (!c || estWeb(c)) return lien(doc, '');
    if (!dossier || estAbsolu(c)) return '';
    const p = (dossier + '/' + c).split('/').filter(Boolean), fichier = extension(doc) ? p.pop() : '';
    return 'https://www.dropbox.com/home/' + p.map(encodeURIComponent).join('/') + (fichier ? '?preview=' + encodeURIComponent(fichier) : '');
  }

  /** Chemin Windows à coller dans l'Explorateur. */
  function cheminWindows(doc, racine) { const c = cheminComplet(doc, racine); return estWeb(c) ? c : c.replace(/\//g, '\\'); }

  function extension(doc) {
    if (estWeb(doc.chemin)) return 'web';
    const m = /\.([a-z0-9]{1,5})$/i.exec(doc.chemin || '');
    return m ? m[1].toLowerCase() : '';
  }

  /** Valide et normalise un outil. Retourne { ok, valeur, erreurs }. */
  function valider(input, db, racine) {
    const erreurs = {};
    const titre = String(input.titre || '').trim();
    if (!titre) erreurs.titre = 'Titre obligatoire.';
    if (!TYPES[input.type]) erreurs.type = 'Choisir un type.';
    if (!GROUPES[input.groupe]) erreurs.groupe = 'Choisir un classement.';
    const annee = String(input.annee || '').trim();
    if (annee && !anneeValide(annee)) erreurs.annee = 'Année au format 2026-2027.';
    const module = db.modules.find(m => m.id === input.moduleId);
    if (input.moduleId && !module) erreurs.moduleId = 'Module inconnu.';
    const actionId = module ? module.action : (input.actionId || '');
    if (actionId && !db.actions.some(a => a.id === actionId)) erreurs.moduleId = 'Action inconnue.';
    const etat = input.etat === 'a_adapter' ? 'a_adapter' : 'pret';
    const chemin = normaliserChemin(input.chemin, racine);
    if (!chemin) { if (etat === 'pret') erreurs.chemin = 'Indiquer le fichier ou l\'adresse web (ou laisser « À adapter »).'; }
    else if (!estWeb(chemin) && /^[a-z][a-z0-9+.-]+:/i.test(chemin)) erreurs.chemin = 'Seuls un fichier du PC ou une adresse https:// sont acceptés.';
    else if (chemin.split('/').includes('..')) erreurs.chemin = 'Chemin invalide (« .. » interdit).';
    else if (db.documents.some(d => d.id !== input.id && d.actif !== false && d.chemin.toLowerCase() === chemin.toLowerCase())) erreurs.chemin = 'Ce fichier est déjà dans la bibliothèque.';
    const valeur = Object.assign({}, input, {
      titre, annee, chemin, etat, actionId, moduleId: module ? module.id : '',
      annuel: !!input.annuel, donneesPerso: !!input.donneesPerso, notes: String(input.notes || '').trim(), actif: input.actif !== false
    });
    return { ok: Object.keys(erreurs).length === 0, valeur, erreurs };
  }

  /** Documents de référence : modèles rangés dans un dossier « Actions finalisées … » (celui de 2026-2027, puis des années suivantes). */
  const estReference = d => d.groupe === 'modele' && PR.referentiel.sansAccent(d.chemin || '').includes('actions finalis');

  /** Document que l'application refait avec les séances du jour : page « Documents de l'année », 'mobilipass' (Excel), ou ''. */
  function versionAJour(d) {
    const nom = estReference(d) ? PR.referentiel.sansAccent(d.chemin.split('/').pop()) : '';
    return (/^(interventions|recapitulatif|messages)/.exec(nom) || [/^(mobilipass|planning_agents)/.test(nom) ? 'mobilipass' : ''])[0];
  }

  /** Filtre : f = { q, groupe ('reference' : documents de référence), type, module, annee, etat, masques }. Un outil sans module convient à tous les modules de son action. */
  function filtrer(documents, f, modules) {
    const sa = PR.referentiel.sansAccent;
    const mots = sa(f.q || '').split(/\s+/).filter(Boolean);
    const mod = (modules || []).find(m => m.id === f.module);
    return documents.filter(d => {
      if ((d.actif === false) !== !!f.masques) return false;
      if (f.groupe === 'reference' ? !estReference(d) : f.groupe && d.groupe !== f.groupe) return false;
      if (f.type && d.type !== f.type) return false;
      if (f.annee && d.annee !== f.annee) return false;
      if (f.etat && d.etat !== f.etat) return false;
      if (f.module && d.moduleId !== f.module && !(mod && !d.moduleId && (!d.actionId || d.actionId === mod.action))) return false;
      if (mots.length) {
        const txt = sa([d.titre, TYPES[d.type], d.notes, d.chemin.split('/').pop()].join(' ')) /* pas les dossiers : « sécurité » trouverait tout */;
        if (!mots.every(m => txt.includes(m))) return false;
      }
      return true;
    }).sort((a, b) => (b.etat === 'a_adapter') - (a.etat === 'a_adapter') || Object.keys(GROUPES).indexOf(a.groupe) - Object.keys(GROUPES).indexOf(b.groupe) || estReference(b) - estReference(a) || !!versionAJour(b) - !!versionAJour(a)
      || a.titre.localeCompare(b.titre, 'fr', { numeric: true }));
  }

  /** Outils de base manquants par module, pour une année : évaluation et mot aux parents créés par le service. */
  function manques(db, annee) {
    const res = [];
    db.modules.forEach(m => ['evaluation', 'parents'].forEach(type => {
      const liste = db.documents.filter(d => d.actif !== false && d.moduleId === m.id && d.type === type);
      if (liste.some(d => d.groupe === 'modele' && d.annee === annee)) return;
      res.push({ moduleId: m.id, type, ressource: liste.some(d => d.groupe === 'ressource') });
    }));
    return res;
  }

  /** Identifiant d'un outil ajouté à la main ou repris (DM01, DM02…). */
  const nouvelId = documents => PR.referentiel.nouvelId('DM', documents);

  /** Reprend un modèle pour une autre année : fiche « à adapter », sans fichier ; le modèle d'origine ne change pas. */
  function reprendre(doc, annee, documents) {
    if (!anneeValide(annee)) return { ok: false, raison: 'Année invalide.' };
    const origine = doc.modeleId || doc.id;
    if (doc.annee === annee) return { ok: false, raison: 'Cet outil est déjà celui de ' + annee + '.' };
    if (documents.some(d => d.annee === annee && d.modeleId === origine && d.actif !== false)) return { ok: false, raison: 'Déjà repris pour ' + annee + '.' };
    return { ok: true, valeur: {
      id: nouvelId(documents), titre: doc.titre, type: doc.type, groupe: 'modele', actionId: doc.actionId, moduleId: doc.moduleId,
      annee, chemin: '', taille: 0, date: '', annuel: !!doc.annuel, donneesPerso: !!doc.donneesPerso,
      etat: 'a_adapter', modeleId: origine, notes: '', source: 'manuel', actif: true
    } };
  }

  /** Un outil de l'inventaire se masque ; un outil ajouté à la main se supprime de la bibliothèque, sauf s'il sert de modèle. */
  function peutSupprimer(doc, documents) {
    if (doc.source === 'inventaire') return { ok: false, raison: 'Outil de l\'inventaire : le masquer plutôt que le supprimer.' };
    if (documents.some(d => d.modeleId === doc.id)) return { ok: false, raison: 'Cet outil sert de modèle à une autre année.' };
    return { ok: true };
  }

  PR.documentsRegles = {
    TYPES, GROUPES, ETATS, anneeValide, estWeb, nettoyerRacine, normaliserChemin, cheminComplet, lien, lienDropbox, cheminWindows, extension,
    valider, filtrer, estReference, versionAJour, manques, nouvelId, reprendre, peutSupprimer
  };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
