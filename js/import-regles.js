/*
 * Import des tableaux Excel — règles, fonctions pures (testées).
 * - Tableau Mobilipass : onglets « Planning » (séances) et « Recensement » (classes, coordonnées).
 * - Planning de service : un onglet par mois, un code par agent et par jour.
 * L'analyse ne modifie rien : elle produit des propositions que l'utilisateur coche, puis appliquer() renvoie de nouvelles données.
 * L'import ne supprime jamais rien, et ne passe rien sous silence : tout contenu du fichier est repris, identique ou signalé.
 */
(function (PR) {
  'use strict';

  const cle = t => PR.referentiel.sansAccent(t).replace(/[^a-z0-9]+/g, ' ').trim();
  const copie = o => JSON.parse(JSON.stringify(o));
  const txt = v => String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim();
  const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
  const fr = iso => (iso ? iso.split('-').reverse().join('/') : '');

  // ----- Conversions ------------------------------------------------------------
  function lireDate(v, d1904) {
    if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(txt(v))) return PR.xlsx.dateDeSerie(Number(v), d1904);
    const t = txt(v); let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
    if (!m) { const f = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t); if (!f) return ''; m = [0, f[3], f[2].padStart(2, '0'), f[1].padStart(2, '0')]; }
    const iso = m[1] + '-' + m[2] + '-' + m[3], d = new Date(iso + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === iso ? iso : '';
  }
  function lireHeure(v) {
    if (typeof v === 'number') return v >= 0 && v < 1 ? PR.xlsx.heureDeSerie(v) : '';
    const m = /^(\d{1,2})\s*[h:]\s*(\d{2})?/i.exec(txt(v));
    return m && Number(m[1]) < 24 && Number(m[2] || 0) < 60 ? m[1].padStart(2, '0') + ':' + (m[2] || '00') : '';
  }
  function lireEnseignant(v) {
    const m = /^(mme|mlle|madame|mr|m|monsieur)\b\.?\s*(.*)$/i.exec(txt(v));
    return m ? { civilite: /^(mr|m|monsieur)$/i.test(m[1]) ? 'M.' : 'Mme', nom: m[2].toUpperCase() } : { civilite: '', nom: txt(v).toUpperCase() };
  }
  const STATUTS = { 'a venir': 'a_venir', realise: 'realise', realisee: 'realise', reporte: 'reporte', reportee: 'reporte', annule: 'annule', annulee: 'annule', 'a planifier': 'a_planifier' };

  /** Vrai si a et b ne diffèrent que d'une lettre (ajoutée, retirée ou changée). */
  function presque(a, b) {
    if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 6) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
  }
  /** École d'après son nom écrit dans l'Excel ; le niveau départage maternelle et élémentaire du même nom. */
  function trouverEcole(nom, niveau, ecoles) {
    const n = cle(nom).replace(/^(ecole|groupe scolaire)\s+/, '').replace(/^(elementaire|maternelle|primaire)\s+/, '');
    if (!n) return null;
    const court = e => cle(e.nom.replace(/\(.*?\)/g, ''));
    const uai = ecoles.filter(e => cle(e.id) === n);
    const essais = [uai, ecoles.filter(e => cle(e.nom) === n || court(e) === n), ecoles.filter(e => presque(court(e), n))];
    for (const l of essais) {
      const ok = l.filter(e => !niveau || !PR.referentiel.validerClasse({ niveau, eleves: 1, enseignant: { nom: 'X' } }, e).erreurs.niveau);
      if (ok.length === 1) return ok[0];
      if (l.length) return null; // plusieurs possibilités ou niveau incompatible : ne pas deviner
    }
    return null;
  }

  // ----- Repérage des tableaux ----------------------------------------------------
  const TITRES = { ecole: ['ecole'], classe: ['classe', 'niveau'], enseignant: ['enseignant', 'enseignante', 'enseignant e'], prenom: ['prenom'], module: ['module'], date: ['date'], horaire: ['horaire', 'heure'],
    eleves: ['eleves', 'effectif'], agents: ['agents', 'equipe'], noms: ['noms des agents'], statut: ['statut'], telephone: ['telephone'], email: ['e mail', 'email', 'mail'], programmee: ['programmee'], souhait: ['jour souhaite'],
    observations: ['observations', 'note'], numero: ['n'] };
  const CLES = ['ecole', 'classe', 'enseignant']; // colonnes sans lesquelles une ligne ne peut pas être reprise
  function entete(lignes) {
    for (let i = 0; i < Math.min(lignes.length, 30); i++) {
      const cols = {}, autres = [];
      lignes[i].forEach((v, c) => {
        const k = cle(v), t = Object.keys(TITRES).find(x => cols[x] === undefined && TITRES[x].includes(k));
        if (t) cols[t] = c; else if (k) autres.push([txt(v), c]);
      });
      if (CLES.every(k => cols[k] !== undefined)) return { ligne: i, cols, autres };
    }
    return null;
  }
  /** Année scolaire écrite au-dessus du tableau (« … MOBILIPASS 2026-2027 »), '' si absente. */
  function anneeEcrite(t) {
    const m = t && /(20\d\d)\s*[-/]\s*(20\d\d)/.exec(t.feuille.lignes.slice(0, t.ligne).map(l => l.map(txt).join(' ')).join(' '));
    return m && Number(m[2]) === Number(m[1]) + 1 ? m[1] + '-' + m[2] : '';
  }
  function tableaux(classeur) {
    const r = { seances: null, classes: null };
    classeur.feuilles.forEach(f => {
      const e = entete(f.lignes); if (!e) return;
      if (e.cols.date !== undefined && e.cols.module !== undefined) r.seances = r.seances || Object.assign({ feuille: f }, e);
      else if (e.cols.email !== undefined || e.cols.telephone !== undefined || e.cols.eleves !== undefined) r.classes = r.classes || Object.assign({ feuille: f }, e);
    });
    return r;
  }
  /** Lignes remplies d'un tableau. Une ligne commencée sans école, classe ou enseignant est signalée, jamais ignorée. */
  function lignesDe(t, erreur) {
    return (t ? t.feuille.lignes.slice(t.ligne + 1) : []).map((l, i) => {
      const o = { ligne: t.ligne + 2 + i, feuille: t.feuille.nom };
      Object.keys(TITRES).forEach(k => { const v = l[t.cols[k]]; o[k] = v === undefined ? '' : v; }); // colonne absente = case vide
      return o;
    }).filter(o => {
      const complete = CLES.every(k => txt(o[k]));
      if (!complete && CLES.concat('module', 'date').some(k => txt(o[k]))) erreur(o, 'Ligne incomplète : école, classe ou enseignant manquant.');
      return complete;
    });
  }
  /** Colonnes remplies dont le titre est inconnu (hors colonnes calculées par l'export). */
  function colonnesIgnorees(t, lignes, db) {
    const calculees = ['action'].concat(db.actions.map(a => cle(a.id)));
    return (t ? t.autres : []).filter(([titre, c]) => !calculees.includes(cle(titre)) && lignes.some(l => txt(t.feuille.lignes[l.ligne - 1][c]))).map(([titre]) => titre + ' (' + t.feuille.nom + ')');
  }

  function moisDeFeuille(f) {
    const textes = [f.nom].concat(f.lignes.slice(0, 3).map(l => l.join(' ')));
    for (const t of textes) { const m = new RegExp('(' + MOIS.join('|') + ') (\\d{4})').exec(cle(t)); if (m) return m[2] + '-' + String(MOIS.indexOf(m[1]) + 1).padStart(2, '0'); }
    return '';
  }

  /** 'mobilipass', 'planning' ou '' (non reconnu). */
  function reconnaitre(classeur) {
    const t = tableaux(classeur);
    if (t.seances || t.classes) return 'mobilipass';
    return classeur.feuilles.some(f => moisDeFeuille(f) && f.lignes.slice(0, 6).some(l => l.some(v => cle(v) === 'dates'))) ? 'planning' : '';
  }

  // ----- Tableau Mobilipass ---------------------------------------------------------
  const pareil = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
  const compatible = (a, b) => !a || !b || a === b;
  const annule = statut => statut === 'annule';

  /**
   * Retourne { propositions, erreurs, identiques, lignes, absents, ignorees }.
   * proposition : { id, type, titre, details[], coche, avertissements[], requiert?, classe | classeId + champs | seance | seanceId + champs }
   * type : classe_nouvelle, classe_modifiee, seance_nouvelle, seance_modifiee.
   * absents : éléments de l'application que le fichier ne contient pas. ignorees : colonnes remplies mais inconnues.
   */
  function analyserMobilipass(classeur, dbInitiale, today) {
    const R = PR.referentiel, S = PR.seancesRegles, A = PR.agentsRegles;
    const t = tableaux(classeur), db = copie(dbInitiale);
    const propositions = [], erreurs = []; let identiques = 0;
    const erreur = (l, raison) => erreurs.push({ feuille: l.feuille, ligne: l.ligne, texte: [txt(l.ecole), txt(l.classe), txt(l.enseignant)].filter(Boolean).join(' · '), raison });
    const lp = lignesDe(t.seances, erreur), lr = lignesDe(t.classes, erreur);
    const nomEcole = id => (db.ecoles.find(e => e.id === id) || {}).nom || id;
    const bornes = PR.annees.bornes(db.annee), dansAnnee = d => d >= bornes.debut && d <= bornes.fin;
    const dates = lp.map(l => lireDate(l.date, classeur.d1904)).filter(Boolean);
    const annee = anneeEcrite(t.seances) || anneeEcrite(t.classes) || (dates.length && !dates.some(dansAnnee) ? PR.annees.anneeDe(dates[0]) : db.annee);
    if (annee !== db.annee) {
      throw new Error('ce tableau concerne l\'année ' + annee + ', alors que l\'application affiche ' + db.annee + '. Afficher la bonne année dans « Années scolaires », puis recommencer');
    }

    // 1. Classes : regrouper les lignes des deux onglets
    const groupes = [];
    lr.concat(lp).forEach(l => {
      const niveau = R.normaliserNiveau(txt(l.classe)), ens = lireEnseignant(l.enseignant);
      if (!niveau) { erreur(l, 'Niveau non reconnu.'); return; }
      const ecole = trouverEcole(l.ecole, niveau, db.ecoles);
      if (!ecole) { erreur(l, 'École non reconnue, ou niveau impossible dans cette école.'); return; }
      let g = groupes.find(x => x.ecole === ecole && x.niveau === niveau && cle(x.nom) === cle(ens.nom));
      if (!g) groupes.push(g = { ecole, niveau, nom: ens.nom, ligne: l, lu: { eleves: [], civilite: [], prenom: [], telephone: [], email: [] } });
      l._g = g;
      const lu = { eleves: txt(l.eleves), civilite: ens.civilite, prenom: txt(l.prenom), telephone: R.normaliserTelephone(l.telephone) || txt(l.telephone), email: txt(l.email) };
      Object.keys(lu).forEach(c => { if (lu[c] && !g.lu[c].some(v => pareil(v, lu[c]))) g.lu[c].push(lu[c]); });
    });
    groupes.forEach(g => {
      const memeNom = db.classes.filter(c => c.ecoleId === g.ecole.id && cle(c.enseignant.nom) === cle(g.nom));
      const seul = !groupes.some(o => o !== g && o.ecole === g.ecole && cle(o.nom) === cle(g.nom));
      g.classe = memeNom.find(c => c.niveau === g.niveau) || (memeNom.length === 1 && seul ? memeNom[0] : null);
      g.homonyme = g.classe ? null : memeNom[0];
    });
    const classesAbsentes = db.classes.filter(c => !groupes.some(g => g.classe === c));
    const fichierComplet = classesAbsentes.length * 2 <= db.classes.length; // sinon : simple extrait

    groupes.forEach(g => {
      const c = g.classe, avert = [], actuel = c ? Object.assign({ niveau: c.niveau, eleves: c.eleves }, c.enseignant) : {};
      // Valeur retenue : celle qui diffère de l'application (modification faite dans un seul des deux onglets)
      const lu = (champ, libelle) => {
        const autres = g.lu[champ].filter(v => !pareil(v, actuel[champ]));
        if (autres.length > 1) avert.push(libelle + ' : plusieurs valeurs dans le fichier (' + autres.join(' / ') + '), la première est proposée.');
        return autres[0] || actuel[champ] || '';
      };
      const saisie = { niveau: g.niveau, eleves: Number(lu('eleves', 'Élèves')),
        enseignant: { civilite: lu('civilite', 'Civilité'), nom: c ? c.enseignant.nom : g.nom, prenom: lu('prenom', 'Prénom'), telephone: lu('telephone', 'Téléphone'), email: lu('email', 'E-mail') } };
      const id = c ? c.id : R.nouvelId('C', PR.annees.toutes(db, 'classes'));
      const v = R.validerClasse(Object.assign({}, c || { id, ecoleId: g.ecole.id, annee: db.annee }, saisie), g.ecole);
      if (!v.ok) { erreur(g.ligne, (c ? '' : 'Classe absente de l\'application et incomplète : ') + Object.values(v.erreurs).join(' ')); return; }
      const lue = Object.assign({ niveau: v.valeur.niveau, eleves: v.valeur.eleves }, v.valeur.enseignant);

      if (!c) {
        const partie = fichierComplet && classesAbsentes.find(x => x.ecoleId === g.ecole.id && x.niveau === g.niveau);
        if (g.homonyme) avert.push('Cet enseignant a déjà une classe ' + g.homonyme.niveau + ' dans cette école : vérifier le niveau dans les deux onglets.');
        else if (partie) avert.push('La classe ' + partie.niveau + ' ' + partie.enseignant.nom + ' de la même école n\'est plus dans ce fichier. Si l\'enseignant a changé, modifier plutôt cette classe dans l\'application.');
        g.classe = v.valeur; db.classes.push(v.valeur);
        g.prop = { id: 'P-' + id, type: 'classe_nouvelle', titre: g.ecole.nom + ' · ' + g.niveau + ' · ' + lue.civilite + ' ' + lue.nom, coche: !g.homonyme && !partie, avertissements: avert, classe: v.valeur,
          details: [lue.eleves + ' élèves'].concat([lue.prenom, lue.telephone, lue.email].filter(Boolean)) };
        propositions.push(g.prop);
        return;
      }
      const details = [], champs = {}; let remplace = false;
      Object.entries({ niveau: 'Niveau', eleves: 'Élèves', civilite: 'Civilité', prenom: 'Prénom', telephone: 'Téléphone', email: 'E-mail' }).forEach(([champ, libelle]) => {
        if (pareil(actuel[champ], lue[champ])) return;
        if (actuel[champ]) remplace = true;
        champs[champ] = lue[champ]; details.push(libelle + ' : ' + (actuel[champ] || 'vide') + ' → ' + lue[champ]);
      });
      if (details.length) propositions.push({ id: 'P-' + id, type: 'classe_modifiee', titre: nomEcole(c.ecoleId) + ' · ' + c.niveau + ' · ' + c.enseignant.civilite + ' ' + c.enseignant.nom, details, coche: !remplace, avertissements: avert, classeId: id, champs });
      else identiques++;
    });

    // 2. Séances du fichier : une ligne par classe. Même N°, ou même école, module, date, heure et équipe = séance commune.
    const lots = [];
    const moduleDe = l => db.modules.find(m => [m.libelle, m.id, m.abrege].some(x => cle(x) && cle(x) === cle(l.module)));
    /** Colonne « Agents » : équipe (Prox A) ou binôme (NOM / NOM) ; l'export ajoute la colonne « Noms des agents ». */
    const lireAgents = l => {
      const eq = db.equipes.find(e => [e.libelle, e.id, e.groupe].some(x => cle(x) === cle(l.agents))), agents = [], inconnus = [];
      (txt(l.noms) || (eq ? '' : txt(l.agents))).split(/\s*[,;/+&]\s*|\s+et\s+/i).filter(Boolean).forEach(n => {
        const a = db.agents.find(x => [x.nom, A.nomAgent(x)].some(y => cle(y) === cle(n))); if (a) agents.push(a); else inconnus.push(n);
      });
      if (inconnus.length) { erreur(l, 'Équipe ou agent non reconnu : ' + inconnus.join(', ') + '. Le reste de la ligne est repris.'); agents.length = 0; }
      const equipes = [...new Set(agents.map(a => a.equipeId))];
      return { equipeId: eq ? eq.id : equipes.length === 1 ? equipes[0] : '', agents: agents.map(a => a.id).sort().join() };
    };
    const ajouter = (lot, g, lu) => {
      if (!lot.groupes.includes(g)) lot.groupes.push(g);
      Object.keys(lu).forEach(k => { lot.lu[k] = lot.lu[k] || []; if (lu[k] && !lot.lu[k].includes(lu[k])) lot.lu[k].push(lu[k]); });
    };
    lp.forEach(l => {
      const g = l._g; if (!g || !g.classe) return;
      const mod = moduleDe(l);
      if (!mod) { erreur(l, 'Module non reconnu : « ' + txt(l.module) + ' ».'); return; }
      const date = lireDate(l.date, classeur.d1904), heure = lireHeure(l.horaire), statut = STATUTS[cle(l.statut)] || '', numero = cle(l.numero);
      if (txt(l.date) && !date) { erreur(l, 'Date illisible : « ' + txt(l.date) + ' ».'); return; }
      if (date && !dansAnnee(date)) { erreur(l, 'Date du ' + fr(date) + ' hors de l\'année affichée (' + db.annee + ').'); return; }
      if (date && !heure) { erreur(l, 'Horaire absent ou illisible.'); return; }
      if (txt(l.statut) && !statut) { erreur(l, 'Statut non reconnu : « ' + txt(l.statut) + ' ».'); return; }
      const lu = Object.assign({ moduleId: mod.id, date, heure, statut, note: String(l.observations).trim() }, lireAgents(l));
      // Séance de l'application décrite par cette ligne : même N°, sinon même date et heure
      const siennes = db.seances.filter(s => s.actionId === mod.action && s.classeIds.includes(g.classe.id));
      const memeDate = siennes.filter(s => (s.date || '') === date && (s.heure || '') === heure);
      const connue = siennes.find(s => cle(s.id) === numero) || memeDate.find(s => annule(s.statut) === annule(statut)) || (date && memeDate[0]) || null;
      let lot = lots.find(o => connue && o.seance === connue) || lots.find(o => !(connue && o.seance) && o.ecole === g.ecole && o.mod === mod && o.date === date && o.heure === heure
        && (date ? compatible(o.numero, numero) : numero && o.numero === numero) && compatible(o.lu.equipeId[0], lu.equipeId) && compatible(o.lu.statut[0], statut));
      if (!lot) lots.push(lot = { ecole: g.ecole, mod, date, heure, numero, seance: null, groupes: [], lu: {}, ligne: l });
      lot.seance = lot.seance || connue; lot.numero = lot.numero || numero;
      ajouter(lot, g, lu);
    });
    // Classes recensées sans ligne de planning : « Programmée : Non » → séance à planifier
    lr.filter(l => ['oui', 'non'].includes(cle(l.programmee))).forEach(l => {
      const g = l._g, mod = moduleDe(l); if (!g || !g.classe || !txt(l.module)) return; // sans module : classe recensée, rien à programmer
      if (!mod) { erreur(l, 'Module non reconnu : « ' + txt(l.module) + ' ».'); return; }
      if (lots.some(o => o.mod.action === mod.action && o.groupes.includes(g))) return;
      if (cle(l.programmee) === 'oui') {
        if (t.seances && !db.seances.some(s => s.actionId === mod.action && s.classeIds.includes(g.classe.id))) erreur(l, 'Notée « programmée », mais sans ligne dans le planning.');
        return;
      }
      const jour = lireDate(l.souhait, classeur.d1904), souhait = [jour ? fr(jour) : txt(l.souhait), txt(l.horaire)].filter(Boolean).join(' ');
      // Séance commune à planifier : une ligne par classe, une seule séance
      const connue = db.seances.find(s => s.actionId === mod.action && s.statut === 'a_planifier' && s.classeIds.includes(g.classe.id)) || null;
      let lot = connue && lots.find(o => o.seance === connue);
      if (!lot) lots.push(lot = { ecole: g.ecole, mod, date: '', heure: '', numero: '', seance: connue, groupes: [], lu: {}, ligne: l });
      ajouter(lot, g, { moduleId: mod.id, date: '', heure: '', statut: '', equipeId: '', agents: '', note: String(l.observations).trim() });
      lot.souhait = lot.souhait || (souhait && 'Jour souhaité : ' + souhait);
    });
    // Séances pas encore retrouvées : même classe et même action, à une autre date (une séance annulée ne prend pas la place de sa remplaçante)
    const prises = new Set(lots.map(o => o.seance).filter(Boolean));
    lots.filter(o => !o.seance).forEach(o => {
      const libres = db.seances.filter(s => !prises.has(s) && s.actionId === o.mod.action && o.groupes.some(g => s.classeIds.includes(g.classe.id))), a = annule(o.lu.statut[0]);
      o.seance = libres.find(s => annule(s.statut) === a) || (a && libres[0]) || null;
      if (o.seance) prises.add(o.seance);
    });

    // 3. Comparaison avec l'application : séances connues d'abord (une annulation libère la place d'une nouvelle date), puis créations
    const libelle = (liste, id) => (liste.find(x => x.id === id) || {}).libelle || id;
    const noms = ids => ids.map(id => A.nomAgent(db.agents.find(a => a.id === id))).join(', ') || 'aucun';
    const titreDe = (o, date, heure) => [date ? fr(date) + ' ' + heure.replace(':', 'h') : 'Sans date', o.ecole.nom, o.groupes.map(g => g.classe.niveau + ' ' + g.classe.enseignant.nom).join(' + '), o.mod.libelle].join(' · ');
    const agentsPrevus = (equipeId, date) => (equipeId && date ? A.agentsEquipe(db, equipeId).filter(a => A.categorieCode(A.codeAgent(db.planning, a.id, date), db.codes) === 'prevention').map(a => a.id) : []);
    const classesRequises = o => o.groupes.map(g => g.prop && g.prop.id).filter(Boolean);

    lots.filter(o => o.seance).forEach(o => {
      const s = o.seance, champs = {}, details = [], avert = []; let remplace = false;
      const comparer = (champ, titre, afficher) => {
        const a = s[champ] || '', autres = o.lu[champ].filter(v => txt(v) !== txt(a));
        if (!autres.length) return;
        if (autres.length > 1) avert.push(titre + ' : plusieurs valeurs selon les lignes, la première est proposée.');
        if (a) remplace = true;
        champs[champ] = autres[0]; details.push(titre + ' : ' + (a ? afficher(a) : 'vide') + ' → ' + afficher(autres[0]));
      };
      comparer('moduleId', 'Module', x => libelle(db.modules, x));
      comparer('date', 'Date', fr);
      comparer('heure', 'Heure', x => x.replace(':', 'h'));
      comparer('equipeId', 'Équipe', x => libelle(db.equipes, x));
      comparer('note', 'Observations', x => x);
      const ajoutees = o.groupes.map(g => g.classe).filter(c => !s.classeIds.includes(c.id)), date = champs.date || s.date;
      if (ajoutees.length) { champs.classeIds = s.classeIds.concat(ajoutees.map(c => c.id)); details.push('Classe ajoutée : ' + ajoutees.map(c => c.niveau + ' ' + c.enseignant.nom).join(', ')); remplace = true; }
      // Statut : « à planifier » et « à venir » découlent de la date, ils ne remplacent rien à eux seuls
      const statut = o.lu.statut.find(v => v !== s.statut && v !== 'a_planifier' && !(v === 'a_venir' && (!date || (s.statut === 'a_planifier' && champs.date))));
      if (statut) { champs.statut = statut; details.push('Statut : ' + S.LIBELLES[s.statut] + ' → ' + S.LIBELLES[statut]); if (s.statut !== 'a_venir') remplace = true; }
      // Agents : ceux du fichier ; à défaut, si la date ou l'équipe change, ceux que le planning prévoit ce jour-là
      const actuels = (s.agentIds || []).slice().sort().join(), voulus = o.lu.agents.find(v => v !== actuels);
      const agentIds = voulus ? voulus.split(',') : champs.date || champs.equipeId ? agentsPrevus(champs.equipeId || s.equipeId, date) : [];
      if (agentIds.length && agentIds.slice().sort().join() !== actuels) { champs.agentIds = agentIds; details.push('Agents : ' + noms(s.agentIds || []) + ' → ' + noms(agentIds)); if (actuels) remplace = true; }
      if (!details.length) { identiques++; return; }
      const v = S.validerSeance(Object.assign({}, s, champs), db, today);
      if (!v.ok) { erreur(o.ligne, s.id + ' : ' + Object.values(v.erreurs).join(' ')); return; }
      if (['realise', 'annule', 'reporte'].includes(s.statut)) { avert.push('Cette séance est « ' + S.LIBELLES[s.statut] + ' » dans l\'application.'); remplace = true; }
      db.seances[db.seances.indexOf(s)] = v.valeur;
      propositions.push({ id: 'P-' + s.id, type: 'seance_modifiee', titre: s.id + ' · ' + titreDe(o, date, champs.heure || s.heure || ''), details, coche: !remplace, avertissements: avert.concat(v.avertissements), seanceId: s.id, champs, requiert: classesRequises(o) });
    });

    lots.filter(o => !o.seance).forEach(o => {
      const classeIds = o.groupes.map(g => g.classe.id), id = R.nouvelId('S', PR.annees.toutes(db, 'seances')), lu = k => o.lu[k][0] || '';
      const agentIds = lu('agents') ? lu('agents').split(',') : agentsPrevus(lu('equipeId'), o.date);
      const v = S.validerSeance({ id, annee: db.annee, classeIds, actionId: o.mod.action, moduleId: o.mod.id, date: o.date, heure: o.heure, equipeId: lu('equipeId'), agentIds, statut: lu('statut') || undefined,
        note: lu('note') || o.souhait || (classeIds.length > 1 ? 'Séance commune : ' + classeIds.length + ' classes réunies' : ''), historique: [] }, db, today);
      if (!v.ok) { erreur(o.ligne, Object.values(v.erreurs).join(' ')); return; }
      // Date de remplacement : dépend de l'annulation proposée plus haut
      const annulations = db.seances.filter(s => s.actionId === o.mod.action && annule(s.statut) && s.classeIds.some(x => classeIds.includes(x))).map(s => 'P-' + s.id).filter(p => propositions.some(x => x.id === p && annule(x.champs.statut)));
      const requiert = classesRequises(o).concat(annulations);
      db.seances.push(v.valeur);
      propositions.push({ id: 'P-' + id, type: 'seance_nouvelle', titre: titreDe(o, o.date, o.heure), coche: requiert.every(r => propositions.find(p => p.id === r).coche), avertissements: v.avertissements, seance: v.valeur, requiert,
        details: [S.LIBELLES[v.valeur.statut], libelle(db.equipes, v.valeur.equipeId), agentIds.length && 'Agents : ' + noms(agentIds), v.valeur.note].filter(Boolean) });
    });

    // 4. Pour information : ce que l'application contient et que le fichier ne contient pas
    const prisesIds = new Set([...prises].map(s => s.id)), refs = S.refsDe(dbInitiale);
    const absents = (t.classes ? classesAbsentes.map(c => 'Classe · ' + nomEcole(c.ecoleId) + ' · ' + c.niveau + ' ' + c.enseignant.nom) : [])
      .concat(t.seances ? S.trier(dbInitiale.seances.filter(s => !annule(s.statut) && !prisesIds.has(s.id))).map(s => { const d = S.decrire(s, refs); return 'Séance ' + s.id + ' · ' + [s.date ? fr(s.date) : 'sans date', d.ecole && d.ecole.nom, d.texteClasses].filter(Boolean).join(' · '); }) : []);
    return { type: 'mobilipass', propositions, erreurs, identiques, lignes: lp.length + lr.length, absents, ignorees: colonnesIgnorees(t.seances, lp, db).concat(colonnesIgnorees(t.classes, lr, db)) };
  }

  /** Applique les propositions retenues sur une copie. Retourne { valeur, faits, refus }. */
  function appliquerMobilipass(dbInitiale, analyse, idsRetenus, today, horodatage) {
    const R = PR.referentiel, S = PR.seancesRegles;
    const db = copie(dbInitiale), retenus = new Set(idsRetenus), repris = new Set(), refus = [];
    const refuser = (p, raison) => refus.push({ titre: p.titre, raison });
    analyse.propositions.filter(p => retenus.has(p.id)).forEach(p => {
      const manque = (p.requiert || []).find(id => !repris.has(id));
      if (manque) { refuser(p, /^P-C/.test(manque) ? 'la classe n\'a pas été importée.' : 'l\'annulation de la séance ' + manque.slice(2) + ' n\'a pas été importée.'); return; }
      if (p.type === 'classe_nouvelle') {
        if (db.classes.some(c => c.id === p.classe.id)) { refuser(p, 'identifiant déjà utilisé, relancer l\'analyse.'); return; }
        db.classes.push(Object.assign(copie(p.classe), { modifieLe: horodatage }));
      } else if (p.type === 'classe_modifiee') {
        const i = db.classes.findIndex(c => c.id === p.classeId); if (i < 0) { refuser(p, 'classe introuvable.'); return; }
        const c = db.classes[i], { niveau = c.niveau, eleves = c.eleves, ...enseignant } = p.champs;
        const v = R.validerClasse(Object.assign({}, c, { niveau, eleves, enseignant: Object.assign({}, c.enseignant, enseignant), modifieLe: horodatage }), db.ecoles.find(e => e.id === c.ecoleId));
        if (!v.ok) { refuser(p, Object.values(v.erreurs).join(' ')); return; }
        db.classes[i] = v.valeur;
      } else {
        const avant = p.seanceId ? db.seances.find(s => s.id === p.seanceId) : null;
        if (p.seanceId && !avant) { refuser(p, 'séance introuvable.'); return; }
        if (!p.seanceId && db.seances.some(s => s.id === p.seance.id)) { refuser(p, 'identifiant déjà utilisé, relancer l\'analyse.'); return; }
        const v = S.validerSeance(avant ? Object.assign({}, avant, p.champs) : copie(p.seance), db, today);
        if (!v.ok) { refuser(p, Object.values(v.erreurs).join(' ')); return; }
        const item = Object.assign(S.tracer(avant, v.valeur, horodatage), { modifieLe: horodatage });
        if (avant) db.seances[db.seances.indexOf(avant)] = item; else db.seances.push(Object.assign(item, { creeLe: horodatage }));
      }
      repris.add(p.id);
    });
    return { valeur: db, faits: repris.size, refus };
  }

  // ----- Planning de service -----------------------------------------------------
  /** Retourne { propositions: [un mois], erreurs, identiques (mois) } ; proposition : { id, titre, details[], changements: [[agentId, iso, code]] }. */
  function analyserPlanning(classeur, db) {
    const A = PR.agentsRegles, propositions = [], erreurs = [], inconnus = new Set(), sansColonne = new Map(); let identiques = 0;
    const vus = new Set(), effaces = [];
    classeur.feuilles.forEach(f => {
      const id = moisDeFeuille(f); if (!id) return;
      if (PR.protection.moisEfface(db, id)) { effaces.push(f.nom); return; }
      const il = f.lignes.slice(0, 10).findIndex(l => l.some(v => cle(v) === 'dates'));
      if (il < 0) return;
      const erreur = (ligne, raison) => erreurs.push({ feuille: f.nom, ligne, texte: '', raison });
      if (vus.has(id)) { erreur(1, 'Mois présent deux fois : seul le premier onglet est lu.'); return; }
      vus.add(id);
      const tete = f.lignes[il], cd = tete.findIndex(v => cle(v) === 'dates'), groupe = f.lignes.slice(0, il).find(l => l.some(v => /^groupe /.test(cle(v)))) || [];
      // Colonnes d'agents : après les dates, sans trou de plus d'une colonne (la légende est à droite, collée au dernier agent)
      const cols = [];
      tete.forEach((v, c) => {
        if (c <= cd || !txt(v)) return;
        const ag = db.agents.find(a => cle(a.nom) === cle(v));
        if (ag) cols.push([c, ag]); else if (!db.codes.some(k => cle(k.id) === cle(v)) && (c <= cd + 1 || txt(tete[c - 1]) || groupe[c])) inconnus.add(txt(v));
      });
      if (!cols.length) { erreur(il + 1, 'Aucun agent reconnu dans cet onglet.'); return; }
      const mois = db.planning.find(m => m.id === id);
      db.agents.filter(a => a.actif !== false && mois && (mois.agents[a.id] || []).some(Boolean) && !cols.some(([, x]) => x === a)).forEach(a => sansColonne.set(a, (sansColonne.get(a) || 0) + 1));
      const nb = A.joursDuMois(id), jours = new Set(), changements = [], codesInconnus = new Set();
      f.lignes.slice(il + 1).forEach((l, i) => {
        const j = Number(l[cd]);
        if (txt(l[cd]) === '' || !Number.isInteger(j)) return;
        if (j < 1 || j > nb || jours.has(j)) { erreur(il + 2 + i, 'Jour ' + txt(l[cd]) + ' incohérent.'); return; }
        jours.add(j);
        const iso = id + '-' + String(j).padStart(2, '0');
        cols.forEach(([c, ag]) => {
          const code = PR.protection.lireCode(txt(l[c]), db.codes); if (!code) return; // case vide : l'application garde son code
          if (A.categorieCode(code, db.codes) === 'inconnu') codesInconnus.add(code);
          if (code !== A.codeAgent(db.planning, ag.id, iso)) changements.push([ag.id, iso, code]);
        });
      });
      if (jours.size !== nb) erreur(1, jours.size + ' jours lus sur ' + nb + '.');
      if (!changements.length) { identiques++; return; }
      const nom = aid => (db.agents.find(a => a.id === aid) || {}).nom;
      propositions.push({ id, type: 'mois', titre: f.nom, changements, coche: !codesInconnus.size,
        details: changements.slice(0, 12).map(([a, iso, c]) => fr(iso) + ' · ' + nom(a) + ' : ' + (A.codeAgent(db.planning, a, iso) || 'vide') + ' → ' + c).concat(changements.length > 12 ? ['… et ' + (changements.length - 12) + ' autres'] : []),
        avertissements: codesInconnus.size ? ['Codes inconnus de l\'application : ' + [...codesInconnus].join(', ') + '. L\'agent sera considéré comme indisponible.'] : [] });
    });
    if (effaces.length) erreurs.push({ feuille: effaces[0] + (effaces.length > 1 ? ' et ' + (effaces.length - 1) + ' autres mois' : ''), ligne: 0, texte: '', raison: 'Les données personnelles de cette année ont été effacées : ces mois ne sont pas repris.' });
    inconnus.forEach(n => erreurs.push({ feuille: 'Tous les mois', ligne: 0, texte: n, raison: 'Agent absent de l\'application : l\'ajouter dans « Agents & équipes » puis relancer l\'import.' }));
    return { type: 'planning', propositions, erreurs, identiques, lignes: vus.size, ignorees: [],
      absents: [...sansColonne].map(([a, n]) => 'Agent · ' + A.nomAgent(a) + ' · sans colonne dans ' + n + ' mois : ses codes sont conservés') };
  }

  function appliquerPlanning(dbInitiale, analyse, idsRetenus) {
    const db = copie(dbInitiale), retenus = new Set(idsRetenus); let faits = 0;
    analyse.propositions.filter(p => retenus.has(p.id)).forEach(p => {
      p.changements.forEach(([agentId, iso, code]) => {
        const m = PR.agentsRegles.definirCode(db.planning, agentId, iso, code), i = db.planning.findIndex(x => x.id === m.id);
        if (i < 0) db.planning.push(m); else db.planning[i] = m;
      });
      faits++;
    });
    db.planning.sort((a, b) => a.id.localeCompare(b.id));
    return { valeur: db, faits, refus: [] };
  }

  function analyser(classeur, db, today) {
    const type = reconnaitre(classeur);
    if (type === 'mobilipass') return analyserMobilipass(classeur, db, today);
    if (type === 'planning') return analyserPlanning(classeur, db);
    throw new Error('Tableau non reconnu. Attendu : tableau Mobilipass (colonnes École, Classe, Enseignant, Module, Date…) ou planning de service (un onglet par mois)');
  }
  function appliquer(db, analyse, ids, today, horodatage) {
    return analyse.type === 'planning' ? appliquerPlanning(db, analyse, ids) : appliquerMobilipass(db, analyse, ids, today, horodatage);
  }

  PR.importRegles = { lireDate, lireHeure, lireEnseignant, trouverEcole, reconnaitre, analyser, appliquer };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
