/*
 * Coffre de l'appareil : base de clés et de valeurs du navigateur (IndexedDB), hors des données exportées.
 * Deux coffres séparés : « synchro » (autorisations, clé, copies de sécurité) et « documents » (documents importés, chiffrés).
 */
(function (PR) {
  'use strict';

  function ouvrir(nom) {
    let ouverture = null;
    const base = () => ouverture || (ouverture = new Promise((ok, ko) => {
      const r = indexedDB.open(nom, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('coffre');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { ouverture = null; ko(r.error); };
    }));
    const faire = (mode, fn) => base().then(b => new Promise((ok, ko) => {
      const t = b.transaction('coffre', mode), r = fn(t.objectStore('coffre'));
      t.oncomplete = () => ok(r.result); t.onabort = t.onerror = () => ko(t.error);
    }));
    return {
      lire: k => faire('readonly', s => s.get(k)), ecrire: (k, v) => faire('readwrite', s => s.put(v, k)), effacer: k => faire('readwrite', s => s.delete(k)),
      cles: () => faire('readonly', s => s.getAllKeys()), vider: () => faire('readwrite', s => s.clear())
    };
  }

  /** Un travail ne se fait que dans une seule fenêtre de l'application à la fois : rend null si une autre s'en occupe déjà. */
  function seul(nom, fn) {
    if (typeof navigator === 'undefined' || !navigator.locks) return fn();
    return navigator.locks.request(PR.serviceData.cle + '-' + nom, { ifAvailable: true }, v => (v ? fn() : null)).catch(e => { if (e.name === 'SecurityError') return fn(); throw e; });
  }

  PR.coffre = { ouvrir, seul };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
