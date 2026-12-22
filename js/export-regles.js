/*
 * Export des tableaux — fonctions pures (testées). Chaque fonction retourne une feuille pour PR.xlsx.ecrire (Excel) ou PR.xlsx.csv.
 * Le classeur Mobilipass suit le modèle du service (« Actions finalisées 2026-2027 ») : mêmes onglets, titres, colonnes, couleurs,
 * compteurs et listes déroulantes. Les colonnes propres à l'application sont à droite, hors impression.
 * Le fichier peut être modifié dans Excel puis réimporté.
 */
(function (PR) {
  'use strict';

  const col = (titre, largeur, style, plus) => Object.assign({ titre, largeur, style }, plus);
  const h = t => (t ? t.replace(':', 'h') : '');
  const ens = c => c.enseignant.civilite + ' ' + c.enseignant.nom;
  const niveau = n => n.replace(/\//g, ' / ');
  const refsDe = db => PR.seancesRegles.refsDe(db);
  const fr = iso => iso.split('-').reverse().join('/');

  // ----- Charte du tableau Mobilipass ------------------------------------------------
  const ton = (fond, texte, plus) => Object.assign({ fond, texte, gras: true, cadre: '000000', h: 'center', v: 'center', retour: true }, plus);
  const TON = {
    ecole: ton('E2EFDA', '004D00'), enseignant: ton('D9E1F2', '002060'), module: ton('FFF2CC', '833C0C'), date: ton('FCE4D6', '006666'), heure: ton('FCE4D6', '000000', { gras: false }),
    eleves: ton('F2D9E6', '333333'), agents: ton('F2D9E6', '4B0082'), statut: ton('D9D9D9', '000000', { gras: false }), ajout: ton('F7F9FC', '333333', { gras: false, h: 'left', retour: false }) // sans retour à la ligne : la hauteur des lignes reste celle du modèle
  };
  const ENTETE = ton('2F5597', 'FFFFFF');
  const BANDEAU = { fond: '1F4E78', texte: 'FFFFFF', gras: true, v: 'center' };
  const vide = { v: '', s: BANDEAU }, titre = (v, taille = 14) => ({ v, s: Object.assign({}, BANDEAU, { taille, h: 'center' }) });
  const libelle = v => ({ v, s: Object.assign({}, BANDEAU, { h: 'right' }) });
  const compteur = (f, v) => ({ f, v, s: Object.assign({}, BANDEAU, { texte: 'FFC000', taille: 14, h: 'left' }) });
  const VERT = ['C6EFCE', '006100'], ROUGE = ['FFC7CE', '9C0006'], JAUNE = ['FFEB9C', '9C6500'];
  const COMMUNE = { format: 'dd/mm/yyyy" ◊"' }; // séance commune : date suivie de ◊, comme dans le modèle

  // ----- Formules du modèle (lignes 5 à 500 : des lignes peuvent être ajoutées dans Excel) -------
  const FIN = 500, PLANNING = '\'1. Planning Agents\'!', ALERTE = '"Donner l\'alerte"', SAUF_ALERTE = '"<>Donner l\'alerte"';
  const plage = (c, feuille = '') => `${feuille}$${c}$5:$${c}$${FIN}`;
  const NB_ECOLES = `SUMPRODUCT((${plage('A')}<>"")/COUNTIF(${plage('A')},${plage('A')}&""))`;
  const PAR_CLASSE = `(${plage('A')}<>"")/COUNTIFS(${plage('A')},${plage('A')}&"",${plage('C')},${plage('C')}&"")`; // une classe = une école et un enseignant
  const distincts = (lignes, cle) => new Set(lignes.map(cle)).size;
  const parClasse = l => l[0] + '|' + l[2];

  /** Nom d'école comme dans le tableau du service ; la maternelle est précisée si une élémentaire porte le même nom. */
  function nomsEcoles(db) {
    const court = e => e.nom.replace(/\s*\(.*?\)/g, ''), r = {};
    db.ecoles.forEach(e => { r[e.id] = 'Ecole ' + (e.type === 'maternelle' && db.ecoles.some(o => o !== e && court(o) === court(e)) ? 'maternelle ' : '') + court(e); });
    return r;
  }
  const parEcolePuisNom = (noms, a, b) => noms[a.ecoleId].localeCompare(noms[b.ecoleId], 'fr') || a.enseignant.nom.localeCompare(b.enseignant.nom, 'fr') || a.id.localeCompare(b.id);

  /** Lignes du planning : une par classe et par séance. Les séances à planifier sont dans le recensement (« Programmée : Non »). */
  function lignesPlanning(db) {
    const S = PR.seancesRegles, refs = refsDe(db), noms = nomsEcoles(db);
    return S.trier(db.seances.filter(s => s.statut !== 'a_planifier')).flatMap(s => s.classeIds.map(id => refs.classes[id]).filter(Boolean).map(c => ({ s, c, ligne: [
      noms[c.ecoleId], niveau(c.niveau), ens(c), (refs.modules[s.moduleId] || {}).libelle || s.moduleId, s.classeIds.length > 1 && s.date ? { v: s.date, s: COMMUNE } : s.date || '', h(s.heure), c.eleves,
      (refs.equipes[s.equipeId] || {}).libelle || '', S.LIBELLES[s.statut], (s.agentIds || []).map(a => (refs.agents[a] || {}).nom || a).join(', '), s.id, s.note || ''] })));
  }

  function planningAgents(db) {
    const lignes = lignesPlanning(db).map(x => x.ligne), n = {};
    lignes.forEach(l => { n[parClasse(l)] = (n[parClasse(l)] || 0) + 1; });
    const communes = [...new Set(lignes.filter(l => l[4].v).map(l => fr(l[4].v) + ' ' + l[0].replace(/^Ecole /, '')))];
    return {
      nom: '1. Planning Agents', onglet: '4A86E8', entete: ENTETE, imprimees: 9, pages: 1, fin: FIN, lignes,
      haut: [
        [titre('1. PLANNING AGENTS - MOBILIPASS ' + db.annee), vide, vide, libelle('ÉCOLES :'), compteur(NB_ECOLES, distincts(lignes, l => l[0])), libelle('ÉLÈVES :'),
          compteur(`ROUND(SUMPRODUCT(${PAR_CLASSE},${plage('G')}),0)`, Math.round(lignes.reduce((t, l) => t + l[6] / n[parClasse(l)], 0))), libelle('TOTAL RÉALISÉ :'), compteur(`COUNTIF(${plage('I')},"Réalisé")`, lignes.filter(l => l[8] === 'Réalisé').length)],
        [vide, vide, vide, libelle('CLASSES :'), compteur(`SUMPRODUCT(${PAR_CLASSE})`, Object.keys(n).length), vide, vide, vide, vide],
        [{ v: communes.length ? '◊ Séance commune (classes réunies) : ' + communes.join(' · ') : '', s: { italique: true, taille: 10, texte: '2E6DA4', h: 'left', v: 'center' } }]
      ],
      fusions: ['A1:C2', 'H1:H2', 'I1:I2', 'A3:I3'],
      colonnes: [col('École', 28, TON.ecole, { liste: 'ECOLES' }), col('Classe', 12, TON.ecole, { liste: 'CLASSES' }), col('Enseignant', 24, TON.enseignant, { liste: 'ENSEIGNANTS' }), col('Module', 24, TON.module, { liste: 'MODULES' }),
        col('Date', 14, TON.date), col('Horaire', 12, TON.heure, { liste: 'HORAIRES' }), col('Élèves', 10, TON.eleves), col('Agents', 20, TON.agents, { liste: 'AGENTS' }),
        col('Statut', 12, TON.statut, { liste: 'STATUTS', couleurs: { 'Réalisé': VERT, 'Annulé': ROUGE, 'Reporté': JAUNE } }), col('Noms des agents', 38, TON.ajout), col('N°', 8, TON.ajout), col('Observations', 60, TON.ajout)]
    };
  }

  /** Une ligne par classe et par action demandée ; une classe sans séance garde une ligne, sans module. */
  function recensement(db) {
    const S = PR.seancesRegles, refs = refsDe(db), noms = nomsEcoles(db), planning = lignesPlanning(db), lignes = [];
    S.recensement(db).lignes.sort((a, b) => parEcolePuisNom(noms, a.classe, b.classe)).forEach(({ classe: c, etats }) => {
      const demandes = db.actions.map(a => etats[a.id]).filter(Boolean);
      (demandes.length ? demandes : [null]).forEach(e => {
        const s = e && e.seance, l = lignes.length + 5, alerte = s && s.moduleId === 'ALERTE';
        const programmee = planning.some(p => noms[p.c.ecoleId] === noms[c.ecoleId] && ens(p.c) === ens(c) && (p.s.moduleId === 'ALERTE') === !!alerte);
        lignes.push([noms[c.ecoleId], niveau(c.niveau), ens(c), c.enseignant.telephone, c.enseignant.email, s ? (refs.modules[s.moduleId] || {}).libelle || s.moduleId : '', '', '', '',
          { v: programmee ? 'Oui' : 'Non', f: `IF($A${l}="","",IF(COUNTIFS(${plage('A', PLANNING)},$A${l},${plage('C', PLANNING)},$C${l},${plage('D', PLANNING)},IF($F${l}=${ALERTE},${ALERTE},${SAUF_ALERTE}))>0,"Oui","Non"))` },
          c.enseignant.prenom || '', c.eleves, s && s.statut === 'a_planifier' ? s.note || '' : '']);
      });
    });
    return {
      nom: '2. Recensement', onglet: 'FF9900', entete: ENTETE, imprimees: 10, figees: 2, fin: FIN, lignes,
      haut: [
        [titre('2. RECENSEMENT - MOBILIPASS ' + db.annee), vide, vide, vide, vide, libelle('ÉCOLES DEMANDEUSES :'), compteur(NB_ECOLES, distincts(lignes, l => l[0])), vide, vide, vide],
        [vide, vide, vide, vide, vide, libelle('CLASSES DEMANDEUSES :'), compteur(`SUMPRODUCT(${PAR_CLASSE})`, distincts(lignes, parClasse)), vide, vide, vide],
        []
      ],
      fusions: ['A1:E2', 'H1:J2'],
      colonnes: [col('École', 28, TON.ecole, { liste: 'ECOLES' }), col('Classe', 14, TON.ecole, { liste: 'CLASSES' }), col('Enseignant', 24, TON.enseignant), col('Téléphone', 16, TON.enseignant), col('E-mail', 42, TON.enseignant),
        col('Module', 26, TON.module, { liste: 'MODULES' }), col('Jour souhaité', 16, TON.date), col('Horaire', 12, TON.heure, { liste: 'HORAIRES' }), col('Agents', 16, TON.agents, { liste: 'AGENTS' }),
        col('Programmée', 14, TON.enseignant, { couleurs: { Oui: VERT, Non: JAUNE } }), col('Prénom', 16, TON.ajout), col('Élèves', 9, TON.ajout), col('Observations', 60, TON.ajout)]
    };
  }

  /** Bilan par école, calculé par Excel à partir du planning. Une séance annulée n'est pas comptée. */
  function bilan(db) {
    const noms = nomsEcoles(db), planning = lignesPlanning(db).map(x => x.ligne).filter(l => l[8] !== 'Annulé');
    const action = `IF($B$3=${ALERTE},${ALERTE},IF($B$3="Prévention routière",${SAUF_ALERTE},"<>§"))`; // « <>§ » : tous les modules
    const somme = l => l.reduce((t, x) => t + x[6], 0), taux = (r, p) => (p ? r / p : 0);
    const formules = l => { // programmées, réalisées, taux, élèves programmés, élèves sensibilisés
      const criteres = statut => `${plage('A', PLANNING)},$A${l},${plage('I', PLANNING)},"${statut}",${plage('D', PLANNING)},${action}`, eleves = plage('G', PLANNING);
      return [`COUNTIFS(${criteres('<>Annulé')})`, `COUNTIFS(${criteres('Réalisé')})`, `IF(B${l}=0,0,C${l}/B${l})`, `SUMIFS(${eleves},${criteres('<>Annulé')})`, `SUMIFS(${eleves},${criteres('Réalisé')})`];
    };
    const S = { ecole: ton('E2EFDA', '000000', { gras: false, h: 'left' }), nombre: ton('D9E1F2', '000000', { gras: false }), taux: ton('F2D9E6', '000000', { gras: false, format: '0%' }), eleves: ton('FFF2CC', '000000', { gras: false }) };
    const valeurs = l => { const r = l.filter(x => x[8] === 'Réalisé'); return [l.length, r.length, taux(r.length, l.length), somme(l), somme(r)]; };
    const lignes = [...new Set(db.classes.map(c => noms[c.ecoleId]))].sort((a, b) => a.localeCompare(b, 'fr')).map((nom, i) => {
      const f = formules(6 + i), v = valeurs(planning.filter(l => l[0] === nom));
      return [nom].concat(v.map((x, k) => ({ v: x, f: f[k] })));
    });
    const der = 5 + lignes.length, total = valeurs(planning), gras = { gras: true };
    if (lignes.length) lignes.push([{ v: 'TOTAL GÉNÉRAL', s: gras }].concat(['B', 'C', 'D', 'E', 'F'].map((c, k) => ({ v: total[k], f: c === 'D' ? `IF(B${der + 1}=0,0,C${der + 1}/B${der + 1})` : `SUM(${c}6:${c}${der})`, s: gras }))));
    return {
      nom: '3. Bilan & Statistiques', onglet: '6AA84F', entete: ENTETE, pages: 1, lignes,
      haut: [
        [titre('TABLEAU DE BORD & BILAN MOBILIPASS ' + db.annee, 16), vide, vide, vide, vide, vide], [vide, vide, vide, vide, vide, vide],
        [libelle('ACTION AFFICHÉE :'), { v: 'Toutes', s: TON.module }, { v: '', s: TON.module }],
        [{ v: 'SYNTHÈSE PAR ÉCOLE (séances annulées non comptées)', s: Object.assign({}, ENTETE, { taille: 12, h: 'left', cadre: '' }) }].concat(Array(5).fill({ v: '', s: Object.assign({}, ENTETE, { cadre: '' }) }))
      ],
      fusions: ['A1:F2', 'B3:C3', 'A4:F4'], choix: { B3: ['Toutes', 'Prévention routière', 'Donner l\'alerte'] },
      colonnes: [col('École', 30, S.ecole), col('Actions Programmées', 20, S.nombre), col('Actions Réalisées', 20, S.nombre), col('Taux Réalisation', 20, S.taux), col('Élèves Programmés', 20, S.eleves), col('Élèves Sensibilisés', 20, S.eleves)]
    };
  }

  /** Listes proposées dans les deux premiers onglets. Téléphones et e-mails : à modifier dans « 2. Recensement », pas ici. */
  function configuration(db) {
    const uniques = l => [...new Set(l.filter(Boolean))], noms = nomsEcoles(db), tri = (a, b) => a.localeCompare(b, 'fr');
    const listes = [
      uniques(db.ecoles.filter(e => e.actif !== false).map(e => noms[e.id])).sort(tri),
      uniques(['CP', 'CE1', 'CE2', 'CM1', 'CM2', 'CP/CE1', 'CE1/CE2'].concat(db.classes.map(c => c.niveau))).map(niveau),
      uniques(db.classes.map(ens)).sort((a, b) => tri(a.replace(/^\S+ /, ''), b.replace(/^\S+ /, ''))), db.modules.map(m => m.libelle), db.equipes.map(e => e.libelle),
      uniques(['08:30', '09:00', '09:30', '10:00', '13:30', '14:00', '14:30'].concat(db.seances.map(s => s.heure))).sort().map(h), ['a_venir', 'realise', 'annule', 'reporte'].map(s => PR.seancesRegles.LIBELLES[s])
    ];
    const clair = s => Object.assign({}, s, { gras: false, texte: '000000', h: 'left' });
    return {
      nom: 'Configuration', onglet: '8E7CC3', entete: Object.assign({}, ENTETE, { h: 'left' }), noms: { ECOLES: 0, CLASSES: 1, ENSEIGNANTS: 2, MODULES: 3, AGENTS: 4, HORAIRES: 5, STATUTS: 6 },
      lignes: Array.from({ length: Math.max(...listes.map(l => l.length)) }, (_, i) => listes.map(l => l[i] || '')),
      colonnes: [col('ÉCOLES', 34, clair(TON.ecole)), col('CLASSES', 16, clair(TON.ecole)), col('ENSEIGNANTS', 28, clair(TON.enseignant)), col('MODULES', 26, clair(TON.module)), col('AGENTS', 14, clair(TON.agents)), col('HORAIRES', 12, clair(TON.heure)), col('STATUTS', 12, clair(TON.statut))]
    };
  }

  // ----- Tableaux propres à l'application -------------------------------------------------
  function ecoles(db) {
    const T = PR.referentiel.TYPES;
    return { nom: 'Écoles', titre: ('Écoles ' + PR.referentiel.service(db).de).trim(), colonnes: [col('UAI', 12), col('École', 28), col('Type', 14), col('Secteur', 18), col('Adresse', 36), col('Code postal', 12), col('Téléphone', 16), col('E-mail', 34), col('Directeur / directrice', 24)],
      lignes: db.ecoles.filter(e => e.actif !== false).map(e => [e.id, e.nom, T[e.type] || e.type, e.secteur, e.adresse, e.codePostal, e.telephone, e.email, e.directeur]) };
  }

  /** Planning de service pour l'année affichée : une ligne par jour, une colonne par agent. */
  function planning(db) {
    const b = PR.annees.bornes(db.annee), J = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
    const agents = db.agents.filter(a => a.actif !== false).sort((x, y) => String(x.equipeId).localeCompare(String(y.equipeId))), lignes = [];
    db.planning.filter(m => m.id >= b.debut.slice(0, 7) && m.id <= b.fin.slice(0, 7)).sort((x, y) => x.id.localeCompare(y.id)).forEach(m => {
      for (let j = 1; j <= PR.agentsRegles.joursDuMois(m.id); j++) {
        const iso = m.id + '-' + String(j).padStart(2, '0');
        lignes.push([J[new Date(iso + 'T12:00:00Z').getUTCDay()], iso].concat(agents.map(a => PR.agentsRegles.codeAgent(db.planning, a.id, iso))));
      }
    });
    return { nom: 'Planning de service', titre: 'Planning de service ' + db.annee, figees: 2, colonnes: [col('Jour', 11), col('Date', 12)].concat(agents.map(a => col(a.nom, 14))), lignes };
  }

  // ----- Statistiques : a = résultat de PR.stats.analyser, sinon l'année entière --------------------
  const analyse = (db, a) => a || PR.stats.analyser(db, { periode: PR.stats.periode(db, {}, ''), today: '' });
  const POURCENT = { format: '0%' }, TOTAL = { gras: true, fond: 'DBE6F3' }, PREMIERE = 4; // titre, ligne vide, en-tête, puis les données
  const taux = (x, l, r, p, s) => ({ v: x.taux, f: `IF(${p}${l}=0,0,${r}${l}/${p}${l})`, s: Object.assign({}, POURCENT, s) });
  /** Ligne de total : une somme par colonne chiffrée, le taux recalculé. */
  function total(titre, lignes, chiffrees, colTaux, t, fonction = 'SUM', format) {
    const der = PREMIERE + lignes.length - 1, ligne = [{ v: titre, s: TOTAL }], valeur = l => l.reduce((n, x) => n + x, 0) / (fonction === 'SUM' ? 1 : l.length);
    for (let c = 1; c < lignes[0].length; c++) {
      const L = String.fromCharCode(65 + c);
      ligne.push(chiffrees.includes(L) ? { v: valeur(lignes.map(x => x[c])), f: `${fonction}(${L}${PREMIERE}:${L}${der})`, s: Object.assign({}, TOTAL, format) } : colTaux && L === colTaux[0] ? taux(t, der + 1, colTaux[1], colTaux[2], TOTAL) : { v: '', s: TOTAL });
    }
    return ligne;
  }
  const intitule = (db, a) => a.periode.libelle + (a.actionId ? ' · ' + a.actionId : '') + (a.equipeId ? ' · ' + db.equipes.find(e => e.id === a.equipeId).libelle : '');

  function statSynthese(db, x) {
    const a = analyse(db, x), t = a.total;
    return { nom: 'Synthèse', titre: 'Statistiques de la prévention routière · ' + intitule(db, a), colonnes: [col('Indicateur', 68), col('Valeur', 14)], lignes: [
      ['Interventions demandées (hors annulées)', t.demandees], ['Interventions programmées', t.programmees], ['Interventions réalisées', t.realisees], ['Taux de réalisation', { v: t.taux, f: 'IF(B5=0,0,B6/B5)', s: POURCENT }],
      ['Interventions à venir', t.aVenir], ['Interventions en attente (sans date ou reportées)', t.attente], ['Interventions annulées', t.annulees], ['Séances programmées (créneaux)', t.seances], ['Séances réalisées (créneaux)', t.seancesRealisees],
      ['Écoles concernées', t.ecoles], ['Écoles vues', t.ecolesVues], ['Classes concernées', t.classes], ['Classes vues', t.classesVues], ['Élèves concernés (chaque classe comptée une fois)', t.elevesConcernes],
      ['Élèves prévus (une classe vue pour deux actions compte deux fois)', t.elevesProgrammes], ['Élèves sensibilisés (une classe vue pour deux actions compte deux fois)', t.elevesSensibilises], ['Élèves différents sensibilisés', t.elevesDifferents]] };
  }
  function statMois(db, x) {
    const a = analyse(db, x), l = a.parMois.map((m, i) => [m.libelle, m.programmees, m.realisees, taux(m, PREMIERE + i, 'C', 'B'), m.elevesSensibilises, m.seancesRealisees]);
    return { nom: 'Par mois', titre: 'Par mois · ' + intitule(db, a), colonnes: [col('Mois', 22), col('Interventions programmées', 16), col('Interventions réalisées', 16), col('Taux', 10), col('Élèves sensibilisés', 16), col('Séances réalisées (Prév/R)', 18)],
      lignes: !l.length ? [] : l.concat([total('TOTAL', l, ['B', 'C', 'E', 'F'], ['D', 'C', 'B'], a.total), total('MOYENNE MENSUELLE', l, ['B', 'C', 'E', 'F'], null, a.total, 'AVERAGE', { format: '0.0' })]) };
  }
  function statRepartition(db, x) {
    const a = analyse(db, x), l = [['Action', a.parAction], ['Équipe', a.parEquipe], ['Module', a.parModule], ['Niveau', a.parNiveau]].flatMap(([titre, liste]) => liste.map(y => [titre, y.libelle, y]));
    return { nom: 'Répartition', titre: 'Par action, équipe, module et niveau · ' + intitule(db, a), colonnes: [col('Répartition', 14), col('Libellé', 40), col('Programmées', 14), col('Réalisées', 14), col('Taux', 10), col('En attente', 12), col('Élèves prévus', 14), col('Élèves sensibilisés', 18)],
      lignes: l.map(([titre, libelle, y], i) => [titre, libelle, y.programmees, y.realisees, taux(y, PREMIERE + i, 'D', 'C'), y.attente, y.elevesProgrammes, y.elevesSensibilises]) };
  }
  function statEcoles(db, x) {
    const a = analyse(db, x), k = db.actions, lettre = i => String.fromCharCode(65 + i), n = 3 + 2 * k.length, [P, R, T] = [lettre(n), lettre(n + 1), lettre(n + 2)];
    const l = a.parEcole.map((e, i) => [e.libelle, e.classes, e.elevesConcernes].concat(k.flatMap(y => [e.parAction[y.id].programmees, e.parAction[y.id].realisees]), e.programmees, e.realisees, taux(e, PREMIERE + i, R, P), e.attente, e.elevesSensibilises));
    return { nom: 'Par école', titre: 'Par école · ' + intitule(db, a), figees: 1, colonnes: [col('École', 30), col('Classes', 10), col('Élèves', 10)].concat(k.flatMap(y => [col(y.id + ' programmées', 14), col(y.id + ' réalisées', 14)]), col('Total programmées', 14), col('Total réalisées', 14), col('Taux', 10), col('En attente', 12), col('Élèves sensibilisés', 18)),
      lignes: !l.length ? [] : l.concat([total('TOTAL', l, Array.from({ length: l[0].length }, (_, i) => lettre(i)).filter(c => c !== T), [T, R, P], a.total)]) };
  }
  function statAgents(db, x) {
    const a = analyse(db, x);
    return { nom: 'Par agent', titre: 'Par agent, en séances (usage interne) · ' + intitule(db, a), colonnes: [col('Agent', 24), col('Équipe', 14), col('Séances programmées', 16), col('Séances réalisées', 16), col('Élèves sensibilisés', 18)], lignes: a.parAgent.map(y => [y.libelle, y.equipe, y.programmees, y.realisees, y.elevesSensibilises]) };
  }
  function statSansAction(db) {
    const T = PR.referentiel.TYPES;
    return { nom: 'Écoles sans action', titre: 'Écoles élémentaires et primaires sans action en ' + db.annee, colonnes: [col('École', 30), col('Type', 14), col('Statut', 12), col('Téléphone', 16), col('E-mail', 36), col('Dernière action', 16)],
      lignes: PR.stats.ecolesSansAction(db).map(({ ecole: e, derniere }) => [e.nom, T[e.type] || e.type, e.statut === 'prive' ? 'Privée' : 'Publique', e.telephone, e.email, derniere]) };
  }

  const MOBILIPASS = [planningAgents, recensement, bilan, configuration];
  // id → [libellé, fonctions]. Un tableau seul peut aussi être exporté en CSV.
  const TABLEAUX = {
    mobilipass: ['Tableau Mobilipass (modèle du service)', MOBILIPASS], seances: ['1. Planning Agents', [planningAgents]], classes: ['2. Recensement', [recensement]], bilan: ['3. Bilan & Statistiques', [bilan]],
    statistiques: ['Statistiques', [statSynthese, statMois, statRepartition, statEcoles, statAgents, statSansAction]], ecoles: ['Écoles de la ville', [ecoles]], planning: ['Planning de service', [planning]], tout: ['Tous les tableaux', MOBILIPASS.concat(ecoles, planning)]
  };
  /** a : analyse affichée dans la page Statistiques (facultatif). */
  const feuilles = (id, db, a) => TABLEAUX[id][1].map(f => f(db, a));

  PR.exportRegles = { TABLEAUX, feuilles, planningAgents, recensement, bilan, configuration, ecoles, planning };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
