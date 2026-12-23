/*
 * Magasin de données local.
 * Persistance dans localStorage (clé unique, JSON versionné).
 * Les changements de schéma passent par des MIGRATIONS : les données saisies
 * ne sont jamais effacées lors d'une mise à jour de l'application.
 * Chaque fiche porte sa date de création et de modification : la synchronisation s'en sert (v0.8).
 */
(function (PR) {
  'use strict';

  // Versions 0.1 à 0.8.0 : données rangées sous ANCIENNE. Une ancienne copie de l'application, rouverte par mégarde, y remplace
  // ce qu'elle ne sait pas lire par ses données de départ. Depuis la v0.8.1, les données ont leur propre clé, qu'elle ne touche pas.
  const ANCIENNE = PR.serviceData.cle + '-prevention-routiere';
  const KEY = ANCIENNE + ':donnees';
  const BACKUP_KEY = ANCIENNE + ':avant-migration';
  const ECART_KEY = ANCIENNE + ':illisible'; // données impossibles à lire, mises de côté
  const REPERE_KEY = ANCIENNE + ':reprise'; // date des données de l'ancienne version, au moment de leur reprise
  const ADRESSE_KEY = ANCIENNE + ':adresse'; // où se trouve l'application ouverte en dernier : l'installation des mises à jour s'en sert (v0.9)
  const COLLECTIONS = ['actions', 'modules', 'ecoles', 'agents', 'equipes', 'codes', 'planning', 'classes', 'seances', 'statuts', 'documents', 'archives'];
  // Collections présentes depuis la v0.1 : exigées avant migration d'un fichier importé.
  const COLLECTIONS_V1 = ['actions', 'modules', 'ecoles', 'agents', 'equipes', 'classes', 'seances', 'statuts', 'documents'];

  let db = null;
  const listeners = new Set();

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // ----- Migrations : MIGRATIONS[n] transforme un schéma n en n+1 -----------
  const MIGRATIONS = {
    // v1 → v2 (v0.2) : écoles officielles (identifiant = code UAI), maternelles incluses.
    1(data, seed) {
      const map = PR.serviceData.ecolesV1;
      data.classes.forEach(c => { if (map[c.ecoleId]) c.ecoleId = map[c.ecoleId]; });
      // Écoles v1 non reconnues (saisies à la main) : conservées telles quelles.
      const inconnues = data.ecoles.filter(e => !map[e.id]).map(e => Object.assign({ source: 'manuel', type: 'elementaire', statut: 'public' }, e));
      data.ecoles = clone(seed.ecoles).concat(inconnues);
      data.schemaVersion = 2;
      return data;
    },
    // v2 → v3 (v0.3) : agents réels, équipes, planning, codes.
    2(data, seed) {
      const ids = new Set(seed.agents.map(a => a.id));
      // Agents saisis à la main (hors liste d'origine v0.1) : conservés.
      const ORIGINE_V1 = PR.donnees.agentsOrigineV1;
      const ajoutes = data.agents.filter(a => !ORIGINE_V1.includes(a.id) && !ids.has(a.id));
      data.agents = clone(seed.agents).concat(ajoutes);
      data.equipes = clone(seed.equipes);
      data.codes = clone(seed.codes);
      data.planning = clone(seed.planning);
      const connus = new Set(data.agents.map(a => a.id));
      const seedSeances = Object.fromEntries(seed.seances.map(s => [s.id, s]));
      data.seances.forEach(s => {
        s.agentIds = (s.agentIds || []).filter(id => connus.has(id));
        const ref = seedSeances[s.id];
        if (!s.agentIds.length && ref && ref.date === s.date && ref.equipeId === s.equipeId) s.agentIds = ref.agentIds.slice();
      });
      data.planningSource = seed.planningSource;
      data.schemaVersion = 3;
      return data;
    },
    // v3 → v4 (v0.4) : historique des changements de statut et de date sur chaque séance.
    3(data) {
      data.seances.forEach(s => {
        if (!Array.isArray(s.historique)) s.historique = [];
        if (!Array.isArray(s.agentIds)) s.agentIds = [];
        if (!Array.isArray(s.classeIds)) s.classeIds = [];
      });
      data.schemaVersion = 4;
      return data;
    },
    // v4 → v5 (v0.5) : bibliothèque d'outils et archives des autres années scolaires.
    4(data, seed) {
      const ids = new Set(seed.documents.map(d => d.id));
      data.documents = clone(seed.documents).concat(data.documents.filter(d => !ids.has(d.id)));
      if (!Array.isArray(data.archives)) data.archives = [];
      if (!data.annee) data.annee = seed.annee;
      data.schemaVersion = 5;
      return data;
    },
    // v5 → v6 (v0.8) : identité du service rangée dans les données, pour que le téléphone la reçoive.
    5(data, seed) {
      if (!data.service) data.service = clone((db && db.service) || seed.service);
      data.schemaVersion = 6;
      return data;
    }
  };

  function migrate(data) {
    const target = PR.seed.schemaVersion;
    if (typeof data.schemaVersion !== 'number' || data.schemaVersion > target) {
      throw new Error('Version de schéma non prise en charge (' + data.schemaVersion + ')');
    }
    // L'application du téléphone est publiée sans les référentiels d'origine : elle ne convertit pas les très anciennes données
    if (PR.donnees.vide && data.schemaVersion < 5) throw new Error('Sauvegarde trop ancienne pour cet appareil : l\'importer d\'abord sur le PC, puis l\'exporter de nouveau');
    while (data.schemaVersion < target) {
      const step = MIGRATIONS[data.schemaVersion];
      if (!step) throw new Error('Aucune migration depuis le schéma ' + data.schemaVersion);
      data = step(data, PR.seed);
    }
    return data;
  }

  function lire(cle) { try { return JSON.parse(localStorage.getItem(cle)) || {}; } catch (e) { return {}; } }

  /** Données d'une version 0.1 à 0.8.0. Si une copie plus ancienne les a déjà remplacées, elle les avait d'abord mises de côté : ce sont celles-là. */
  function anciennes() {
    const cote = lire(BACKUP_KEY).schemaVersion || 0;
    return localStorage.getItem(cote > (lire(ANCIENNE).schemaVersion || 0) && cote <= PR.seed.schemaVersion ? BACKUP_KEY : ANCIENNE);
  }

  /**
   * Charge les données enregistrées, sans jamais les écraser : illisibles, elles sont mises de côté ;
   * plus récentes que cette version de l'application, elles sont refusées (erreur de code « recente ») et rien n'est écrit.
   */
  function load() {
    const propres = localStorage.getItem(KEY), raw = propres || anciennes();
    if (raw) {
      try {
        let lu = JSON.parse(raw);
        if (lu.schemaVersion > PR.seed.schemaVersion) throw Object.assign(new Error('Données enregistrées par une version plus récente de l\'application'), { code: 'recente' });
        const convertir = lu.schemaVersion !== PR.seed.schemaVersion, repere = (lu.meta || {}).modifieLe || '';
        if (convertir) {
          localStorage.setItem(BACKUP_KEY, raw); // copie de sécurité avant migration
          lu = migrate(lu);
        }
        db = lu;
        if (!propres) localStorage.setItem(REPERE_KEY, repere);
        if (convertir || !propres) save(convertir);
        return db;
      } catch (e) {
        if (e.code === 'recente') throw e;
        console.error('[store] lecture ou migration impossible : données mises de côté, données initiales chargées', e);
        localStorage.setItem(ECART_KEY, raw);
      }
    }
    db = clone(PR.seed);
    db.meta = { creeLe: new Date().toISOString(), modifieLe: new Date().toISOString(), appareil: deviceLabel() };
    save();
    return db;
  }

  function deviceLabel() {
    return /Android|iPhone|iPad/i.test(navigator.userAgent) ? 'mobile' : 'ordinateur';
  }

  function save(dater = true) {
    db.meta = db.meta || {};
    if (dater) db.meta.modifieLe = new Date().toISOString();
    localStorage.setItem(KEY, JSON.stringify(db));
    listeners.forEach(fn => { try { fn(db); } catch (e) { console.error(e); } });
  }

  function all(collection) {
    if (!COLLECTIONS.includes(collection)) throw new Error('Collection inconnue : ' + collection);
    return db[collection];
  }

  function get(collection, id) { return all(collection).find(x => x.id === id) || null; }

  function upsert(collection, item) {
    const list = all(collection);
    const i = list.findIndex(x => x.id === item.id);
    item.modifieLe = new Date().toISOString();
    // Date de création : posée une fois, conservée ensuite (deux fiches de même numéro ne se confondent pas)
    if (i < 0) item.creeLe = item.creeLe || item.modifieLe; else if (list[i].creeLe) item.creeLe = list[i].creeLe;
    if (i >= 0) list[i] = item; else list.push(item);
    save();
    return item;
  }

  function remove(collection, id) {
    const list = all(collection);
    const i = list.findIndex(x => x.id === id);
    if (i >= 0) { list.splice(i, 1); save(); return true; }
    return false;
  }

  function snapshot() { return db; }

  /**
   * Remplace l'ensemble des données (changement d'année, reconduction, import, synchronisation) en une seule écriture.
   * Les fiches changées sont datées, sauf si elles viennent d'un autre appareil (opts.dates = false).
   */
  function remplacer(nouveau, opts = {}) {
    COLLECTIONS.forEach(c => { if (!Array.isArray(nouveau[c])) throw new Error('Collection manquante : ' + c); });
    if (db && opts.dates !== false) PR.synchroRegles.estampiller(db, nouveau, new Date().toISOString(), opts.creation !== false);
    const avant = db;
    db = nouveau;
    try { save(opts.dates !== false); } catch (e) { db = avant; throw e; }
    return db;
  }

  function exportJSON() { return JSON.stringify(db, null, 2); }

  /** Données d'un fichier de sauvegarde, converties et contrôlées. Rien n'est modifié : une erreur dit en clair pourquoi le fichier est refusé. */
  function lireSauvegarde(text) {
    let data = JSON.parse(text);
    if (!data || typeof data !== 'object') throw new Error('Fichier invalide');
    COLLECTIONS_V1.forEach(c => { if (!Array.isArray(data[c])) throw new Error('Collection manquante : ' + c); });
    try { data = migrate(data); } catch (e) { throw e instanceof TypeError ? new Error('données abîmées, rien n\'a été modifié') : e; }
    return PR.controle.exiger(data);
  }
  function importJSON(text) { remplacer(lireSauvegarde(text), { creation: false }); }

  /** Retour aux données de départ : aucune trace des précédentes ne reste sur l'appareil. */
  function reset() { [KEY, ANCIENNE, BACKUP_KEY, ECART_KEY, REPERE_KEY].forEach(k => localStorage.removeItem(k)); load(); }

  /** Une ancienne copie de l'application (0.1 à 0.8.0) a enregistré quelque chose depuis la reprise de ses données : rend la date, sinon ''. */
  function ancienneOuverte() {
    const repere = localStorage.getItem(REPERE_KEY), le = (lire(ANCIENNE).meta || {}).modifieLe || '';
    return repere !== null && le !== repere ? le : '';
  }
  function ancienneVue() { localStorage.setItem(REPERE_KEY, (lire(ANCIENNE).meta || {}).modifieLe || ''); }

  /** Copies laissées par les versions précédentes ou avant une conversion : elles contiennent elles aussi des noms. */
  function oublierAnciennes() { [ANCIENNE, BACKUP_KEY, ECART_KEY].forEach(k => localStorage.removeItem(k)); }

  /** Données illisibles mises de côté par load(), telles quelles ; '' s'il n'y en a pas. */
  function illisibles() { return localStorage.getItem(ECART_KEY) || ''; }
  function oublierIllisibles() { localStorage.removeItem(ECART_KEY); }

  /** Relit les données enregistrées : une autre fenêtre de l'application a pu les changer. Rend vrai si elles ont changé. */
  function relire() {
    const raw = localStorage.getItem(KEY);
    if (!raw || (db && raw === JSON.stringify(db))) return false;
    const lu = JSON.parse(raw);
    if (lu.schemaVersion !== PR.seed.schemaVersion) return false;
    db = lu;
    return true;
  }

  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  PR.store = { load, save, all, get, upsert, remove, snapshot, remplacer, exportJSON, lireSauvegarde, importJSON, reset, relire, onChange, migrate, ancienneOuverte, ancienneVue, oublierAnciennes, illisibles, oublierIllisibles, KEY, ADRESSE_KEY, ANCIENNE, COLLECTIONS };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
