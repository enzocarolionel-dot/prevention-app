/*
 * Chiffrement du fichier de synchronisation (testé).
 * Dropbox ne reçoit que ce fichier : données compressées, puis chiffrées (AES-256-GCM) avec une clé tirée du mot de passe
 * (PBKDF2-SHA-256, 600 000 tours, sel aléatoire). Le mot de passe n'est enregistré nulle part ; la clé reste sur l'appareil,
 * sous une forme que l'application peut utiliser mais pas relire.
 * Un document importé a sa propre clé, tirée au hasard et gardée dans sa fiche, donc dans les données que protège le mot de passe.
 */
(function (PR) {
  'use strict';

  const FORMAT = 'prevention-chiffre', VERSION = 1, TOURS = 600000;
  const erreur = (code, message) => Object.assign(new Error(message), { code });

  function enBase64(octets) {
    let s = '';
    for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode.apply(null, octets.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const deBase64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
  const base64url = octets => enBase64(octets).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const deBase64url = t => deBase64(t.replace(/-/g, '+').replace(/_/g, '/'));
  const aleatoire = n => crypto.getRandomValues(new Uint8Array(n));

  async function passer(octets, flux) { return new Uint8Array(await new Response(new Blob([octets]).stream().pipeThrough(flux)).arrayBuffer()); }

  // ----- Mot de passe -------------------------------------------------------------------------
  /** Espaces de début et de fin (clavier du téléphone) et doubles espaces ignorés. */
  const nettoyer = m => String(m || '').normalize('NFKC').trim().replace(/\s+/g, ' ');
  function verifierMotDePasse(m) {
    const t = nettoyer(m);
    if (t.length < 12) return { ok: false, raison: 'Au moins 12 caractères : par exemple quatre mots séparés par des espaces.' };
    if (/^[\d\s./-]+$/.test(t)) return { ok: false, raison: 'Ajouter des lettres : un numéro ou une date se devine trop vite.' };
    if (new Set(t.toLowerCase()).size < 6) return { ok: false, raison: 'Trop de caractères identiques.' };
    return { ok: true, valeur: t };
  }
  /** Mot de passe facile à lire et à taper (« rimo-tadu-belo-vani ») : 80 possibilités par syllabe, soit 50 bits. */
  function proposerMotDePasse() {
    const C = 'bcdfgjklmnprstvz', V = 'aeiou', syllabe = () => {
      let x; do { x = aleatoire(1)[0]; } while (x >= 240); // tirage uniforme parmi 80
      return C[Math.floor(x % 80 / 5)] + V[x % 5];
    };
    return [0, 1, 2, 3].map(() => syllabe() + syllabe()).join('-');
  }

  // ----- Clé et fichier -------------------------------------------------------------------------
  const nouveauSel = () => enBase64(aleatoire(16));
  /** Clé du mot de passe : environ une seconde de calcul, ce qui ralentit d'autant les essais d'un tiers. */
  async function deriver(motDePasse, sel, tours = TOURS) {
    const matiere = await crypto.subtle.importKey('raw', new TextEncoder().encode(nettoyer(motDePasse)), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: deBase64(sel), iterations: tours }, matiere, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  const entete = (sel, tours) => new TextEncoder().encode(JSON.stringify([FORMAT, VERSION, tours, sel]));

  /** secret = { cle, sel, tours }. Rend le texte du fichier à envoyer. */
  async function chiffrer(texte, secret) {
    const iv = aleatoire(12), clair = await passer(new TextEncoder().encode(texte), new CompressionStream('gzip'));
    const code = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: entete(secret.sel, secret.tours) }, secret.cle, clair);
    return JSON.stringify({ format: FORMAT, version: VERSION, tours: secret.tours, sel: secret.sel, iv: enBase64(iv), contenu: enBase64(new Uint8Array(code)) });
  }

  /** Lit l'en-tête sans le mot de passe ; refuse un fichier étranger ou d'une version plus récente. */
  function lireEntete(contenu) {
    let f = null;
    try { f = JSON.parse(contenu); } catch (e) { /* refusé ci-dessous */ }
    if (!f || f.format !== FORMAT || typeof f.sel !== 'string' || typeof f.iv !== 'string' || typeof f.contenu !== 'string') throw erreur('format', 'Le fichier trouvé dans Dropbox n\'a pas été écrit par l\'application.');
    if (f.version > VERSION) throw erreur('version', 'Le fichier a été écrit par une version plus récente de l\'application : mettre à jour cet appareil.');
    if (!Number.isInteger(f.tours) || f.tours < 100000 || f.tours > 5000000) throw erreur('format', 'Le fichier trouvé dans Dropbox est abîmé.');
    return f;
  }

  async function dechiffrer(contenu, cle) {
    const f = lireEntete(contenu);
    let clair;
    try { clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deBase64(f.iv), additionalData: entete(f.sel, f.tours) }, cle, deBase64(f.contenu)); } catch (e) { throw erreur('motdepasse', 'Mot de passe incorrect.'); }
    return new TextDecoder().decode(await passer(new Uint8Array(clair), new DecompressionStream('gzip')));
  }

  // ----- Documents importés -------------------------------------------------------------------------
  const MARQUE = 'PRDOC1', TETE = MARQUE.length + 12, SURPOIDS = TETE + 16; // marque, tirage au hasard, contrôle d'AES-GCM
  const cleDocument = (cle, usage) => crypto.subtle.importKey('raw', deBase64url(cle), 'AES-GCM', false, [usage]);
  const aad = depot => new TextEncoder().encode(MARQUE + depot); // un document ne peut pas être mis à la place d'un autre
  async function chiffrerOctets(octets, cle, depot) {
    const iv = aleatoire(12), code = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(depot) }, await cleDocument(cle, 'encrypt'), octets));
    const r = new Uint8Array(TETE + code.length);
    r.set(new TextEncoder().encode(MARQUE)); r.set(iv, MARQUE.length); r.set(code, TETE);
    return r;
  }
  async function dechiffrerOctets(code, cle, depot) {
    try {
      if (new TextDecoder().decode(code.subarray(0, MARQUE.length)) !== MARQUE) throw new Error('marque');
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: code.slice(MARQUE.length, TETE), additionalData: aad(depot) }, await cleDocument(cle, 'decrypt'), code.subarray(TETE)));
    } catch (e) { throw erreur('format', 'Ce document est abîmé : il ne peut pas être ouvert.'); }
  }

  PR.chiffrement = { TOURS, SURPOIDS, nettoyer, verifierMotDePasse, proposerMotDePasse, nouveauSel, deriver, chiffrer, dechiffrer, lireEntete, chiffrerOctets, dechiffrerOctets, aleatoire, base64url, deBase64url, enBase64, erreur };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
