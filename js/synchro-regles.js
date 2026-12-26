/*
 * Synchronisation — fusion des données de deux appareils, fonctions pures (testées).
 * Trois versions sont comparées : base (dernière version commune), local (cet appareil), distant (l'autre appareil).
 * - Une fiche changée d'un seul côté est reprise ; changée des deux côtés, elle est fusionnée champ par champ.
 * - Même champ changé des deux côtés : la modification la plus récente est gardée, l'autre est signalée (conflit).
 * - Une fiche supprimée d'un côté et modifiée (ou utilisée) de l'autre est conservée.
 * - Deux fiches créées avec le même numéro sont gardées toutes les deux : celle de cet appareil est renumérotée.
 * L'année affichée est propre à chaque appareil ; toutes les années sont fusionnées.
 */
(function (PR) {
  'use strict';

  const clone = o => JSON.parse(JSON.stringify(o));
  const estObjet = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const cles = (...objets) => [...new Set([].concat(...objets.map(o => Object.keys(o || {}))))];
  /** Égalité de contenu : ordre des clés indifférent, absent = null. */
  function egal(a, b) {
    if (a === b || (a == null && b == null)) return true;
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => egal(x, b[i]));
    return estObjet(a) && estObjet(b) && cles(a, b).every(k => egal(a[k], b[k]));
  }
  const HORS_CONTENU = ['modifieLe', 'creeLe'];
  /** Même contenu, sans tenir compte des dates de création et de modification. */
  const memeContenu = (a, b) => cles(a, b).every(k => HORS_CONTENU.includes(k) || egal(a[k], b[k]));

  // ----- Mise à plat : une table { identifiant → fiche } par collection, toutes années confondues -----
  const SIMPLES = ['actions', 'modules', 'ecoles', 'agents', 'equipes', 'codes', 'planning', 'statuts', 'documents'];
  const ANNUELLES = ['classes', 'seances'];
  const UNIQUES = ['reglages', 'service']; // un seul enregistrement, daté dans meta

  const anneesDe = db => [{ id: db.annee, classes: db.classes, seances: db.seances }].concat(db.archives || []);
  function aplatir(db) {
    const r = {};
    SIMPLES.forEach(c => { r[c] = new Map((db[c] || []).map(x => [x.id, x])); });
    ANNUELLES.forEach(c => {
      r[c] = new Map();
      anneesDe(db).forEach(a => (a[c] || []).forEach(x => r[c].set(x.id, x.annee === a.id ? x : Object.assign({}, x, { annee: a.id }))));
    });
    r.annees = new Map(anneesDe(db).map(a => [a.id, { id: a.id }]));
    UNIQUES.forEach(c => { r[c] = new Map([[c, Object.assign({}, db[c], { id: c })]]); });
    r.divers = new Map([['divers', { id: 'divers', planningSource: db.planningSource || '' }]]);
    return r;
  }

  /** Reconstitue des données complètes ; modele donne l'année affichée, le schéma et la fiche technique de cet appareil. */
  function reconstruire(plat, modele) {
    const db = { schemaVersion: modele.schemaVersion, annee: modele.annee, planningSource: plat.divers.get('divers').planningSource };
    SIMPLES.forEach(c => { db[c] = [...plat[c].values()]; });
    db.planning.sort((a, b) => a.id.localeCompare(b.id));
    const annees = new Set(plat.annees.keys());
    ANNUELLES.forEach(c => plat[c].forEach(x => annees.add(x.annee)));
    // L'année affichée ici a pu être supprimée sur l'autre appareil : on affiche alors la plus récente
    if (!annees.has(db.annee)) db.annee = [...annees].sort().pop() || modele.annee;
    const de = (c, annee) => [...plat[c].values()].filter(x => x.annee === annee);
    ANNUELLES.forEach(c => { db[c] = de(c, db.annee); });
    db.archives = [...annees].filter(a => a !== db.annee).sort().map(id => ({ id, classes: de('classes', id), seances: de('seances', id) }));
    UNIQUES.forEach(c => {
      const v = Object.assign({}, plat[c].get(c)); delete v.id;
      if (Object.keys(v).length) db[c] = v;
    });
    db.meta = Object.assign({}, modele.meta);
    return db;
  }

  /** Vrai si l'application n'a encore reçu aucune donnée (téléphone avant sa première synchronisation). */
  const estVide = db => !db.ecoles.length && anneesDe(db).every(a => !a.classes.length && !a.seances.length);

  // ----- Dates de création et de modification -------------------------------------------------------
  const NUMEROTEES = { seances: 'S', classes: 'C', ecoles: 'M', documents: 'DM' };
  const numerotee = (c, id) => !!NUMEROTEES[c] && new RegExp('^' + NUMEROTEES[c] + '\\d+$').test(id);

  /**
   * Date les fiches changées par une opération d'ensemble (import, reconduction, réglages) : apres est complété sur place.
   * Sans cette date, on ne saurait pas laquelle de deux modifications est la plus récente.
   * creation = false : restauration d'une sauvegarde, les fiches retrouvées ne sont pas des créations.
   */
  function estampiller(avant, apres, le, creation = true) {
    const a = aplatir(avant), b = aplatir(apres);
    SIMPLES.concat(ANNUELLES).forEach(c => b[c].forEach((x, id) => {
      const y = a[c].get(id);
      if (x === y) return;
      if (!y) { if (creation && numerotee(c, id) && !x.creeLe) x.creeLe = le; if (!x.modifieLe) x.modifieLe = le; } else if (!memeContenu(x, y) && x.modifieLe === y.modifieLe) x.modifieLe = le;
    }));
    UNIQUES.forEach(c => { if (!egal(avant[c], apres[c])) apres.meta = Object.assign({}, apres.meta, { [c + 'Le']: le }); });
    return apres;
  }

  // ----- Fusion d'une fiche -------------------------------------------------------------------------
  // Champs qui n'ont de sens qu'ensemble : gardés en bloc, jamais mélangés.
  const BLOCS = { seances: [['date', 'heure', 'statut'], ['equipeId', 'agentIds'], ['actionId', 'moduleId']] };
  const extraire = (fiche, bloc) => (fiche ? Object.fromEntries(bloc.map(k => [k, fiche[k] === undefined ? null : fiche[k]])) : undefined);

  function unirHistoriques(l, d) {
    const vus = new Set();
    return (l || []).concat(d || []).filter(h => { const k = JSON.stringify([h.le, h.champ, h.de, h.vers]); return !vus.has(k) && vus.add(k); })
      .sort((a, b) => String(a.le).localeCompare(String(b.le)));
  }

  /** b (base) peut être absente : fiche ajoutée des deux côtés. locale = la modification de cet appareil est la plus récente. */
  function fusionFiche(collection, cle, b, l, d, locale, conflits) {
    const noter = (chemin, bloc, valL, valD) => {
      if (collection !== 'divers') conflits.push({ collection, id: cle, chemin, bloc, garde: locale ? 'local' : 'distant', valeur: locale ? valL : valD, autre: locale ? valD : valL });
      return locale ? valL : valD;
    };
    const valeur = (vb, vl, vd, chemin) => {
      if (egal(vl, vd)) return vl;
      if (egal(vl, vb)) return vd;
      if (egal(vd, vb)) return vl;
      const nom = chemin[chemin.length - 1];
      if (nom === 'historique') return unirHistoriques(vl, vd);
      if (estObjet(vl) && estObjet(vd)) {
        // Enseignant remplacé d'un côté : ne pas mélanger ses coordonnées avec celles du précédent
        const remplace = nom === 'enseignant' && vb && (vl.nom !== vb.nom || vd.nom !== vb.nom);
        if (!remplace) return Object.fromEntries(cles(vl, vd, vb).map(k => [k, valeur((vb || {})[k], vl[k], vd[k], chemin.concat(k))]).filter(e => e[1] !== undefined));
      }
      if (collection === 'planning' && Array.isArray(vl) && Array.isArray(vd) && vl.length === vd.length) return jours(vb || [], vl, vd, chemin);
      return noter(chemin, null, vl, vd);
    };
    // Planning : jour par jour, un seul conflit par agent et par mois
    const jours = (vb, vl, vd, chemin) => {
      let conflit = false;
      const garde = [], autre = [];
      vl.forEach((x, i) => {
        const y = vd[i];
        if (x === y || y === vb[i]) { garde.push(x); autre.push(x); } else if (x === vb[i]) { garde.push(y); autre.push(y); } else { conflit = true; garde.push(locale ? x : y); autre.push(locale ? y : x); }
      });
      if (conflit) conflits.push({ collection, id: cle, chemin, bloc: null, garde: locale ? 'local' : 'distant', valeur: garde, autre });
      return garde;
    };
    const r = { id: l.id }, blocs = BLOCS[collection] || [], groupes = new Set([].concat(...blocs));
    blocs.forEach(bloc => {
      const vb = extraire(b, bloc), vl = extraire(l, bloc), vd = extraire(d, bloc);
      Object.assign(r, egal(vl, vd) || egal(vd, vb) ? vl : egal(vl, vb) ? vd : noter(null, bloc, vl, vd));
    });
    cles(l, d, b).forEach(k => {
      if (k === 'id' || HORS_CONTENU.includes(k) || groupes.has(k)) return;
      const v = valeur((b || {})[k], l[k], d[k], [k]);
      if (v !== undefined) r[k] = v;
    });
    const creeLe = l.creeLe || d.creeLe, modifieLe = [l.modifieLe, d.modifieLe].filter(Boolean).sort().pop();
    if (creeLe) r.creeLe = creeLe;
    if (modifieLe) r.modifieLe = modifieLe;
    return r;
  }

  // ----- Identité des fiches numérotées ---------------------------------------------------------------
  // Deux appareils peuvent créer chacun une séance S33, et un numéro supprimé peut resservir :
  // pour la fusion, une fiche est désignée par son numéro ET sa date de création (« S33|2026-12-22T… »).
  const identite = (c, x) => (x.creeLe && numerotee(c, x.id) ? x.id + '|' + x.creeLe : x.id);
  const numero = id => String(id).split('|')[0];
  const ORDRE = ['ecoles', 'classes', 'seances', 'documents']; // une fiche ne cite que des fiches déjà traitées (ou de sa collection)
  function suivreReferences(c, x, suivre) {
    if (c === 'classes') return Object.assign({}, x, { ecoleId: suivre('ecoles', x.ecoleId) }, x.origineId ? { origineId: suivre('classes', x.origineId) } : {});
    if (c === 'seances') return Object.assign({}, x, { classeIds: (x.classeIds || []).map(id => suivre('classes', id)) });
    if (c === 'documents' && x.modeleId) return Object.assign({}, x, { modeleId: suivre('documents', x.modeleId) });
    return x;
  }
  /** Tables à plat rangées par identité ; les références entre fiches citent aussi l'identité. */
  function parIdentite(plat) {
    const ids = {}, r = Object.assign({}, plat);
    ORDRE.forEach(c => { ids[c] = new Map([...plat[c].values()].map(x => [x.id, identite(c, x)])); });
    const suivre = (c, id) => ids[c].get(id) || id;
    ORDRE.forEach(c => { r[c] = new Map([...plat[c].values()].map(x => [ids[c].get(x.id), suivreReferences(c, x, suivre)])); });
    return r;
  }
  /** Même fiche créée à l'identique sur les deux appareils (année préparée deux fois…) : une seule est gardée. */
  function confondreJumelles(b, l, d) {
    const ids = {}, r = Object.assign({}, l), suivre = (c, id) => (ids[c] && ids[c].get(id)) || id;
    ORDRE.forEach(c => {
      const parNumero = new Map([...d[c].keys()].map(k => [numero(k), k]));
      ids[c] = new Map();
      const lignes = [...l[c].entries()].map(([k, x]) => {
        const y = suivreReferences(c, x, suivre), jumelle = parNumero.get(numero(k));
        if (jumelle && jumelle !== k && !b[c].has(k) && !b[c].has(jumelle) && memeContenu(y, d[c].get(jumelle))) { ids[c].set(k, jumelle); return [jumelle, Object.assign({}, y, { creeLe: d[c].get(jumelle).creeLe })]; }
        return [k, y];
      });
      r[c] = new Map(lignes);
    });
    return r;
  }
  /** Rend à chaque fiche un numéro unique : celui de l'autre appareil est gardé, la fiche d'ici change de numéro si besoin. */
  function numeroter(res, b, l, d) {
    const renumerotes = [], finaux = {}, r = Object.assign({}, res);
    ORDRE.forEach(c => {
      const pris = new Set(), libres = [];
      finaux[c] = new Map();
      res[c].forEach((x, k) => { if (d[c].has(k)) { pris.add(numero(k)); finaux[c].set(k, numero(k)); } else libres.push(k); });
      let n = Math.max(0, ...[b, l, d].reduce((t, p) => t.concat([...p[c].keys()]), []).map(numero).filter(id => numerotee(c, id)).map(id => Number(id.slice(NUMEROTEES[c].length))));
      libres.forEach(k => {
        let id = numero(k);
        if (pris.has(id)) { const ancien = id; id = NUMEROTEES[c] + String(++n).padStart(2, '0'); renumerotes.push({ collection: c, ancien, nouveau: id }); }
        pris.add(id); finaux[c].set(k, id);
      });
    });
    const suivre = (c, k) => finaux[c].get(k) || numero(k);
    ORDRE.forEach(c => { r[c] = new Map([...res[c].entries()].map(([k, x]) => [suivre(c, k), Object.assign({}, suivreReferences(c, x, suivre), { id: suivre(c, k) })])); });
    return { plat: r, renumerotes, suivre: (c, k) => (finaux[c] ? suivre(c, k) : k) };
  }

  // ----- Fusion complète --------------------------------------------------------------------------------
  /** Nombre de fiches ajoutées, modifiées et supprimées pour passer de avant à apres (tables à plat). */
  function ecarts(avant, apres) {
    const r = { ajoutees: 0, modifiees: 0, supprimees: 0, total: 0, detail: {} };
    Object.keys(apres).forEach(c => {
      const n = { ajoutees: 0, modifiees: 0, supprimees: 0 };
      apres[c].forEach((x, id) => { const y = avant[c].get(id); if (!y) n.ajoutees++; else if (x !== y && !memeContenu(x, y)) n.modifiees++; });
      avant[c].forEach((x, id) => { if (!apres[c].has(id)) n.supprimees++; });
      if (n.ajoutees + n.modifiees + n.supprimees) r.detail[c] = n;
      ['ajoutees', 'modifiees', 'supprimees'].forEach(k => { r[k] += n[k]; r.total += n[k]; });
    });
    return r;
  }
  /** Écarts entre deux jeux de données complets (l'année affichée ne compte pas). */
  const comparer = (avant, apres) => ecarts(aplatir(avant), aplatir(apres));

  /**
   * Fusionne local et distant, tous deux issus de base ; les trois entrées ne sont pas modifiées.
   * Rend { donnees, conflits, conservees, renumerotes, versLocal, versDistant }.
   * - versLocal : ce que cet appareil reçoit ; versDistant : ce que l'autre doit recevoir ;
   * - conservees : fiches supprimées d'un côté mais modifiées ou utilisées de l'autre.
   */
  function fusionner(base, local, distant) {
    const b = parIdentite(aplatir(base)), d = parIdentite(aplatir(distant)), l = confondreJumelles(b, parIdentite(aplatir(local)), d);
    const conflits = [], conservees = [], res = {};
    const quand = (c, x, y, meta) => (UNIQUES.includes(c) ? (meta || {})[c + 'Le'] : x.modifieLe && (!y || x.modifieLe !== y.modifieLe) ? x.modifieLe : '') || (meta || {}).modifieLe || '';
    Object.keys(d).forEach(c => {
      res[c] = new Map();
      new Set([...l[c].keys(), ...d[c].keys()]).forEach(id => {
        const vb = b[c].get(id), vl = l[c].get(id), vd = d[c].get(id);
        if (vl && vd) res[c].set(id, memeContenu(vl, vd) ? vl : fusionFiche(c, id, vb, vl, vd, quand(c, vl, vb, local.meta) > quand(c, vd, vb, distant.meta), conflits));
        else if (!vb) res[c].set(id, vl || vd); // ajoutée d'un seul côté
        else if (!memeContenu(vl || vd, vb)) { res[c].set(id, vl || vd); conservees.push({ collection: c, id, raison: 'modifiee' }); }
      });
    });
    // Références : une fiche supprimée d'un côté mais utilisée de l'autre est rétablie
    const retablir = (c, id) => {
      if (!id || res[c].has(id)) return;
      const x = l[c].get(id) || d[c].get(id) || b[c].get(id);
      if (x) { res[c].set(id, x); conservees.push({ collection: c, id, raison: 'utilisee' }); }
    };
    res.seances.forEach(s => { s.classeIds.forEach(id => retablir('classes', id)); (s.agentIds || []).forEach(id => retablir('agents', id)); });
    res.classes.forEach(x => retablir('ecoles', x.ecoleId));
    const versLocal = ecarts(l, res), versDistant = ecarts(d, res), num = numeroter(res, b, l, d);
    const donnees = clone(reconstruire(num.plat, local));
    // Les réglages gardent la date de leur dernière modification, d'où qu'elle vienne
    UNIQUES.forEach(c => { const le = [local, distant].map(x => (x.meta || {})[c + 'Le']).filter(Boolean).sort().pop(); if (le) donnees.meta[c + 'Le'] = le; });
    if ((distant.meta || {}).origine) donnees.meta.origine = distant.meta.origine;
    const final = x => Object.assign({}, x, { id: num.suivre(x.collection, x.id) });
    return { donnees, conflits: conflits.map(x => numeroterConflit(final(x), num.suivre)), conservees: conservees.map(final), renumerotes: num.renumerotes, versLocal, versDistant };
  }
  /** Les valeurs d'un conflit peuvent citer des fiches : elles reçoivent leur numéro définitif. */
  function numeroterConflit(x, suivre) {
    const cle = x.chemin && x.chemin[x.chemin.length - 1], col = { classeIds: 'classes', ecoleId: 'ecoles', origineId: 'classes', modeleId: 'documents' }[cle];
    if (!col) return x;
    const fin = v => (Array.isArray(v) ? v.map(id => suivre(col, id)) : v ? suivre(col, v) : v);
    return Object.assign({}, x, { valeur: fin(x.valeur), autre: fin(x.autre) });
  }

  /** Première réception : les données de l'autre appareil, ouvertes sur l'année en cours si elle existe. */
  function adopter(distant, meta, anneeVoulue) {
    const plat = aplatir(distant), connue = plat.annees.has(anneeVoulue);
    const db = clone(reconstruire(plat, { schemaVersion: distant.schemaVersion, annee: connue ? anneeVoulue : distant.annee, meta }));
    UNIQUES.forEach(c => { const le = (distant.meta || {})[c + 'Le']; if (le) db.meta[c + 'Le'] = le; });
    if ((distant.meta || {}).origine) db.meta.origine = distant.meta.origine;
    return db;
  }

  /** Reprend la valeur écartée d'un conflit (copie des données), ou null si la fiche n'existe plus. */
  function reprendreAutre(db, conflit, horodatage) {
    const res = clone(db), c = conflit.collection;
    const listes = ANNUELLES.includes(c) ? anneesDe(res).map(a => a[c]) : [res[c]];
    const fiche = UNIQUES.includes(c) ? (res[c] = res[c] || {}) : listes.reduce((t, liste) => t || liste.find(x => x.id === conflit.id), null);
    if (!fiche) return null;
    const avant = clone(fiche);
    if (conflit.bloc) Object.assign(fiche, clone(conflit.autre));
    else {
      const fin = conflit.chemin.length - 1;
      const parent = conflit.chemin.slice(0, fin).reduce((o, k) => (o[k] = estObjet(o[k]) ? o[k] : {}), fiche);
      if (conflit.autre === undefined) delete parent[conflit.chemin[fin]]; else parent[conflit.chemin[fin]] = clone(conflit.autre);
    }
    if (c === 'seances' && PR.seancesRegles) fiche.historique = PR.seancesRegles.tracer(avant, fiche, horodatage).historique;
    return res;
  }

  // ----- Textes pour l'utilisateur ------------------------------------------------------------------------
  const NOMS = {
    seances: ['séance', 'séances'], classes: ['classe', 'classes'], ecoles: ['école', 'écoles'], agents: ['agent', 'agents'],
    documents: ['document', 'documents'], planning: ['mois de planning', 'mois de planning'], annees: ['année scolaire', 'années scolaires'], reglages: ['réglage', 'réglages']
  };
  /** « 2 séances, 1 classe » ; les référentiels techniques sont regroupés sous « autres ». */
  function resumer(e) {
    const t = [];
    let autres = 0;
    Object.entries(e.detail).forEach(([c, n]) => { const x = n.ajoutees + n.modifiees + n.supprimees; if (NOMS[c]) t.push(x + ' ' + NOMS[c][x > 1 ? 1 : 0]); else autres += x; });
    if (autres) t.push(autres + (autres > 1 ? ' autres données' : ' autre donnée'));
    return t.join(', ');
  }

  const CHAMPS = {
    note: 'Note', classeIds: 'Classes', niveau: 'Niveau', eleves: 'Effectif', enseignant: 'Enseignant', nom: 'Nom', prenom: 'Prénom', civilite: 'Civilité', telephone: 'Téléphone',
    email: 'E-mail', ecoleId: 'École', type: 'Type', statut: 'Statut', secteur: 'Secteur', adresse: 'Adresse', codePostal: 'Code postal', directeur: 'Direction', notes: 'Notes',
    actif: 'Fiche active', grade: 'Grade', matricule: 'Matricule', equipeId: 'Équipe', titre: 'Titre', chemin: 'Emplacement du fichier', etat: 'État', annee: 'Année', moduleId: 'Module',
    actionId: 'Action', aConfirmer: 'À confirmer', objet: 'Objet', fin: 'Fin du message', planningSource: 'Origine du planning', date: 'Date', heure: 'Heure', agentIds: 'Agents',
    agents: 'Jours', bilan: 'Observations du bilan', message: 'Message aux enseignants', adresseTelephone: 'Adresse de l\'application du téléphone', action: 'Action', annuel: 'À refaire chaque année', donneesPerso: 'Données personnelles', groupe: 'Classement'
  };
  const jourFr = iso => (iso ? iso.split('-').reverse().join('/') : '');
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

  const champ = (plat, col, id, cle) => { const x = plat[col].get(id); return x ? x[cle] : id; };
  const nomClasse = (plat, id) => { const x = plat.classes.get(id); return x ? champ(plat, 'ecoles', x.ecoleId, 'nom') + ' (' + [x.niveau, x.enseignant.nom].filter(Boolean).join(', ') + ')' : id; };
  /** Titre d'une fiche en français : « Séance S05 du 05/01/2027 : Camus (CP, NOM) ». */
  function titreFiche(plat, c, id) {
    const f = (plat[c] && plat[c].get(id)) || { id };
    if (c === 'seances') return 'Séance ' + f.id + (f.date ? ' du ' + jourFr(f.date) : '') + (f.classeIds ? ' : ' + f.classeIds.map(x => nomClasse(plat, x)).join(' + ') : '');
    if (c === 'planning') return 'Planning de ' + MOIS[Number(id.slice(5)) - 1] + ' ' + id.slice(0, 4);
    if (c === 'annees') return 'Année ' + id;
    if (c === 'reglages') return 'Réglages';
    return c === 'classes' ? 'Classe : ' + nomClasse(plat, id) : c === 'ecoles' ? 'École ' + (f.nom || f.id) : c === 'agents' ? 'Agent ' + (f.nom || f.id) : c === 'documents' ? 'Document : ' + (f.titre || f.id) : f.libelle || f.nom || c;
  }
  /** Fiches changées entre deux jeux de données complets, une phrase par fiche : « Séance S05 du 05/01/2027 : Camus (CP, NOM) → note ». */
  function detailler(avant, apres, max = 8) {
    const a = aplatir(avant), b = aplatir(apres), l = [];
    const champs = (x, y) => cles(x, y).filter(k => !HORS_CONTENU.includes(k) && k !== 'historique' && !egal(x[k], y[k])).map(k => (CHAMPS[k] || k).toLowerCase()).join(', ');
    Object.keys(NOMS).forEach(c => {
      b[c].forEach((x, id) => { const y = a[c].get(id); if (!y) l.push(titreFiche(b, c, id) + ' → ajout'); else if (x !== y && !memeContenu(x, y)) l.push(titreFiche(b, c, id) + ' → ' + (champs(y, x) || 'historique')); });
      a[c].forEach((x, id) => { if (!b[c].has(id)) l.push(titreFiche(a, c, id) + ' → suppression'); });
    });
    return l.length > max ? l.slice(0, max).concat('… et ' + (l.length - max) + ' autres') : l;
  }

  /** Décrit un conflit en français : { objet, champ, valeur, autre }. */
  function decrire(conflit, db) {
    const plat = aplatir(db), c = conflit.collection;
    const nomDe = (col, id, cle) => champ(plat, col, id, cle), classe = id => nomClasse(plat, id);
    const texte = (v, cle) => {
      if (v == null || v === '') return '(vide)';
      if (cle === 'classeIds') return v.map(classe).join(' + ');
      if (cle === 'ecoleId') return nomDe('ecoles', v, 'nom');
      if (cle === 'equipeId') return nomDe('equipes', v, 'libelle');
      if (cle === 'moduleId') return nomDe('modules', v, 'libelle');
      if (cle === 'enseignant') return [v.civilite, v.nom, v.prenom, v.telephone, v.email].filter(Boolean).join(' ');
      if (typeof v === 'boolean') return v ? 'oui' : 'non';
      return typeof v === 'object' ? JSON.stringify(v) : String(v);
    };
    const bloc = v => {
      if ('date' in v) return nomDe('statuts', v.statut, 'libelle') + (v.date ? ', le ' + jourFr(v.date) + (v.heure ? ' à ' + v.heure.replace(':', 'h') : '') : ', sans date');
      if ('equipeId' in v) return (v.equipeId ? nomDe('equipes', v.equipeId, 'libelle') : 'Sans équipe') + ((v.agentIds || []).length ? ' : ' + v.agentIds.map(id => nomDe('agents', id, 'nom')).join(', ') : ', aucun agent');
      return v.actionId + ', ' + nomDe('modules', v.moduleId, 'libelle');
    };
    if (c === 'planning') {
      const agent = conflit.chemin[1], differents = conflit.valeur.map((v, i) => [i, v, conflit.autre[i]]).filter(x => x[1] !== x[2]), [y, m] = conflit.id.split('-');
      const lister = n => differents.slice(0, 6).map(x => (x[0] + 1) + ' : ' + (x[n] || '(vide)')).join(' ; ') + (differents.length > 6 ? ' ; …' : '');
      return { objet: 'Planning de ' + nomDe('agents', agent, 'nom') + ', ' + MOIS[Number(m) - 1] + ' ' + y, champ: differents.length > 1 ? differents.length + ' jours' : '1 jour', valeur: lister(1), autre: lister(2) };
    }
    const objet = c === 'reglages' ? (conflit.chemin[0] === 'bilan' ? 'Bilan ' + (conflit.chemin[1] || '') : 'Message aux enseignants') : titreFiche(plat, c, conflit.id);
    if (conflit.bloc) return { objet, champ: conflit.bloc.includes('date') ? 'Date et statut' : conflit.bloc.includes('equipeId') ? 'Équipe et agents' : 'Action et module', valeur: bloc(conflit.valeur), autre: bloc(conflit.autre) };
    const cle = conflit.chemin[conflit.chemin.length - 1];
    return { objet, champ: c === 'reglages' && conflit.chemin[0] === 'bilan' ? 'Observations' : (conflit.chemin.length > 1 && conflit.chemin[0] === 'enseignant' ? 'Enseignant, ' + (CHAMPS[cle] || cle).toLowerCase() : CHAMPS[cle] || cle), valeur: texte(conflit.valeur, cle), autre: texte(conflit.autre, cle) };
  }

  PR.synchroRegles = { egal, memeContenu, aplatir, reconstruire, estVide, estampiller, comparer, fusionner, adopter, reprendreAutre, resumer, detailler, decrire, numerotee };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
