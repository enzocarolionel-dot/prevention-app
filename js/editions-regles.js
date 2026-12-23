/*
 * Documents de l'année — fonctions pures (testées).
 * Contenu calculé à partir des séances de l'année affichée, sur le modèle des documents du service (« Actions finalisées 2026-2027 ») :
 * « Interventions programmées », « Récapitulatif des classes » et « Messages de confirmation aux enseignants ».
 * S'y ajoute le « Bilan de l'année », avec la même présentation.
 */
(function (PR) {
  'use strict';

  const COURT = { PM01: 'Mobilipass', PM02: 'Alerte' }, RUBRIQUE = { PM01: 'Routière', PM02: 'Alerte' }; // noms des actions dans ces documents
  const SANS_PRECISION = ['MOBI', 'ALERTE']; // modules dont le nom n'ajoute rien à celui de l'action
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const NOMBRES = ['', 'une', 'deux', 'trois', 'quatre', 'cinq', 'six'];

  // ----- Dates et textes ----------------------------------------------------------
  const jour = iso => JOURS[new Date(iso + 'T12:00:00Z').getUTCDay()];
  const mois = iso => PR.stats.MOIS[Number(iso.slice(5, 7)) - 1];
  const quantieme = iso => (iso.slice(8) === '01' ? '1er' : String(Number(iso.slice(8)))) + ' ' + mois(iso);
  const dateLettres = iso => jour(iso) + ' ' + quantieme(iso) + ' ' + iso.slice(0, 4); // mardi 1er décembre 2026
  const heureLettres = h => (h || '').replace(/^0/, '').replace(':', 'h');             // 9h00
  const enumerer = l => (l.length > 1 ? l.slice(0, -1).join(', ') + ' et ' + l.at(-1) : l[0] || '');
  const ens = c => (c.enseignant.civilite + ' ' + c.enseignant.nom).trim();
  const typo = t => t.replace(/'/g, '’');

  /** « séance commune » (plusieurs classes), ou « 2 classes réunies » si c'est précisé dans les observations. */
  function mention(s) {
    const m = /(\d+) classes réunies/i.exec(s.note || '');
    return s.classeIds.length > 1 ? 'séance commune' : m ? m[0].toLowerCase() : '';
  }
  /** Observations, sans le texte déjà donné par la mention. */
  const complement = s => (s.note || '').replace(/^(Séance commune : )?\d+ classes réunies\s*/i, '').replace(/^\((.*)\)$/, '$1').trim();

  /** Niveaux concernés : « du CP au CE2 ». */
  function etendue(db) {
    const R = PR.referentiel, rangs = db.classes.flatMap(c => c.niveau.split('/')).map(n => R.NIVEAUX.indexOf(n)).filter(i => i >= 0);
    if (!rangs.length) return '';
    const [a, b] = [Math.min(...rangs), Math.max(...rangs)].map(i => R.NIVEAUX[i]);
    return a === b ? 'niveau ' + a : 'du ' + a + ' au ' + b;
  }

  /** Une ligne par classe et par séance. */
  function lignesDe(seances, db) {
    const S = PR.seancesRegles, refs = S.refsDe(db);
    return S.trier(seances).flatMap(s => s.classeIds.map(id => refs.classes[id]).filter(Boolean).map(c => {
      const m = refs.modules[s.moduleId];
      return { seance: s, classe: c, ecole: (refs.ecoles[c.ecoleId] || {}).nom || '', enseignant: ens(c), equipeId: s.equipeId || '', equipe: (refs.equipes[s.equipeId] || {}).libelle || '', actionId: s.actionId, action: COURT[s.actionId] || s.actionId,
        module: m && !SANS_PRECISION.includes(m.id) ? m.abrege : '', mention: mention(s) };
    }));
  }
  /** Nombre de lignes par action ou par équipe (cle : 'action' ou 'equipe'), dans l'ordre d'apparition dans modele. */
  const compter = (lignes, cle, modele) => [...new Map((modele || lignes).filter(l => l[cle]).map(l => [l[cle + 'Id'], l[cle]]))].map(([id, libelle]) => ({ id, libelle, nombre: lignes.filter(l => l[cle + 'Id'] === id).length })).filter(x => x.nombre);

  // ----- 1. Interventions programmées -----------------------------------------------
  /** Séances datées, mois par mois ; les séances sans date ou reportées sont « en attente ». Les annulées n'apparaissent pas. */
  function interventions(db) {
    const actives = db.seances.filter(s => s.statut !== 'annule'), fixee = s => s.date && s.statut !== 'reporte';
    const fixees = lignesDe(actives.filter(fixee), db), attente = lignesDe(actives.filter(s => !fixee(s)), db);
    const parMois = [];
    fixees.forEach(l => {
      const id = l.seance.date.slice(0, 7);
      if (!parMois.length || parMois.at(-1).id !== id) parMois.push({ id, libelle: mois(l.seance.date) + ' ' + id.slice(0, 4), lignes: [] });
      parMois.at(-1).lignes.push(l);
    });
    parMois.forEach(m => { m.parEquipe = compter(m.lignes, 'equipe', fixees); });
    const abreges = new Set(fixees.map(l => l.module));
    return {
      programmees: fixees.length, demandees: fixees.length + attente.length, creneaux: new Set(fixees.map(l => l.seance.id)).size,
      parAction: compter(fixees, 'action', db.actions.map(a => ({ actionId: a.id, action: COURT[a.id] || a.id }))), parEquipe: compter(fixees, 'equipe'), parMois, attente,
      legende: db.modules.filter(m => abreges.has(m.abrege)).map(m => ({ abrege: m.abrege, libelle: m.libelle })),
      aPreciser: fixees.some(l => l.seance.moduleId === 'MOBI'), // module à définir avec l'enseignant
      observations: [...new Map(fixees.filter(l => complement(l.seance)).map(l => [l.seance.id, { date: l.seance.date, ecole: l.ecole, texte: complement(l.seance) }])).values()]
    };
  }

  // ----- 2. Récapitulatif des classes --------------------------------------------------
  /** Sigle du modèle : E.E.PU (école élémentaire publique), E.P.PR (école primaire privée), E.M.PU (maternelle)… */
  const sigle = e => 'E.' + ({ elementaire: 'E', maternelle: 'M', primaire: 'P' }[e.type] || 'E') + '.' + (e.statut === 'prive' ? 'PR' : 'PU');

  /** Classes regroupées par école, avec une ligne par action demandée. */
  function recapitulatif(db) {
    const S = PR.seancesRegles, refs = S.refsDe(db), rec = S.recensement(db), ecoles = []; let numero = 0, deux = 0;
    const nom = l => (refs.ecoles[l.classe.ecoleId] || {}).nom || '';
    rec.lignes.sort((a, b) => nom(a).localeCompare(nom(b), 'fr') || a.classe.ecoleId.localeCompare(b.classe.ecoleId) || a.classe.enseignant.nom.localeCompare(b.classe.enseignant.nom, 'fr') || a.classe.id.localeCompare(b.classe.id)).forEach(({ classe, etats }) => {
      const ecole = refs.ecoles[classe.ecoleId] || { id: classe.ecoleId, nom: classe.ecoleId };
      if (!ecoles.length || ecoles.at(-1).ecole !== ecole) ecoles.push({ ecole, sigle: sigle(ecole), classes: [] });
      const inscrite = Object.fromEntries(db.actions.map(a => [a.id, !!etats[a.id] && etats[a.id].etat !== 'annule']));
      const double = Object.values(inscrite).filter(Boolean).length > 1; if (double) deux++;
      ecoles.at(-1).classes.push({ numero: ++numero, classe, inscrite, double, demandes: db.actions.filter(a => etats[a.id]).map(a => {
        const { etat, seance } = etats[a.id], m = refs.modules[seance.moduleId];
        return { actionId: a.id, rubrique: RUBRIQUE[a.id] || a.id, etat, seance, module: a.id === 'PM02' ? '—' : m && !SANS_PRECISION.includes(m.id) ? m.abrege : '', mention: mention(seance), complement: complement(seance),
          equipe: ((refs.equipes[seance.equipeId] || {}).libelle || '').replace(/^Prox\s+/i, '') };
      }) });
    });
    return { ecoles, classes: numero, eleves: db.classes.reduce((n, c) => n + (Number(c.eleves) || 0), 0), parAction: db.actions.map(a => ({ id: a.id, rubrique: RUBRIQUE[a.id] || a.id, classes: rec.parAction[a.id].classes, eleves: rec.parAction[a.id].eleves })), deux };
  }

  // ----- 3. Messages de confirmation ------------------------------------------------------
  const FIN = 'En cas d’indisponibilité, merci de nous prévenir dans les meilleurs délais.\n\nÀ très bientôt.\n\nBien cordialement';
  /** Texte commun : celui modifié dans l'application, sinon celui du service, sinon un texte neutre. */
  function texteCommun(db) {
    const s = PR.referentiel.service(db);
    return Object.assign({ objet: 'Intervention de ' + s.designation + ' dans votre classe', fin: FIN }, s.message, db.reglages && db.reglages.message);
  }

  /** Phrase du modèle, selon les interventions de la classe. */
  function phrase(classe, seances, refs, service) {
    const routiere = s => s.actionId === 'PM01', seule = seances.length === 1 && seances[0], choix = 'en fonction des orientations pédagogiques que vous avez indiquées';
    const quand = s => 'le ' + dateLettres(s.date) + ' à ' + heureLettres(s.heure);
    const quoi = s => 'afin de dispenser ' + (routiere(s) ? 'un module de prévention routière de l’outil Mobilipass' : 'le module «\u00a0' + typo(refs.modules[s.moduleId].libelle) + '\u00a0»'); // espaces insécables, comme dans le modèle
    const debut = 'Par la présente, dans le cadre de ' + (seule && routiere(seule) ? 'la prévention routière' : 'nos actions de prévention') + ', nous vous informons qu’une équipe de ' + service + ' interviendra au sein de votre classe ';
    const phrases = [seule ? debut + quand(seule) + ' ' + quoi(seule) : debut + 'à ' + (NOMBRES[seances.length] || seances.length) + ' reprises : ' + seances.map(s => quand(s) + ', ' + quoi(s) + (routiere(s) ? ', choisi ' + choix : '')).join(', puis ')];
    if (seule && routiere(seule)) phrases.push('Ce dernier a été choisi ' + choix);
    seances.forEach(s => {
      const sujet = seule ? 'Cette séance' : 'La séance du ' + dateLettres(s.date), autres = s.classeIds.filter(id => id !== classe.id).map(id => refs.classes[id]).filter(Boolean), n = /(\d+) classes réunies/i.exec(s.note || '');
      if (autres.length) phrases.push(sujet + ' sera commune à votre classe et à ' + (autres.length > 1 ? 'celles' : 'celle') + ' de ' + enumerer(autres.map(ens)));
      else if (n) phrases.push(sujet + ' réunira les ' + (NOMBRES[n[1]] || n[1]) + ' classes');
    });
    return phrases.join('. ') + '.';
  }

  /** Un message par classe : séances à venir à partir de today, ou toutes celles de l'année (opts.toutes). */
  function messages(db, opts) {
    const S = PR.seancesRegles, refs = S.refsDe(db), commun = texteCommun(db), service = PR.referentiel.service(db).designation, par = new Map();
    S.trier(db.seances.filter(s => s.date && (s.statut === 'a_venir' && (opts.toutes || s.date >= opts.today) || opts.toutes && s.statut === 'realise')))
      .forEach(s => s.classeIds.forEach(id => { if (refs.classes[id]) par.set(id, (par.get(id) || []).concat(s)); }));
    return [...par].map(([id, seances]) => {
      const classe = refs.classes[id], texte = phrase(classe, seances, refs, service), civilite = { Mme: 'Madame', 'M.': 'Monsieur' }[classe.enseignant.civilite] || 'Madame, Monsieur';
      return { classe, ecole: (refs.ecoles[classe.ecoleId] || {}).nom || '', enseignant: ens(classe), email: classe.enseignant.email || '', seances: seances.map(s => ({ seance: s, action: s.actionId === 'PM01' ? 'Prévention routière' : COURT[s.actionId] || s.actionId, mention: mention(s) })),
        phrase: texte, objet: commun.objet, corps: civilite + ',\n\n' + texte + '\n\n' + commun.fin };
    });
  }

  /** Lien d'écriture d'un e-mail. Windows refuse les liens de plus de 2 000 caractères : le texte est alors à coller. */
  function courriel(m) {
    const base = 'mailto:' + encodeURIComponent(m.email).replace('%40', '@') + '?subject=' + encodeURIComponent(m.objet), complet = base + '&body=' + encodeURIComponent(m.corps.replace(/\n/g, '\r\n'));
    return complet.length <= 2000 ? { href: complet, complet: true } : { href: base, complet: false };
  }

  // ----- 4. Bilan de l'année ----------------------------------------------------------------
  /**
   * Chiffres de l'année entière. Ni enseignant, ni agent, ni motif : le bilan peut sortir du service.
   * Une intervention annulée puis reprogrammée n'est pas listée dans « nonRealisees ».
   * Définitif : plus rien à faire ; ou, après le 30 juin, plus rien de programmé (ce qui est resté sans date ne se fera plus).
   */
  function bilan(db, today) {
    const S = PR.stats, a = S.analyser(db, { periode: S.periode(db, {}, today), today }), t = a.total, lignes = S.interventions(db), ecoles = S.indexBy(db.ecoles);
    delete a.parAgent; // chiffres internes au service
    const cle = l => l.classe.id + '|' + l.seance.actionId, actives = new Set(lignes.filter(l => l.etat !== 'annule').map(cle)), retenue = l => l.etat === 'attente' || l.etat === 'annule' && !actives.has(cle(l));
    return Object.assign({}, a, {
      definitif: t.demandees > 0 && !t.aVenir && (!t.attente || today > PR.annees.bornes(db.annee).fin.slice(0, 4) + '-06-30'),
      nonRealisees: lignes.filter(retenue).map(l => ({ etat: l.etat === 'annule' ? 'annulée' : l.seance.statut === 'reporte' ? 'reportée, sans nouvelle date' : 'sans date', ecole: (ecoles[l.classe.ecoleId] || {}).nom || '', niveau: l.classe.niveau, action: COURT[l.seance.actionId] || l.seance.actionId }))
        .sort((x, y) => x.ecole.localeCompare(y.ecole, 'fr')),
      sansAction: S.ecolesSansAction(db).map(x => x.ecole.nom), eligibles: db.ecoles.filter(e => e.actif !== false && e.type !== 'maternelle').length,
      observations: String(((db.reglages || {}).bilan || {})[db.annee] || '')
    });
  }

  PR.editionsRegles = { COURT, bilan, dateLettres, heureLettres, quantieme, jour, etendue, interventions, recapitulatif, messages, texteCommun, courriel };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
