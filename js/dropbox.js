/*
 * Dropbox — échanges avec le dossier réservé à l'application (testé avec un faux serveur).
 * - Autorisation « PKCE » : l'utilisateur accepte sur le site de Dropbox et recopie un code ; aucun mot de passe Dropbox ne passe par ici.
 * - Les données : un seul fichier, déjà chiffré. L'envoi est refusé par Dropbox si un autre appareil a écrit entre-temps (rev) : rien n'est écrasé.
 * - Les documents importés : un fichier chiffré par document, sous un nom tiré au hasard, dans un dossier à part (v1.3).
 * Erreurs : { code } parmi reseau, autorisation, droits, conflit, absent, espace, patience, serveur.
 */
(function (PR) {
  'use strict';

  const API = 'https://api.dropboxapi.com', CONTENU = 'https://content.dropboxapi.com', SITE = 'https://www.dropbox.com';
  const FICHIER = '/donnees-chiffrees.json', DOSSIER = '/documents-chiffres';
  const DROITS = ['files.metadata.read', 'files.content.read', 'files.content.write'];
  const { erreur, base64url, aleatoire } = PR.chiffrement;
  const DELAI = 45000; // au-delà, la connexion est considérée comme perdue (réseau faible sur le terrain)
  const delaiPour = octets => DELAI + (Number(octets) || 0) / 100; // document : 10 secondes de plus par Mo
  /** Emplacement d'un document. Un nom venu d'un fichier modifié à la main ne peut rien désigner d'autre : ni les données, ni un autre dossier. */
  function cheminDe(depot) { if (!PR.documentsRegles.depotValide(depot)) throw erreur('format', 'La fiche de ce document est abîmée.'); return DOSSIER + '/' + depot + '.bin'; }
  const appeler = (...a) => PR.dropbox.fetch(...a);
  const injoignable = () => erreur('reseau', 'Dropbox est injoignable : pas de connexion internet, ou accès bloqué par le réseau.');
  /** Lit une réponse jusqu'au bout ; la connexion peut encore se couper pendant la lecture. */
  const corps = async (rep, forme) => { try { return await rep[forme](); } catch (e) { throw injoignable(); } };

  // ----- Autorisation ------------------------------------------------------------------------------
  /** Prépare une demande : adresse à ouvrir et vérificateur à garder jusqu'à la saisie du code. */
  async function demander(cleApp) {
    const verifieur = base64url(aleatoire(48));
    const defi = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifieur))));
    const p = new URLSearchParams({ client_id: cleApp, response_type: 'code', token_access_type: 'offline', code_challenge_method: 'S256', code_challenge: defi });
    return { verifieur, adresse: SITE + '/oauth2/authorize?' + p };
  }
  const cleValide = cle => /^[a-z0-9]{10,30}$/.test(cle);

  async function envoyerFormulaire(chemin, champs) {
    let rep;
    try { rep = await appeler(API + chemin, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(champs).toString() }); } catch (e) { throw injoignable(); }
    let d = {};
    try { d = await rep.json(); } catch (e) { /* message générique ci-dessous */ }
    if (rep.ok && d.access_token) return d;
    if (rep.status >= 500 || rep.status === 429) throw erreur('serveur', 'Dropbox ne répond pas pour le moment.');
    throw Object.assign(erreur('autorisation', 'Dropbox a refusé l\'autorisation.'), { detail: String(d.error_description || d.error || rep.status) });
  }
  const acces = d => ({ acces: d.access_token, expire: Date.now() + (Number(d.expires_in) || 3600) * 1000 });

  /** Échange le code recopié contre une autorisation durable. */
  async function echanger(cleApp, code, verifieur) {
    const d = await envoyerFormulaire('/oauth2/token', { grant_type: 'authorization_code', code: String(code).trim(), code_verifier: verifieur, client_id: cleApp });
    const accordes = String(d.scope || '').split(/\s+/), manquants = d.scope ? DROITS.filter(x => !accordes.includes(x)) : [];
    if (manquants.length) throw Object.assign(erreur('droits', 'Autorisations manquantes : ' + manquants.join(', ') + '. Sur le site de Dropbox, onglet « Autorisations » (Permissions), cochez-les, cliquez sur « Enregistrer les modifications » (Save changes), puis demandez un nouveau code.'), { manquants });
    if (!d.refresh_token) throw erreur('autorisation', 'Dropbox n\'a pas donné d\'autorisation durable.');
    return Object.assign({ cleApp, durable: d.refresh_token }, acces(d));
  }

  // ----- Fichier -------------------------------------------------------------------------------------
  /**
   * jetons = { cleApp, durable, acces, expire } ; surJetons(jetons) est appelée quand l'accès temporaire (4 h) est renouvelé.
   */
  function client(jetons, surJetons) {
    async function renouveler() {
      const d = await envoyerFormulaire('/oauth2/token', { grant_type: 'refresh_token', refresh_token: jetons.durable, client_id: jetons.cleApp });
      jetons = Object.assign({}, jetons, acces(d));
      if (surJetons) await surJetons(jetons);
    }
    async function requete(url, options, reessai) {
      if (!jetons.acces || jetons.expire < Date.now() + 60000) await renouveler();
      let rep;
      try { rep = await appeler(url, Object.assign({}, options, { headers: Object.assign({ Authorization: 'Bearer ' + jetons.acces }, options.headers) })); } catch (e) { throw injoignable(); }
      if (rep.ok) return rep;
      const texte = await rep.text().catch(() => ''), resume = (/"error_summary"\s*:\s*"([^"]*)"/.exec(texte) || [])[1] || texte.slice(0, 200);
      if (rep.status === 401 && !reessai && !/missing_scope/.test(resume)) { await renouveler(); return requete(url, options, true); }
      if (/missing_scope/.test(resume)) throw Object.assign(erreur('droits', 'Il manque une autorisation dans l\'onglet « Autorisations » (Permissions) de Dropbox.'), { manquants: DROITS });
      if (rep.status === 401) throw erreur('autorisation', 'L\'autorisation Dropbox n\'est plus valable.');
      if (rep.status === 409) {
        if (/not_found/.test(resume)) throw erreur('absent', 'Le fichier n\'existe pas dans Dropbox.');
        if (/conflict/.test(resume)) throw erreur('conflit', 'Un autre appareil vient d\'écrire.');
        if (/insufficient_space/.test(resume)) throw erreur('espace', 'Le compte Dropbox est plein.');
      }
      if (rep.status === 429) throw Object.assign(erreur('patience', 'Dropbox demande de patienter.'), { attendre: Number(rep.headers.get('Retry-After') || (/"retry_after"\s*:\s*(\d+)/.exec(texte) || [])[1]) || 60 });
      if (rep.status >= 500) throw erreur('serveur', 'Dropbox ne répond pas pour le moment.');
      throw Object.assign(erreur('serveur', 'Réponse inattendue de Dropbox (' + rep.status + ').'), { detail: resume });
    }
    const arg = o => ({ 'Dropbox-API-Arg': JSON.stringify(o) });
    const demande = o => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });

    return {
      jetons: () => jetons,
      /** Version actuelle du fichier : { rev } ou null s'il n'existe pas encore. */
      async etat() {
        try { const d = await corps(await requete(API + '/2/files/get_metadata', demande({ path: FICHIER })), 'json'); return { rev: d.rev }; } catch (e) { if (e.code === 'absent') return null; throw e; }
      },
      /** Contenu d'une version précise : ce qui est lu correspond toujours à rev, même si le fichier change entre-temps. */
      async lire(rev) { return corps(await requete(CONTENU + '/2/files/download', { method: 'POST', headers: arg({ path: 'rev:' + rev }) }), 'text'); },
      /** Écrit le fichier : rev = version remplacée (null : création). Refusé (« conflit ») si elle n'est plus la dernière. */
      async ecrire(contenu, rev) {
        const mode = rev ? { '.tag': 'update', update: rev } : 'add';
        const d = await corps(await requete(CONTENU + '/2/files/upload', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/octet-stream' }, arg({ path: FICHIER, mode, autorename: false, mute: true, strict_conflict: false })), body: contenu }), 'json');
        return { rev: d.rev };
      },
      // ----- Documents importés -----
      /** Documents présents dans Dropbox : nom du dépôt → taille en octets. */
      async documents() {
        const m = new Map();
        try {
          let d = await corps(await requete(API + '/2/files/list_folder', demande({ path: DOSSIER, limit: 1000 })), 'json');
          for (;;) {
            d.entries.forEach(x => { const depot = x['.tag'] === 'file' ? x.name.replace(/\.bin$/, '') : ''; if (PR.documentsRegles.depotValide(depot)) m.set(depot, x.size); });
            if (!d.has_more) return m;
            d = await corps(await requete(API + '/2/files/list_folder/continue', demande({ cursor: d.cursor })), 'json');
          }
        } catch (e) { if (e.code === 'absent') return m; throw e; } // aucun document envoyé pour le moment
      },
      /** Envoie un document. Son nom ne sert qu'à lui : un envoi recommencé remplace le même contenu. */
      async deposer(depot, octets) { await requete(CONTENU + '/2/files/upload', { method: 'POST', delai: delaiPour(octets.length), headers: Object.assign({ 'Content-Type': 'application/octet-stream' }, arg({ path: cheminDe(depot), mode: 'overwrite', autorename: false, mute: true })), body: octets }); },
      async telecharger(depot, taille) { return new Uint8Array(await corps(await requete(CONTENU + '/2/files/download', { method: 'POST', delai: delaiPour(taille), headers: arg({ path: cheminDe(depot) }) }), 'arrayBuffer')); },
      async supprimer(depot) { try { await requete(API + '/2/files/delete_v2', demande({ path: cheminDe(depot) })); } catch (e) { if (e.code !== 'absent') throw e; } },

      /** Annule cette autorisation, et elle seule : les autres appareils ont chacun la leur. */
      async revoquer() { await requete(API + '/2/auth/token/revoke', { method: 'POST' }); }
    };
  }

  PR.dropbox = { FICHIER, DOSSIER, DROITS, SITE, cleValide, demander, echanger, client, fetch: (url, { delai, ...o }) => fetch(url, Object.assign({ signal: AbortSignal.timeout(delai || DELAI) }, o)) };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
