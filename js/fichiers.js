/*
 * Documents importés — copies gardées sur l'appareil et échanges avec Dropbox (testé avec plusieurs appareils et un faux Dropbox).
 * À l'import, un document est chiffré une fois pour toutes avec une clé tirée au hasard. Cette clé est dans sa fiche, donc dans les données que protège
 * le mot de passe. L'appareil et Dropbox gardent les mêmes octets illisibles, sous un nom tiré au hasard. Le fichier d'une fiche ne change jamais.
 * - Les données passent d'abord, les documents ensuite et à part : un long envoi ne retarde pas une séance saisie sur le terrain.
 * - L'autre appareil reçoit la fiche tout de suite, et le document à sa première ouverture ; il le garde ensuite, même sans réseau.
 * - Document supprimé ici : retiré de Dropbox après l'échange, une fois sûr que sa fiche ne revient pas. Fiche disparue autrement (suppression reçue,
 *   sauvegarde restaurée) : la copie d'ici est effacée, celle de Dropbox est gardée 30 jours, pour pouvoir revenir en arrière.
 */
(function (PR) {
  'use strict';

  const C = PR.chiffrement;
  const GARDE = 30 * 86400000, UNE_MINUTE = 60000;
  const prevue = e => typeof e.code === 'string'; // erreur de l'application ; celles du navigateur ont un numéro ou rien
  const passagere = e => ['reseau', 'serveur', 'patience'].includes(e.code); // se règle toute seule : on réessaie
  /** Inutile d'essayer les documents suivants. Une réponse inattendue (detail) peut au contraire ne concerner que celui-ci. */
  const generale = e => !prevue(e) || ['reseau', 'patience', 'delie', 'autorisation', 'droits', 'espace'].includes(e.code) || (e.code === 'serveur' && !e.detail);

  let coffre = null, etats = new Map(), enCours = null, suite = null, probleme = null, envoi = '', epoque = 0, echecs = 0, reprise = 0;
  let env = { maintenant: () => new Date().toISOString(), surEtat() {} };

  const D = () => PR.documentsRegles, instant = () => Date.parse(env.maintenant());
  /** Fiches qui portent un document importé : nom du dépôt → fiche. */
  const fiches = () => new Map(PR.store.all('documents').filter(D().estImporte).map(d => [d.fichier.depot, d]));

  // ----- Ce que l'appareil sait de chaque document -------------------------------------------------------------------
  // { le, taille, ici (octets présents), envoye (date), retirer (supprimé par l'utilisateur), absent (fiche disparue depuis cette date) }
  /** À appeler après chaque attente : si l'appareil a été effacé entre-temps, plus rien n'est enregistré. */
  const temoin = () => { const n = epoque; return () => { if (n !== epoque) throw C.erreur('delie', 'Appareil effacé pendant l\'opération.'); }; };
  async function noter(depot, modif, encore) {
    const e = Object.assign({ le: env.maintenant(), taille: 0, ici: false, envoye: '', retirer: false, absent: '' }, await coffre.lire('etat:' + depot), modif);
    encore();
    await coffre.ecrire('etat:' + depot, e);
    encore(); etats.set(depot, e);
  }
  async function oublier(depot) { await coffre.effacer('octets:' + depot); await coffre.effacer('etat:' + depot); etats.delete(depot); }
  async function relire(encore) {
    const m = new Map();
    for (const k of await coffre.cles()) if (String(k).startsWith('etat:')) { const e = await coffre.lire(k); if (e) m.set(k.slice(5), e); }
    encore(); etats = m;
  }

  // ----- Importer --------------------------------------------------------------------------------------------------------
  async function octetsDe(fichier) {
    try { return new Uint8Array(await fichier.arrayBuffer()); } catch (e) { throw C.erreur('lecture', 'lecture impossible. S\'il vient d\'un espace en ligne, l\'enregistrer d\'abord sur cet appareil.'); }
  }
  /** Vérifie un fichier choisi par l'utilisateur, sans rien enregistrer. Rend { fichier, nom, taille, empreinte, date }, ou une erreur dont le message suit le nom du fichier. */
  async function preparer(fichier) {
    const nom = D().nettoyerNom(fichier.name, fichier.type), refus = D().refus(nom, fichier.size);
    if (refus) throw C.erreur('refuse', refus);
    const octets = await octetsDe(fichier);
    if (!octets.length) throw C.erreur('refuse', D().refus(nom, 0));
    const empreinte = C.base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', octets)).slice(0, 16));
    const double = PR.store.all('documents').find(d => D().estImporte(d) && d.fichier.empreinte === empreinte);
    if (double) throw C.erreur('refuse', 'déjà dans la bibliothèque, sous le titre « ' + double.titre + ' »' + (double.actif === false ? ' (masqué)' : '') + '.');
    const le = new Date(fichier.lastModified || env.maintenant());
    return { fichier, nom, taille: octets.length, empreinte, date: isNaN(le) ? '' : new Date(le - le.getTimezoneOffset() * UNE_MINUTE).toISOString().slice(0, 10) };
  }
  const hexa = octets => Array.from(octets, x => x.toString(16).padStart(2, '0')).join('');
  /** Chiffre un fichier vérifié et le garde sur l'appareil. Rend ce que la fiche doit contenir ; l'envoi suit le prochain échange. */
  async function garder(p) {
    if (!coffre) throw C.erreur('interne', 'ce navigateur ne permet pas de garder des documents.');
    const encore = temoin(), depot = hexa(C.aleatoire(16)), cle = C.base64url(C.aleatoire(32)), code = await C.chiffrerOctets(await octetsDe(p.fichier), cle, depot);
    encore();
    await noter(depot, { taille: p.taille, ici: true }, encore); // avant les octets : un import interrompu laisse une trace, donc sera nettoyé
    try { await coffre.ecrire('octets:' + depot, code); } catch (e) {
      await oublier(depot).catch(() => {});
      throw e && e.name === 'QuotaExceededError' ? C.erreur('place', 'plus assez de place sur cet appareil.') : e;
    }
    encore();
    return { taille: p.taille, date: p.date, fichier: { nom: p.nom, depot, cle, empreinte: p.empreinte } };
  }

  // ----- Ouvrir ------------------------------------------------------------------------------------------------------------
  /** Contenu d'un document, en clair. S'il n'est pas sur cet appareil, il est reçu de Dropbox, puis gardé pour la fois suivante. */
  async function lire(doc) {
    const { depot, cle } = doc.fichier, encore = temoin(), ici = coffre ? await coffre.lire('octets:' + depot) : null;
    encore();
    if (ici) try { return await C.dechiffrerOctets(ici, cle, depot); } catch (e) { if (e.code !== 'format') throw e; } // copie d'ici abîmée : on reprend celle de Dropbox
    const a = PR.synchro.acces();
    if (!a) throw C.erreur('absent', 'Ce document n\'est pas sur cet appareil, qui n\'est pas relié à Dropbox.');
    let code;
    try { code = await a.client.telecharger(depot, doc.taille); } catch (e) {
      if (e.code === 'absent') throw C.erreur('absent', 'Ce document n\'est pas dans Dropbox. Sur l\'appareil qui l\'a importé, ouvrez Synchronisation avec du réseau et cliquez sur « Synchroniser maintenant », puis réessayez ici.');
      if (e.code === 'reseau') throw C.erreur('reseau', 'Ce document n\'est pas encore sur cet appareil : il faut du réseau pour l\'ouvrir la première fois.');
      throw e;
    }
    const clair = await C.dechiffrerOctets(code, cle, depot);
    a.encore(); encore();
    if (coffre) try { await coffre.ecrire('octets:' + depot, code); encore(); await noter(depot, { taille: clair.length, ici: true, envoye: env.maintenant() }, encore); } catch (e) {
      if (e.code === 'delie') { await coffre.effacer('octets:' + depot); throw e; }
      // plus de place sur l'appareil : le document s'ouvre quand même
    }
    env.surEtat();
    return clair;
  }

  // ----- Supprimer -----------------------------------------------------------------------------------------------------------
  /** À appeler juste avant de supprimer la fiche : le document sera effacé partout après le prochain échange. */
  async function retirer(depot) { if (coffre) await noter(depot, { retirer: true }, temoin()); }
  /** Téléphone rendu, prêté ou changé : aucun document ne reste sur l'appareil. Dropbox n'est pas touché. */
  async function effacer() { epoque++; etats = new Map(); probleme = suite = null; envoi = ''; echecs = reprise = 0; if (coffre) await coffre.vider(); }

  // ----- Échange avec Dropbox -----------------------------------------------------------------------------------------------------
  /** a = { client, encore } (PR.synchro.acces), ou null si l'appareil n'est pas relié : seul le ménage d'ici est fait. */
  async function passer(a, force) {
    const veille = temoin(), encore = () => { veille(); if (a) a.encore(); }, dire = (depot, modif) => noter(depot, modif, encore);
    let premiere = null;
    /** Un document qui échoue ne retient pas les autres, sauf si la cause les touche tous. */
    const essayer = async fn => { try { await fn(); } catch (e) { if (generale(e)) throw e; premiere = premiere || e; } };
    await relire(encore);

    // 1. Ce qu'il y a vraiment dans Dropbox : un envoi coupé juste avant la réponse a pu aboutir, un document a pu y être effacé ou oublié
    if (a && (enAttente().length || (force && (etats.size || fiches().size)))) {
      const la = await a.client.documents();
      encore();
      for (const [depot, e] of [...etats]) {
        const complet = la.get(depot) === e.taille + C.SURPOIDS;
        if (e.ici && complet && !e.envoye) await dire(depot, { envoye: env.maintenant() });
        if (e.ici && !complet && e.envoye && fiches().has(depot)) await dire(depot, { envoye: '' }); // sera renvoyé ; sans fiche, il a été supprimé par un autre appareil
      }
      for (const depot of la.keys()) if (!etats.has(depot) && !fiches().has(depot)) await dire(depot, { envoye: env.maintenant(), absent: env.maintenant() });
    }

    // 2. Documents dont la fiche n'existe plus
    for (const [depot, e] of [...etats]) await essayer(async () => {
      if (fiches().has(depot)) { if (e.retirer || e.absent) await dire(depot, { retirer: false, absent: '' }); return; } // fiche revenue ou conservée : le document reste
      if (e.retirer || (e.absent && instant() - Date.parse(e.absent) > GARDE)) {
        if (a) { await a.client.supprimer(depot); encore(); }
        if (a || !e.envoye) { await oublier(depot); encore(); return; }
      } else if (!e.absent) await dire(depot, { absent: env.maintenant() });
      if (e.ici && e.envoye) { await coffre.effacer('octets:' + depot); encore(); await dire(depot, { ici: false }); }
    });

    // 3. Documents importés ici, du plus ancien au plus récent
    if (a) for (const [depot] of enAttente()) await essayer(async () => {
      const doc = fiches().get(depot); // relue à chaque tour : un envoi peut durer, et la fiche être supprimée entre-temps
      if (!doc) return;
      const code = await coffre.lire('octets:' + depot);
      encore();
      if (!code) { await dire(depot, { ici: false }); return; }
      envoi = doc.titre; env.surEtat();
      await a.client.deposer(depot, code);
      encore();
      await dire(depot, { envoye: env.maintenant() });
      env.surEtat();
    });
    if (premiere) throw premiere;
    return true;
  }

  /** Lance un passage. force : demandé par l'utilisateur ou à l'ouverture ; sinon, après un échec, les essais s'espacent (de 1 à 30 minutes) pour ménager le forfait du téléphone. */
  function echanger(a, force) {
    if (!coffre || (!force && instant() < reprise)) return Promise.resolve();
    if (enCours) { suite = { a, force: force || !!(suite && suite.force) }; return enCours; }
    const veille = temoin();
    enCours = Promise.resolve().then(() => PR.coffre.seul('documents', () => passer(a, force)))
      .then(r => { if (!r) return relire(veille); probleme = null; echecs = reprise = 0; }) // une autre fenêtre s'en occupe : on relit seulement où elle en est
      .catch(e => {
        if (e.code === 'delie') return;
        if (!prevue(e)) console.error('[documents]', e);
        const passager = passagere(e);
        reprise = passager ? instant() + UNE_MINUTE * Math.min(30, 2 ** echecs++) : Infinity;
        probleme = { passager, message: e.code === 'espace' ? 'Votre Dropbox est plein : faites de la place, puis cliquez sur « Synchroniser maintenant ».' : prevue(e) ? e.message : 'Erreur inattendue : ' + e.message };
      })
      .then(() => { enCours = null; envoi = ''; env.surEtat(); if (suite) { const s = suite; suite = null; return echanger(s.a, s.force); } });
    return enCours;
  }

  // ----- État affiché ---------------------------------------------------------------------------------------------------------------
  /** Documents importés ici qui ne sont pas encore dans Dropbox, du plus ancien au plus récent. */
  function enAttente() { const f = fiches(); return [...etats].filter(([depot, e]) => e.ici && !e.envoye && f.has(depot)).sort((x, y) => x[1].le.localeCompare(y[1].le)); }
  /** { n, octets : ce qui attend son envoi ; envoi : titre du document qui part ; probleme : { passager, message } du dernier essai, ou null }. */
  const etat = () => { const l = enAttente(); return { n: l.length, octets: l.reduce((s, x) => s + x[1].taille, 0), envoi, probleme }; };
  /** Où est ce document : 'ici', 'attente' (ici, pas encore dans Dropbox) ou 'dropbox' (pas encore sur cet appareil). */
  function ou(doc) { const e = etats.get(doc.fichier.depot); return !e || !e.ici ? 'dropbox' : e.envoye || !PR.synchro.liee() ? 'ici' : 'attente'; }

  async function demarrer(options) {
    coffre = null; etats = new Map(); probleme = suite = null; envoi = ''; echecs = reprise = 0;
    env = { maintenant: options.maintenant || env.maintenant, surEtat: options.surEtat || env.surEtat };
    await options.coffre.cles(); // refusé par le navigateur (navigation privée) : les données continuent sans les documents
    coffre = options.coffre;
    await relire(temoin());
  }

  PR.fichiers = { demarrer, preparer, garder, lire, retirer, oublier, effacer, echanger, etat, ou, pret: () => !!coffre, fini: () => enCours || Promise.resolve() };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
