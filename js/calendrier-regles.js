/*
 * Calendrier — jours fériés et vacances scolaires, fonctions pures (testées).
 * Jours fériés : calculés (date de Pâques par l'algorithme de Meeus / Butcher).
 * Vacances scolaires : zone B, académie d'Aix-Marseille, source officielle
 *   data.education.gouv.fr, jeu « fr-en-calendrier-scolaire », extrait du 17/12/2026
 *   conservé dans docs/sources/calendrier-scolaire-zone-b_2026-12-17.json.
 *   Les dates ci-dessous sont les jours de vacances (premier et dernier jour inclus),
 *   en heure de Paris : la source donne le début à minuit et la reprise des cours.
 */
(function (PR) {
  'use strict';

  const pad = n => String(n).padStart(2, '0');
  const iso = (y, m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCFullYear() + '-' + pad(x.getUTCMonth() + 1) + '-' + pad(x.getUTCDate()); };
  const ajouterJours = (s, n) => { const [y, m, d] = s.split('-').map(Number); return iso(y, m, d + n); };
  /** Jour de la semaine d'une date ISO : 0 = dimanche … 6 = samedi. */
  const jourSemaine = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
  const estWeekEnd = s => { const j = jourSemaine(s); return j === 0 || j === 6; };

  /** Dimanche de Pâques (calendrier grégorien). */
  function paques(annee) {
    const a = annee % 19, b = Math.floor(annee / 100), c = annee % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mois = Math.floor((h + l - 7 * m + 114) / 31), jour = ((h + l - 7 * m + 114) % 31) + 1;
    return iso(annee, mois, jour);
  }

  /** Les 11 jours fériés légaux de métropole pour une année, triés. */
  function joursFeries(annee) {
    const p = paques(annee);
    return [
      { date: iso(annee, 1, 1), libelle: 'Jour de l\'An' },
      { date: ajouterJours(p, 1), libelle: 'Lundi de Pâques' },
      { date: iso(annee, 5, 1), libelle: 'Fête du Travail' },
      { date: iso(annee, 5, 8), libelle: 'Victoire 1945' },
      { date: ajouterJours(p, 39), libelle: 'Ascension' },
      { date: ajouterJours(p, 50), libelle: 'Lundi de Pentecôte' },
      { date: iso(annee, 7, 14), libelle: 'Fête nationale' },
      { date: iso(annee, 8, 15), libelle: 'Assomption' },
      { date: iso(annee, 11, 1), libelle: 'Toussaint' },
      { date: iso(annee, 11, 11), libelle: 'Armistice 1918' },
      { date: iso(annee, 12, 25), libelle: 'Noël' }
    ].sort((a, b) => a.date.localeCompare(b.date));
  }

  const cacheFeries = {};
  /** Jour férié à cette date (objet { date, libelle }) ou null. */
  function ferie(s) {
    if (!s) return null;
    const y = Number(s.slice(0, 4));
    cacheFeries[y] = cacheFeries[y] || joursFeries(y);
    return cacheFeries[y].find(f => f.date === s) || null;
  }

  // Vacances scolaires zone B — académie d'Aix-Marseille (source officielle, voir en-tête).
  // fin: null = date de fin non encore publiée (on considère la fin de l'année scolaire, 31 août).
  const VACANCES = [
    { annee: '2026-2027', libelle: 'Vacances de la Toussaint', debut: '2026-10-17', fin: '2026-11-01' },
    { annee: '2026-2027', libelle: 'Vacances de Noël', debut: '2026-12-19', fin: '2027-01-03' },
    { annee: '2026-2027', libelle: 'Vacances d\'hiver', debut: '2027-02-20', fin: '2027-03-07' },
    { annee: '2026-2027', libelle: 'Vacances de printemps', debut: '2027-04-17', fin: '2027-05-02' },
    { annee: '2026-2027', libelle: 'Pont de l\'Ascension', debut: '2027-05-07', fin: '2027-05-07' },
    { annee: '2026-2027', libelle: 'Vacances d\'été', debut: '2027-07-03', fin: '2027-09-01' },
    { annee: '2027-2028', libelle: 'Vacances de la Toussaint', debut: '2027-10-23', fin: '2027-11-07' },
    { annee: '2027-2028', libelle: 'Vacances de Noël', debut: '2027-12-18', fin: '2028-01-02' },
    { annee: '2027-2028', libelle: 'Vacances d\'hiver', debut: '2028-02-05', fin: '2028-02-20' },
    { annee: '2027-2028', libelle: 'Vacances de printemps', debut: '2028-04-08', fin: '2028-04-23' },
    { annee: '2027-2028', libelle: 'Pont de l\'Ascension', debut: '2028-05-25', fin: '2028-05-28' },
    { annee: '2027-2028', libelle: 'Vacances d\'été', debut: '2028-07-04', fin: null }
  ];
  const finEffective = v => v.fin || (v.debut.slice(0, 4) + '-08-31');

  /** Période de vacances contenant cette date, ou null. */
  function vacances(s, liste) {
    if (!s) return null;
    return (liste || VACANCES).find(v => s >= v.debut && s <= finEffective(v)) || null;
  }

  /** Une date est-elle couverte par les données de vacances (années scolaires connues) ? */
  function anneeCouverte(s, liste) {
    const annees = new Set((liste || VACANCES).map(v => v.annee));
    const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7));
    const debut = m >= 9 ? y : y - 1;
    return annees.has(debut + '-' + (debut + 1));
  }

  /** Lundi de la semaine d'une date ISO. */
  const lundi = s => ajouterJours(s, -((jourSemaine(s) + 6) % 7));

  /** Les jours affichés pour une vue « mois » (6 semaines du lundi au dimanche) ou « semaine ». */
  function joursVue(vue, s) {
    const debut = vue === 'semaine' ? lundi(s) : lundi(s.slice(0, 8) + '01');
    const n = vue === 'semaine' ? 7 : 42;
    return Array.from({ length: n }, (_, i) => ajouterJours(debut, i));
  }

  /** Décale une date d'une période (mois ou semaine). */
  function decaler(vue, s, n) {
    if (vue === 'semaine') return ajouterJours(s, 7 * n);
    const [y, m] = s.split('-').map(Number);
    return iso(y, m + n, 1);
  }

  PR.calendrier = { VACANCES, paques, joursFeries, ferie, vacances, finEffective, anneeCouverte, jourSemaine, estWeekEnd, ajouterJours, lundi, joursVue, decaler };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
