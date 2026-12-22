/*
 * Application du téléphone : publiée vide. Aucun nom, aucune école, aucune commune dans ses fichiers.
 * Les données (et le nom du service) arrivent de l'ordinateur par la synchronisation, après le mot de passe.
 * Ce fichier remplace, sur le téléphone, les données de démonstration, les données réelles et les données de départ.
 */
(function (PR) {
  'use strict';
  const d = new Date(), y = d.getFullYear() - (d.getMonth() < 8 ? 1 : 0);
  PR.donnees = { vide: true };
  PR.serviceData = { cle: 'prevention', ecolesV1: {} };
  PR.seed = {
    schemaVersion: 6, annee: y + '-' + (y + 1), planningSource: '', service: {},
    actions: [], modules: [], ecoles: [], agents: [], equipes: [], codes: [], planning: [], classes: [], seances: [], statuts: [], documents: [], archives: []
  };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
