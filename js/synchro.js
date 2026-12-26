/*
 * Synchronisation — moteur (testé avec plusieurs appareils et un faux Dropbox).
 * À chaque passage : 1. si un autre appareil a écrit, son fichier est reçu et fusionné ici ; 2. s'il reste des changements d'ici, ils sont envoyés.
 * L'envoi est conditionnel : si un appareil a écrit entre-temps, on recommence à l'étape 1. Rien n'est jamais écrasé.
 * Gardé sur l'appareil, hors des données exportées : l'autorisation Dropbox (et celles données aux téléphones), la clé de chiffrement, la dernière version commune (base),
 * les modifications à vérifier et des copies de sécurité. Le mot de passe n'est pas gardé.
 */
(function (PR) {
  'use strict';

  const Y = PR.synchroRegles, C = PR.chiffrement;
  const MAX_ESSAIS = 6, JOURS_COPIES = 14, MAX_SIGNALES = 40, MAX_ECHANGES = 20;
  const clone = o => JSON.parse(JSON.stringify(o));

  let coffre = null, liaison = null, etat = { phase: 'absente' }, minuterie = null, enCours = null, relancer = false, interne = false, provisoire = null, demande = null, cle = '', telephones = [], demandeTel = null;
  let env = { occupe: () => false, surDonnees() {}, surEtat() {}, maintenant: () => new Date().toISOString(), tours: C.TOURS, delai: 3000 };

  const appareil = () => (/Android|iPhone|iPad/i.test(navigator.userAgent) ? 'téléphone' : 'ordinateur');
  /** Appareil qui a écrit un fichier, avec la date de sa dernière modification. */
  const origine = db => ({ appareil: (db.meta || {}).appareil === 'mobile' ? 'téléphone' : 'ordinateur', le: (db.meta || {}).modifieLe || '' });

  // ----- État affiché ------------------------------------------------------------------------------------
  // absente · encours · ok · attente · horsligne · motdepasse · choix · erreur
  function poser(phase, plus) { etat = Object.assign({ phase, derniere: etat.derniere, aVerifier: etat.aVerifier || 0 }, plus); env.surEtat(etat); return etat; }
  const horsLigne = e => ['reseau', 'serveur', 'patience'].includes(e.code);
  /** États qui attendent une réponse de l'utilisateur : inutile de réessayer tout seul. */
  const bloquee = () => etat.phase === 'motdepasse' || etat.phase === 'choix' || (etat.phase === 'erreur' && ['autorisation', 'droits', 'version', 'format'].includes(etat.code));
  function poserErreur(e) {
    if (!e.code) console.error('[synchro]', e);
    if (e.code === 'motdepasse') return poser('motdepasse', { message: e.message });
    if (e.code === 'choix') return poser('choix', { message: e.message, distant: e.distant });
    return poser(horsLigne(e) ? 'horsligne' : 'erreur', { code: e.code || 'interne', message: e.code ? e.message : 'Erreur inattendue : ' + e.message });
  }

  // ----- Coffre de l'appareil (IndexedDB) -------------------------------------------------------------------
  function coffreNavigateur(nom) {
    let ouverture = null;
    const ouvrir = () => ouverture || (ouverture = new Promise((ok, ko) => {
      const r = indexedDB.open(nom, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('coffre');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { ouverture = null; ko(r.error); };
    }));
    const faire = (mode, fn) => ouvrir().then(b => new Promise((ok, ko) => {
      const t = b.transaction('coffre', mode), r = fn(t.objectStore('coffre'));
      t.oncomplete = () => ok(r.result); t.onabort = t.onerror = () => ko(t.error);
    }));
    return { lire: k => faire('readonly', s => s.get(k)), ecrire: (k, v) => faire('readwrite', s => s.put(v, k)), effacer: k => faire('readwrite', s => s.delete(k)) };
  }

  /** Une seule fenêtre de l'application synchronise à la fois. */
  function seul(fn) {
    if (typeof navigator === 'undefined' || !navigator.locks) return fn();
    return navigator.locks.request(PR.serviceData.cle + '-synchro', { ifAvailable: true }, v => (v ? fn() : null)).catch(e => { if (e.name === 'SecurityError') return fn(); throw e; });
  }

  // ----- Journal et copies de sécurité ------------------------------------------------------------------------
  const journal = async () => (await coffre.lire('journal')) || [];
  async function noter(lignes, encore = () => {}) {
    const tout = lignes.map(x => Object.assign({ id: C.base64url(C.aleatoire(6)) }, x)).concat(await journal());
    encore();
    const signales = tout.filter(x => x.conflit || x.info).slice(0, MAX_SIGNALES), echanges = tout.filter(x => !x.conflit && !x.info).slice(0, MAX_ECHANGES);
    const j = tout.filter(x => signales.includes(x) || echanges.includes(x));
    await coffre.ecrire('journal', j);
    etat.aVerifier = j.filter(x => x.conflit && !x.vu).length;
  }
  /** Une copie par jour (la première), sur deux semaines ; les copies « importantes » (remplacement complet) s'ajoutent. */
  async function copier(raison, importante, encore = () => {}) {
    const texte = PR.store.exportJSON(), le = env.maintenant(), l = (await coffre.lire('copies')) || [];
    encore();
    if (Y.estVide(PR.store.snapshot()) || (!importante && l.some(x => !x.importante && x.le.slice(0, 10) === le.slice(0, 10)))) return;
    const n = [{ le, raison, importante: !!importante, texte }].concat(l), jours = n.filter(x => !x.importante).slice(0, JOURS_COPIES), fortes = n.filter(x => x.importante).slice(0, 5);
    await coffre.ecrire('copies', jours.concat(fortes).sort((a, b) => b.le.localeCompare(a.le)));
  }
  const copies = async () => ((await coffre.lire('copies')) || []).map(({ le, raison }) => ({ le, raison }));
  async function restaurer(le) {
    const x = ((await coffre.lire('copies')) || []).find(y => y.le === le);
    if (!x) return false;
    await copier('Avant la restauration d\'une copie', true);
    PR.store.importJSON(x.texte);
    env.surDonnees();
    return true;
  }

  // ----- Lecture du fichier de l'autre appareil ----------------------------------------------------------------
  function accepter(texte) {
    let db = null, defauts;
    try { db = JSON.parse(texte); } catch (e) { defauts = ['contenu coupé']; }
    if (db && db.schemaVersion > PR.seed.schemaVersion) throw C.erreur('version', 'L\'autre appareil a une version plus récente de l\'application : mettre à jour celui-ci.');
    if (!defauts) try { db = PR.store.migrate(db); defauts = PR.controle.structure(db); } catch (e) { defauts = [e.message]; }
    if (defauts.length) throw C.erreur('format', 'Les données reçues de l\'autre appareil sont abîmées, elles n\'ont pas été prises (' + defauts[0] + ').');
    return db;
  }
  async function recevoir(client, rev, secret) {
    const contenu = await client.lire(rev), f = C.lireEntete(contenu);
    if (f.sel !== secret.sel || f.tours !== secret.tours) throw C.erreur('motdepasse', 'Le mot de passe a été changé sur un autre appareil.');
    return accepter(await C.dechiffrer(contenu, secret.cle));
  }

  /** Remplace les données d'ici sans déclencher un nouvel envoi. */
  function appliquer(db, recu) {
    interne = true;
    try { PR.store.remplacer(db, { dates: false }); } finally { interne = false; }
    env.surDonnees(recu);
  }
  /** À appeler après chaque attente d'un échange : un appareil délié ou effacé entre-temps ne reçoit et n'enregistre plus rien. */
  const gardien = l => () => { if (liaison !== l) throw C.erreur('delie', 'Appareil délié pendant un échange.'); };
  const connecter = () => { const l = liaison, encore = gardien(l); return PR.dropbox.client(l.jetons, async j => { encore(); l.jetons = j; await coffre.ecrire('jetons', j); }); };
  const nouvelleBase = (rev, donnees) => ({ rev, donnees, creeLe: (PR.store.snapshot().meta || {}).creeLe || '' });
  /** Numéro commun à tous les appareils qui échangent ces données : il dit, quand on relie un appareil, si ce sont bien les mêmes. */
  function marquer() {
    const db = PR.store.snapshot();
    interne = true;
    try { PR.store.remplacer(Object.assign({}, db, { meta: Object.assign({}, db.meta, { origine: C.base64url(C.aleatoire(9)) }) }), { dates: false }); } finally { interne = false; }
  }
  const adopter = distant => appliquer(Y.adopter(distant, Object.assign({}, PR.store.snapshot().meta), PR.annees.anneeDe(env.maintenant().slice(0, 10))));

  // ----- Un passage ------------------------------------------------------------------------------------------------
  async function passer() {
    const l = liaison, encore = gardien(l), client = connecter();
    let recu = '', envoye = '', detailRecu = [], detailEnvoye = [];
    for (let essai = 0; essai < MAX_ESSAIS; essai++) {
      if (!(await coffre.lire('jetons')) && liaison === l) liaison = null; // délié ou effacé depuis une autre fenêtre
      let base = await coffre.lire('base');
      encore();
      if (base && base.donnees.schemaVersion < PR.seed.schemaVersion) base = Object.assign({}, base, { donnees: PR.store.migrate(base.donnees) });
      const distant = await client.etat();
      encore();
      // 1. Un autre appareil a écrit (ou les données d'ici ont disparu) : recevoir et fusionner
      if (distant && (!base || distant.rev !== base.rev || Y.estVide(PR.store.snapshot()))) {
        const lu = env.occupe() ? null : await recevoir(client, distant.rev, l.secret);
        encore();
        if (env.occupe()) { quandLibre(); return poser('attente', { message: 'Des données sont arrivées : elles seront prises en compte à la fin de la saisie en cours.' }); }
        await copier('Avant réception de données', false, encore);
        encore();
        // À partir d'ici et jusqu'à l'enregistrement, aucune attente : une saisie ne peut pas se glisser au milieu
        PR.store.relire();
        const local = PR.store.snapshot();
        if (Y.estVide(local)) { adopter(lu); recu = 'toutes les données'; } else if (!base || (local.meta || {}).creeLe !== base.creeLe) throw Object.assign(C.erreur('choix', 'Les données de cet appareil ont été remplacées depuis le dernier échange.'), { distant: resumeDe(lu) });
        else {
          const f = Y.fusionner(base.donnees, local, lu);
          if (f.versLocal.total || f.renumerotes.length) { recu = Y.resumer(f.versLocal); detailRecu = Y.detailler(local, f.donnees); appliquer(f.donnees, recu); }
          await noter(lignesDe(f), encore);
        }
        encore();
        base = nouvelleBase(distant.rev, clone(lu));
        await coffre.ecrire('base', base);
        encore();
      }
      // 2. Envoyer ce qui a changé ici
      PR.store.relire();
      if (Y.estVide(PR.store.snapshot())) break;
      if (!(PR.store.snapshot().meta || {}).origine) marquer();
      const ici = PR.store.snapshot();
      if (base && (ici.meta || {}).creeLe !== base.creeLe) throw Object.assign(C.erreur('choix', 'Les données de cet appareil ont été remplacées depuis le dernier échange.'), { distant: resumeDe(base.donnees) });
      const ecart = base && Y.comparer(base.donnees, ici);
      if (distant && ecart && !ecart.total) break;
      const texte = JSON.stringify(ici);
      try {
        const paquet = await C.chiffrer(texte, l.secret);
        encore();
        const r = await client.ecrire(paquet, distant ? distant.rev : null);
        encore();
        await coffre.ecrire('base', nouvelleBase(r.rev, JSON.parse(texte)));
        if (ecart && !Y.estVide(base.donnees)) { envoye = Y.resumer(ecart); detailEnvoye = Y.detailler(base.donnees, ici); } else envoye = 'toutes les données';
        break;
      } catch (e) { if (e.code !== 'conflit' || essai === MAX_ESSAIS - 1) throw e; }
    }
    encore();
    const le = env.maintenant();
    if (recu || envoye) await noter([{ le, recu, envoye, detailRecu, detailEnvoye }], encore);
    encore();
    await coffre.ecrire('derniere', le);
    encore();
    etat.derniere = le;
    return poser('ok');
  }

  /** Ce qu'il faut signaler après une fusion : modifications en double, fiches conservées, numéros changés. */
  function lignesDe(f) {
    const le = env.maintenant(), db = f.donnees, nom = { seances: 'séance', classes: 'classe', ecoles: 'école', documents: 'outil', agents: 'agent', planning: 'planning' };
    const titre = (c, id) => { const x = Y.aplatir(db)[c].get(id) || {}; return (nom[c] || 'donnée') + ' ' + (x.nom || x.titre || id); };
    return f.conflits.map(conflit => Object.assign({ le, conflit }, Y.decrire(conflit, db)))
      .concat(f.conservees.map(x => ({ le, info: 'Supprimée sur un appareil mais ' + (x.raison === 'utilisee' ? 'encore utilisée' : 'modifiée') + ' sur l\'autre, donc conservée : ' + titre(x.collection, x.id) + '.' })))
      .concat(f.renumerotes.map(x => ({ le, info: 'Deux fiches créées avec le même numéro ' + x.ancien + ' : celle de cet appareil porte maintenant le numéro ' + x.nouveau + '.' })));
  }

  /** Lance un passage ; plusieurs demandes rapprochées n'en font qu'un de plus. auto : passage déclenché sans l'utilisateur. */
  function synchroniser(auto) {
    if (!liaison || (auto === true && bloquee())) return Promise.resolve(etat);
    if (enCours) { relancer = true; return enCours; }
    clearTimeout(minuterie);
    const l = liaison;
    poser('encours');
    enCours = Promise.resolve().then(() => seul(passer))
      .then(r => { if (!r && liaison === l) { planifier(10000); poser(etat.derniere ? 'ok' : 'attente'); } },
        e => { if (liaison !== l) { if (!liaison) poser('absente'); return; } poserErreur(e); if (horsLigne(e)) planifier(e.attendre ? e.attendre * 1000 : 60000); })
      .catch(e => console.error('[synchro]', e))
      .then(() => { enCours = null; if (relancer) { relancer = false; return synchroniser(true); } return etat; });
    return enCours;
  }
  function armer(fn, ms) { clearTimeout(minuterie); if (liaison) { minuterie = setTimeout(fn, ms); if (minuterie.unref) minuterie.unref(); } }
  const planifier = ms => armer(() => synchroniser(true), ms);
  /** Une saisie est en cours : on attend qu'elle se termine, sans utiliser le réseau. */
  const quandLibre = () => armer(() => (env.occupe() ? quandLibre() : synchroniser(true)), 2000);

  // ----- Relier un appareil -------------------------------------------------------------------------------------------
  const resumeDe = db => Object.assign({ classes: PR.annees.toutes(db, 'classes').length, seances: PR.annees.toutes(db, 'seances').length, vide: Y.estVide(db) }, origine(db));

  /** Étape 1 : adresse Dropbox à ouvrir pour autoriser. La demande survit à un rechargement de la page. */
  async function demander(cleApp) {
    const d = await PR.dropbox.demander(cleApp);
    demande = { cleApp, verifieur: d.verifieur, adresse: d.adresse };
    await coffre.ecrire('demande', demande);
    return d.adresse;
  }
  /** Étape 2 : code recopié depuis Dropbox. Rend { existe } : un autre appareil a-t-il déjà déposé des données ? */
  async function validerCode(code) {
    const d = demande;
    if (!d) throw C.erreur('autorisation', 'Recommencer l\'autorisation.');
    const jetons = await PR.dropbox.echanger(d.cleApp, code, d.verifieur);
    demande = null; await coffre.effacer('demande');
    return preparer(jetons);
  }
  /** Même étape à partir du QR code : l'autorisation vient de l'ordinateur. */
  const validerLien = lien => preparer({ cleApp: lien.cleApp, durable: lien.durable, acces: '', expire: 0 });
  async function preparer(jetons) {
    const client = PR.dropbox.client(jetons, async j => { jetons = j; }), distant = await client.etat();
    provisoire = { jetons: client.jetons(), rev: distant ? distant.rev : null };
    await coffre.ecrire('provisoire', provisoire);
    if (!distant && Y.estVide(PR.store.snapshot())) { await abandonner(); throw C.erreur('vide', 'Aucune donnée dans Dropbox pour le moment : relier d\'abord l\'ordinateur.'); }
    return { existe: !!distant };
  }
  /**
   * Étape 3 : mot de passe (créé par le premier appareil, redemandé aux suivants).
   * garder : 'dropbox' ou 'appareil', demandé seulement si les deux côtés ont des données différentes → rend alors { choix } ;
   * 'oubli' : mot de passe perdu, le fichier est remplacé par les données d'ici avec le nouveau.
   */
  async function terminer(motDePasse, garder) {
    if (!provisoire) throw C.erreur('autorisation', 'Recommencer l\'autorisation.');
    const client = PR.dropbox.client(provisoire.jetons, async j => { provisoire.jetons = j; }), distant = await client.etat();
    let secret, lu = null;
    if (distant && garder !== 'oubli') {
      const contenu = await client.lire(distant.rev), f = C.lireEntete(contenu);
      secret = { sel: f.sel, tours: f.tours, cle: await C.deriver(motDePasse, f.sel, f.tours) };
      lu = accepter(await C.dechiffrer(contenu, secret.cle));
    } else secret = await nouveauSecret(motDePasse);
    PR.store.relire();
    const local = PR.store.snapshot(), vide = Y.estVide(local), base = await coffre.lire('base');
    // Appareil relié à nouveau : la fusion reprend à partir du dernier échange, sans question
    const suite = !!lu && !!base && !vide && (local.meta || {}).creeLe === base.creeLe && !!(lu.meta || {}).origine && lu.meta.origine === (base.donnees.meta || {}).origine;
    if (lu && !vide && !garder && !suite && Y.comparer(lu, local).total) return { choix: { distant: resumeDe(lu), local: resumeDe(local) } };
    liaison = { jetons: client.jetons(), secret }; cle = liaison.jetons.cleApp;
    await coffre.ecrire('jetons', liaison.jetons); await coffre.ecrire('secret', secret); await coffre.ecrire('cle', cle);
    await coffre.effacer('provisoire'); provisoire = null;
    if (lu && !suite) {
      if (vide || garder === 'dropbox') await toutPrendre(lu);
      // Données d'ici gardées : la base est le fichier trouvé, l'envoi qui suit le remplace
      await coffre.ecrire('base', nouvelleBase(distant.rev, clone(lu)));
    } else if (!suite) await ecraser(distant);
    return { etat: await synchroniser() };
  }
  async function nouveauSecret(motDePasse) { const sel = C.nouveauSel(); return { sel, tours: env.tours, cle: await C.deriver(motDePasse, sel, env.tours) }; }
  async function toutPrendre(lu) {
    await copier('Avant de prendre les données de Dropbox', true);
    adopter(lu);
    await noter([{ le: env.maintenant(), recu: 'toutes les données', envoye: '' }]);
  }
  /** Le prochain envoi remplacera le fichier trouvé dans Dropbox, sans le lire. */
  async function ecraser(distant) {
    if (!distant) return coffre.effacer('base');
    const rien = Object.assign({}, PR.store.snapshot()); PR.store.COLLECTIONS.forEach(c => { rien[c] = []; });
    return coffre.ecrire('base', nouvelleBase(distant.rev, clone(rien)));
  }

  async function abandonner() { provisoire = demande = null; await coffre.effacer('provisoire'); await coffre.effacer('demande'); }
  /** Étape de la mise en route en cours, ou null. */
  const liaisonEnCours = () => (provisoire ? { etape: 'motdepasse', existe: !!provisoire.rev } : demande ? { etape: 'code', adresse: demande.adresse } : null);

  /** Données d'ici remplacées (restauration d'une autre origine, réinitialisation) : l'utilisateur dit lesquelles garder. */
  async function choisir(garder) {
    const client = connecter(), distant = await client.etat();
    if (distant && garder === 'dropbox') {
      const lu = await recevoir(client, distant.rev, liaison.secret);
      await toutPrendre(lu);
      await coffre.ecrire('base', nouvelleBase(distant.rev, clone(lu)));
    } else await ecraser(distant);
    return synchroniser();
  }

  /** Mot de passe changé ailleurs : le nouveau est vérifié sur le fichier avant d'être adopté. */
  async function saisirMotDePasse(motDePasse) {
    const client = connecter(), distant = await client.etat();
    if (distant) {
      const contenu = await client.lire(distant.rev), f = C.lireEntete(contenu), cle = await C.deriver(motDePasse, f.sel, f.tours);
      await C.dechiffrer(contenu, cle);
      liaison.secret = { sel: f.sel, tours: f.tours, cle };
      await coffre.ecrire('secret', liaison.secret);
    }
    return synchroniser();
  }
  /** Mot de passe oublié : un nouveau est choisi et le fichier est remplacé par les données d'ici. */
  async function oublierMotDePasse(motDePasse) {
    const distant = await connecter().etat();
    liaison.secret = await nouveauSecret(motDePasse);
    await coffre.ecrire('secret', liaison.secret); await ecraser(distant);
    return synchroniser();
  }
  /** Le fichier est réécrit avec une nouvelle clé ; les autres appareils demanderont le nouveau mot de passe. */
  async function changerMotDePasse(motDePasse) {
    const e = await synchroniser();
    if (e.phase !== 'ok') throw C.erreur(e.code || 'etat', e.message || 'Synchronisation nécessaire avant de changer le mot de passe.');
    const secret = await nouveauSecret(motDePasse), base = await coffre.lire('base'), texte = JSON.stringify(PR.store.snapshot());
    const r = await connecter().ecrire(await C.chiffrer(texte, secret), base.rev);
    liaison.secret = secret;
    await coffre.ecrire('secret', secret); await coffre.ecrire('base', nouvelleBase(r.rev, JSON.parse(texte)));
    return poser('ok');
  }

  /** Délie cet appareil ; la dernière version commune est gardée pour pouvoir le relier sans rien perdre. effacer : retire aussi ses données et ses copies (téléphone rendu, prêté ou changé). */
  async function delier(effacer) {
    clearTimeout(minuterie);
    liaison = provisoire = demande = demandeTel = null;
    // Les autorisations des téléphones sont gardées : elles pourront encore être coupées une par une
    for (const k of ['jetons', 'secret', 'demande', 'provisoire', 'demandeTel'].concat(effacer ? ['base', 'cle', 'derniere', 'journal', 'copies', 'telephones'] : [])) await coffre.effacer(k);
    if (effacer) { cle = ''; telephones = []; PR.store.reset(); env.surDonnees(); }
    etat = { phase: 'absente', aVerifier: 0 };
    return poser('absente');
  }
  /** Annule une autorisation ; celle qui l'est déjà (depuis le site de Dropbox) ne gêne pas. */
  const retirer = jetons => PR.dropbox.client(jetons).revoquer().catch(e => { if (e.code !== 'autorisation') throw e; });
  /** Coupe tous les accès : chaque téléphone, puis cet appareil, qui est délié (ses données restent). */
  async function revoquer() {
    for (const t of telephones.slice()) await couperTelephone(t.id);
    await retirer(liaison.jetons);
    return delier(false);
  }

  // ----- Téléphones ---------------------------------------------------------------------------------------------------------
  // Chaque téléphone reçoit sa propre autorisation, demandée sur l'ordinateur : l'annuler ne coupe ni l'ordinateur ni un autre téléphone.
  async function demanderTelephone() {
    const d = await PR.dropbox.demander(liaison.jetons.cleApp);
    demandeTel = { verifieur: d.verifieur, adresse: d.adresse };
    await coffre.ecrire('demandeTel', demandeTel);
    return d.adresse;
  }
  async function abandonnerTelephone() { demandeTel = null; await coffre.effacer('demandeTel'); }
  const garderTelephones = l => { telephones = l; return coffre.ecrire('telephones', l); };
  /** Code recopié depuis Dropbox pour le téléphone. Rend le numéro de l'autorisation, à donner à lienTelephone. */
  async function validerCodeTelephone(code) {
    if (!demandeTel) throw C.erreur('autorisation', 'Recommencer l\'autorisation.');
    const jetons = await PR.dropbox.echanger(liaison.jetons.cleApp, code, demandeTel.verifieur);
    // Le fichier déposé par l'ordinateur doit être visible : sinon, le code vient d'un autre compte Dropbox
    if (!(await PR.dropbox.client(jetons).etat())) { await retirer(jetons); throw C.erreur('compte', 'Ce code vient d\'un autre compte Dropbox que celui de l\'ordinateur : changer de compte sur le site de Dropbox, puis recommencer.'); }
    const t = { id: C.base64url(C.aleatoire(6)), le: env.maintenant(), jetons };
    await garderTelephones([t].concat(telephones)); await abandonnerTelephone();
    return t.id;
  }
  /** Téléphone perdu, ou code montré par erreur : seul cet accès est annulé. */
  async function couperTelephone(id) {
    const t = telephones.find(x => x.id === id);
    if (!t) return false;
    await retirer(t.jetons); await garderTelephones(telephones.filter(x => x !== t));
    return true;
  }

  // ----- QR code pour le téléphone ----------------------------------------------------------------------------------------
  /** Lien d'installation : l'autorisation est après le « # », que le navigateur n'envoie à aucun serveur. Le mot de passe n'y est pas. */
  function lienTelephone(adresse, id) {
    const t = telephones.find(x => x.id === id);
    return t ? adresse.replace(/#.*$/, '') + '#relier=' + C.base64url(new TextEncoder().encode(JSON.stringify([1, t.jetons.cleApp, t.jetons.durable]))) : '';
  }
  function lireLien(fragment) {
    const m = /^#?\/?relier=([\w-]+)$/.exec(fragment || '');
    if (!m) return null;
    try { const [v, cleApp, durable] = JSON.parse(new TextDecoder().decode(C.deBase64url(m[1]))); return v === 1 && PR.dropbox.cleValide(cleApp) && typeof durable === 'string' && durable ? { cleApp, durable } : null; } catch (e) { return null; }
  }

  // ----- À vérifier -----------------------------------------------------------------------------------------------------------
  /** Reprend la valeur écartée d'un conflit du journal, ou le marque comme vu. */
  async function trancher(id, reprendre) {
    const j = await journal(), i = j.findIndex(y => y.id === id), x = j[i];
    if (!x || !x.conflit) return false;
    if (reprendre) {
      const r = Y.reprendreAutre(PR.store.snapshot(), x.conflit, env.maintenant());
      if (!r) return false;
      PR.store.remplacer(r); env.surDonnees();
    }
    j[i] = Object.assign({}, x, { vu: true, repris: !!reprendre });
    await coffre.ecrire('journal', j);
    etat.aVerifier = j.filter(y => y.conflit && !y.vu).length; env.surEtat(etat);
    return true;
  }

  // ----- Démarrage ---------------------------------------------------------------------------------------------------------------
  /** Reprend la liaison enregistrée. options : occupe, surDonnees, surEtat, coffre et maintenant (tests), delai. */
  async function demarrer(options = {}) {
    env = Object.assign(env, options);
    coffre = options.coffre || coffreNavigateur(PR.serviceData.cle + '-synchro');
    const [jetons, secret] = [await coffre.lire('jetons'), await coffre.lire('secret')];
    cle = (await coffre.lire('cle')) || '';
    etat.derniere = await coffre.lire('derniere'); provisoire = (await coffre.lire('provisoire')) || null; demande = (await coffre.lire('demande')) || null;
    telephones = (await coffre.lire('telephones')) || []; demandeTel = (await coffre.lire('demandeTel')) || null;
    PR.store.onChange(() => { if (!liaison || interne) return; if (etat.phase === 'ok') poser('attente'); if (['ok', 'attente', 'horsligne'].includes(etat.phase)) planifier(env.delai); else if (enCours) relancer = true; });
    if (!jetons || !secret) return poser('absente');
    liaison = { jetons, secret };
    etat.aVerifier = (await journal()).filter(x => x.conflit && !x.vu).length;
    return synchroniser();
  }

  PR.synchro = {
    demarrer, synchroniser, planifier, etat: () => etat, liee: () => !!liaison, occupee: () => !!enCours, appareil,
    demander, validerCode, validerLien, terminer, liaisonEnCours, abandonner, cleApp: () => cle,
    choisir, saisirMotDePasse, oublierMotDePasse, changerMotDePasse, delier, revoquer, lireLien,
    demanderTelephone, validerCodeTelephone, abandonnerTelephone, couperTelephone, lienTelephone, demandeTelephone: () => (demandeTel ? demandeTel.adresse : ''), telephones: () => telephones.map(({ id, le }) => ({ id, le })),
    journal, trancher, copies, restaurer
  };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
