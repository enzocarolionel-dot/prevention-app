/*
 * Module Import / Export
 * - Tableaux Excel : import avec aperçu (rien n'est modifié avant validation), export Excel / CSV / PDF (v0.6)
 * - Sauvegarde et restauration de l'ensemble des données (JSON)
 * L'aperçu montre aussi ce qui n'est pas repris : lignes en erreur, colonnes inconnues, éléments absents du fichier.
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, isoDate, toast, confirmer, pluriel } = PR.ui;
  const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const TYPES = { classe_nouvelle: 'Nouvelles classes', classe_modifiee: 'Classes différentes', seance_nouvelle: 'Nouvelles séances', seance_modifiee: 'Séances différentes', mois: 'Mois différents' };

  let enCours = null;  // { nom, classeur } : fichier Excel ouvert, en attente de validation
  let resultat = null; // { faits, refus, avant, apres } : dernier import Excel, annulable tant que rien d'autre n'a changé

  function telecharger(contenu, type, nom) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([contenu], { type }));
    a.download = nom;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Fichier créé : ' + nom);
  }

  function exporter() {
    telecharger(PR.store.exportJSON(), 'application/json', 'prevention-routiere' + (PR.referentiel.service(PR.store.snapshot()).ville ? '-' + PR.referentiel.sansAccent(PR.referentiel.service(PR.store.snapshot()).ville).replace(/[^a-z0-9]+/g, '-') : '') + '_' + isoDate(new Date()) + '.json');
  }

  /** id : clé de PR.exportRegles.TABLEAUX. Un CSV ne contient qu'un tableau. a : statistiques affichées (période et filtres choisis). */
  function exporterTableau(id, format, a) {
    const db = PR.store.snapshot(), feuilles = PR.exportRegles.feuilles(id, db, a), p = a && a.periode;
    const nom = (id === 'mobilipass' ? 'Mobilipass' : 'prevention-routiere_' + (id === 'tout' ? 'tableaux' : id)) + '_' + (p && p.id !== 'annee' ? p.debut + '_' + p.fin : db.annee) + '_' + isoDate(new Date());
    if (format === 'csv') telecharger(PR.xlsx.csv(feuilles[0]), 'text/csv;charset=utf-8', nom + '.csv');
    else telecharger(PR.xlsx.ecrire(feuilles), XLSX_MIME, nom + '.xlsx');
  }

  // ----- Ouverture d'un fichier (JSON ou Excel) --------------------------------
  /** Refuse un fichier étranger ou abîmé avant de demander confirmation ; rend une phrase qui décrit son contenu. */
  function verifierSauvegarde(texte) {
    let d = null;
    try { d = JSON.parse(texte); } catch (e) { throw new Error('ce fichier n\'est ni un classeur Excel (.xlsx) ni une sauvegarde de l\'application (.json)'); }
    if (!d || !Array.isArray(d.classes) || !Array.isArray(d.seances)) throw new Error('ce fichier .json n\'est pas une sauvegarde de l\'application');
    d = PR.store.lireSauvegarde(texte);
    const n = c => PR.annees.toutes(d, c).length, le = new Date((d.meta || {}).modifieLe || NaN);
    return n('classes') + ' classes et ' + n('seances') + ' séances' + (isNaN(le) ? '' : ', enregistrées le ' + le.toLocaleDateString('fr-FR') + ' à ' + le.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h'));
  }

  /** Bouton d'import : accept limite les fichiers proposés ('' : tous, et plusieurs à la fois). */
  function choisir(accept) { const x = $('#fileImport'); x.accept = accept || ''; x.multiple = !accept; x.click(); }
  /** Une sauvegarde ou un tableau connu est repris dans les données ; tout autre fichier est un document, pour la bibliothèque. */
  async function importer(fichiers, apres) {
    const file = fichiers[0], ranger = () => PR.documentsImportes.importer(fichiers);
    if (fichiers.length > 1 || !/\.(json|xlsx|xlsm|xls)$/i.test(file.name)) { ranger(); return; }
    try {
      if (/\.xls$/i.test(file.name)) throw new Error('ancien format .xls, l\'enregistrer d\'abord en .xlsx dans Excel');
      if (/\.(xlsx|xlsm)$/i.test(file.name)) {
        const classeur = await PR.xlsx.lire(await file.arrayBuffer());
        PR.importRegles.analyser(classeur, PR.store.snapshot(), isoDate(new Date())); // refuse tout de suite un tableau inconnu
        enCours = { nom: file.name, classeur }; resultat = null;
        if (/^#\/donnees/.test(location.hash)) PR.app.route(); else location.hash = '#/donnees';
        return;
      }
      const texte = await file.text();
      const contenu = verifierSauvegarde(texte);
      if (!confirmer('Remplacer toutes les données actuelles par celles de ce fichier (' + contenu + ') ?' + (PR.synchro.liee() ? ' Vos autres appareils les recevront aussi.' : ''))) return;
      PR.store.importJSON(texte);
      enCours = null; resultat = null;
      toast('Import réussi');
      apres();
    } catch (e) {
      if (!/\.json$/i.test(file.name) && confirmer('Les données de ce tableau ne peuvent pas être reprises : ' + e.message.replace(/\.$/, '') + '.\n\nVoulez-vous le garder dans la bibliothèque, comme simple document ?')) ranger();
      else toast('Import refusé : ' + e.message);
    }
  }

  // ----- Aperçu d'un import Excel ------------------------------------------------
  function apercu(root) {
    const db = PR.store.snapshot(), today = isoDate(new Date());
    let an;
    try { an = PR.importRegles.analyser(enCours.classeur, db, today); } catch (e) { // l'année affichée a changé entre-temps
      enCours = null; toast('Import refusé : ' + e.message); render(root); return;
    }
    const planning = an.type === 'planning';
    const groupes = Object.keys(TYPES).map(t => [t, an.propositions.filter(p => p.type === t)]).filter(g => g[1].length);
    const ligne = p => `<li class="proposition">
        <label class="check"><input type="checkbox" name="p" value="${esc(p.id)}"${p.coche ? ' checked' : ''}> <b>${esc(p.titre)}</b></label>
        ${planning ? `<details><summary>${p.changements.length} changement${p.changements.length > 1 ? 's' : ''}</summary>${p.details.map(d => `<div class="small">${esc(d)}</div>`).join('')}</details>`
          : p.details.map(d => `<div class="small">${esc(d)}</div>`).join('')}
        ${p.avertissements.map(a => `<div class="small alerte-txt">${esc(a)}</div>`).join('')}</li>`;
    root.innerHTML = `
      <div class="page-head"><div><h1>Aperçu de l'import</h1><p>${esc(enCours.nom)} · ${planning ? 'planning de service, ' + an.lignes + ' mois lus' : 'tableau Mobilipass, ' + an.lignes + ' lignes lues · année ' + esc(db.annee)}</p></div>
        <div class="head-actions"><button class="btn" id="annuler">Fermer sans importer</button></div></div>
      <p class="card note-import"><b>Rien n'est encore modifié.</b> Cocher ce qui doit être repris. ${planning ? '' : 'Les différences qui remplaceraient une information de l\'application ne sont pas cochées d\'avance. '}Rien n'est jamais supprimé.</p>
      <div class="mini-kpis">
        <div><b>${an.propositions.length}</b><span>${planning ? 'mois différents' : 'différences'}</span></div>
        <div><b>${an.identiques}</b><span>${planning ? 'mois' : 'éléments'} déjà à jour</span></div>
        <div class="${an.erreurs.length ? 'warn' : ''}"><b>${an.erreurs.length}</b><span>lignes non reprises</span></div>
        <div><b id="nbCoches">0</b><span>cochés</span></div>
      </div>
      <form id="fImport">
        ${groupes.map(([t, l]) => `<section class="card mt" data-groupe="${t}"><h2>${TYPES[t]} (${l.length})<span>
          <button type="button" class="btn btn-sm" data-tout="${t}">Tout cocher</button> <button type="button" class="btn btn-sm" data-rien="${t}">Tout décocher</button></span></h2><ul class="list">${l.map(ligne).join('')}</ul></section>`).join('')
          || '<div class="card mt"><div class="empty">Aucune différence à reprendre.</div></div>'}
        ${an.ignorees.length ? `<p class="card mt alerte-txt" id="ignorees">Colonnes non reprises, titre inconnu : ${esc(an.ignorees.join(', '))}.</p>` : ''}
        ${an.erreurs.length ? `<section class="card mt" id="erreurs"><h2>Lignes non reprises (${an.erreurs.length})</h2><ul class="list">${an.erreurs.map(e => `<li class="proposition"><b>${esc(e.feuille)}${e.ligne ? ', ligne ' + e.ligne : ''}</b> ${esc(e.texte)}<div class="small alerte-txt">${esc(e.raison)}</div></li>`).join('')}</ul></section>` : ''}
        ${groupes.length ? '<p class="mt"><button type="submit" class="btn btn-primary" id="valider">Importer la sélection</button></p>' : ''}
      </form>
      ${an.absents.length ? `<details class="card mt" id="absents"><summary>${an.absents.length} élément${an.absents.length > 1 ? 's' : ''} de l'application absent${an.absents.length > 1 ? 's' : ''} de ce fichier</summary>
        <p class="small muted">Pour information : l'import ne supprime rien. S'ils n'ont plus lieu d'être, les annuler ou les supprimer dans l'application.</p>
        <ul class="list">${an.absents.map(a => `<li class="small">${esc(a)}</li>`).join('')}</ul></details>` : ''}`;
    const coches = () => $$('input[name=p]:checked', root).map(i => i.value);
    const compter = () => { const n = coches().length; $('#nbCoches', root).textContent = n; const v = $('#valider', root); if (v) v.disabled = !n; };
    $('#annuler', root).addEventListener('click', () => { enCours = null; PR.app.route(); });
    $('#fImport', root).addEventListener('change', compter);
    $$('[data-tout],[data-rien]', root).forEach(b => b.addEventListener('click', () => {
      $$(`[data-groupe="${b.dataset.tout || b.dataset.rien}"] input[name=p]`, root).forEach(i => { i.checked = !!b.dataset.tout; }); compter();
    }));
    $('#fImport', root).addEventListener('submit', e => {
      e.preventDefault();
      const ids = coches(); if (!ids.length) return;
      const avant = PR.store.exportJSON();
      try {
        const r = PR.importRegles.appliquer(PR.store.snapshot(), an, ids, today, new Date().toISOString());
        PR.store.remplacer(r.valeur);
        resultat = { faits: r.faits, refus: r.refus, avant, apres: PR.store.exportJSON() };
        enCours = null;
        toast('Import terminé');
        PR.app.route();
      } catch (err) { toast('Import impossible : ' + err.message); }
    });
    compter();
  }

  function blocResultat() {
    if (!resultat) return '';
    const annulable = PR.store.exportJSON() === resultat.apres;
    return `<div class="card mb" id="resultatImport"><h2>Import terminé</h2><p>${resultat.faits} élément${resultat.faits > 1 ? 's' : ''} repris${resultat.refus.length ? ', ' + resultat.refus.length + ' refusé(s)' : ''}.</p>
      ${resultat.refus.map(r => `<div class="small alerte-txt">${esc(r.titre)} : ${esc(r.raison)}</div>`).join('')}
      ${annulable ? '<button class="btn" id="annulerImport">Annuler cet import</button>' : ''}</div>`;
  }

  /** Données illisibles ou incohérentes, avec un lien vers la fiche à corriger. */
  function blocControle(db) {
    const abimees = PR.controle.structure(db), points = abimees.length ? abimees.map(texte => ({ texte, lien: '' })) : PR.controle.coherence(db), n = c => PR.annees.toutes(db, c).length;
    return `<div class="card" id="controle"><h2>Contrôle des données</h2>
      ${!points.length ? `<p><b class="ok-txt">✓ Tout est cohérent.</b> ${n('classes')} classes, ${n('seances')} séances, ${db.ecoles.length} écoles, ${db.agents.length} agents et ${db.planning.length} mois de planning vérifiés.</p>`
    : `<p class="alerte-txt"><b>${points.length} point${points.length > 1 ? 's' : ''} à vérifier</b></p><ul class="list compact">${points.slice(0, 20).map(p => `<li>${p.lien ? `<a href="${esc(p.lien)}">${esc(p.texte)}</a>` : esc(p.texte)}</li>`).join('')}</ul>${points.length > 20 ? `<p class="small muted">… et ${points.length - 20} autres.</p>` : ''}`}
      <p class="small muted">Refait à chaque ouverture de cette page. Une sauvegarde ou des données reçues qui seraient abîmées sont refusées : elles ne remplacent rien.</p></div>`;
  }

  /** Personnes citées, et ce qui peut être allégé : arrêts maladie, notes sur la santé, années terminées. */
  function blocProtection(db) {
    const P = PR.protection, i = P.inventaire(db), n = P.arrets(db), notes = P.notesSante(db), finies = PR.annees.liste(db).filter(a => ['effacable', 'affichee'].includes(P.etat(db, a.id, isoDate(new Date()))));
    const an = m => m.slice(5) + '/' + m.slice(0, 4), vieux = P.documentsFinis(db, isoDate(new Date()));
    return `<div class="card" id="protection"><h2>Protection des données</h2>
      <p>Personnes citées : <b>${pluriel(i.enseignants, 'enseignant')}</b> (nom, téléphone, e-mail), <b>${pluriel(i.agents, 'agent')}</b>${i.planningDe ? ` (planning de ${an(i.planningDe)} à ${an(i.planningA)})` : ''}${i.directions ? ` et ${pluriel(i.directions, 'direction')} d'école` : ''}. Aucun élève.${i.documents ? ` Documents importés signalés « données personnelles » : <b>${i.documents}</b>.` : ''}</p>
      ${n ? `<div class="a-alleger"><p><b>Arrêts maladie.</b> ${n > 0 ? `Le planning en précise ${pluriel(n, 'jour')}.` : 'Le planning peut les préciser.'} L'application a seulement besoin de savoir que l'agent est absent.</p><button class="btn btn-sm" id="dArrets">Remplacer par « Absence »</button></div>` : ''}
      ${notes.length ? `<div class="a-alleger"><p><b>Notes sur la santé d'une personne.</b> À reformuler sans le motif, par exemple « Enseignante absente » : ${notes.slice(0, 6).map(x => `<a href="${esc(x.lien)}">${esc(x.texte)}</a>`).join(', ')}${notes.length > 6 ? ' et ' + (notes.length - 6) + ' autres' : ''}.</p></div>` : ''}
      ${finies.length ? `<div class="a-alleger"><p><b>Année${finies.length > 1 ? 's' : ''} terminée${finies.length > 1 ? 's' : ''} : ${esc(finies.map(a => a.id).join(', '))}.</b> Les noms et coordonnées ne servent plus : ils peuvent être effacés sans toucher aux statistiques.</p><a class="btn btn-sm" href="#/annees">Ouvrir Années scolaires</a></div>` : ''}
      ${vieux.length ? `<div class="a-alleger"><p><b>Documents importés d'une année terminée.</b> Ils contiennent des données personnelles : ${vieux.slice(0, 6).map(d => esc(d.titre)).join(', ')}${vieux.length > 6 ? ' et ' + (vieux.length - 6) + ' autres' : ''}. S'ils ne servent plus, supprimez-les.</p><a class="btn btn-sm" href="#/documents?groupe=importe">Ouvrir les documents importés</a></div>` : ''}
      ${n || notes.length || finies.length || vieux.length ? '' : '<p><b class="ok-txt">✓ Rien à alléger.</b></p>'}
      <p class="small muted">Les fichiers exportés contiennent ces noms et coordonnées : les garder sur un support du service, et les supprimer quand ils ne servent plus.</p></div>`;
  }

  function render(root) {
    if (enCours) { apercu(root); return; }
    const db = PR.store.snapshot(), T = PR.exportRegles.TABLEAUX;
    const maj = db.meta && db.meta.modifieLe ? new Date(db.meta.modifieLe).toLocaleString('fr-FR') : '—';
    root.innerHTML = `
      <div class="page-head"><div><h1>Import / Export</h1><p>Année affichée : ${esc(db.annee)} · dernière modification : ${esc(maj)}</p></div></div>
      ${blocResultat()}
      <div class="grid two-cols-even">
        <div class="card">
          <h2>Importer un document</h2>
          <p>PDF, Word, Excel, PowerPoint, photo… Il est rangé dans la <a href="#/documents?groupe=importe">bibliothèque</a>${PR.synchro.liee() ? ' et arrive aussi, chiffré, sur vos autres appareils' : ''}.</p>
          <button class="btn btn-primary" id="dDocument">⭳ Choisir un document</button>
        </div>
        <div class="card">
          <h2>Importer un tableau Excel</h2>
          <p>Tableau <b>Mobilipass</b> (planning et recensement) ou <b>planning de service</b>, au format .xlsx. Un aperçu des différences s'affiche : rien n'est modifié avant votre accord.</p>
          <button class="btn btn-primary" id="dExcel">⭳ Choisir un fichier Excel</button>
        </div>
        <div class="card">
          <h2>Exporter les tableaux</h2>
          <form id="fExport" class="form-export">
            <select name="tableau" aria-label="Tableau à exporter">${Object.keys(T).map(k => `<option value="${k}">${esc(T[k][0])}</option>`).join('')}</select>
            <button type="button" class="btn btn-primary" data-format="xlsx">⭱ Excel</button>
            <button type="button" class="btn" data-format="csv" disabled>⭱ CSV</button>
          </form>
          <p class="small muted">Le <b>tableau Mobilipass</b> reprend le modèle des « Actions finalisées » : planning des agents, recensement, bilan, listes déroulantes. Il peut être modifié dans Excel, puis importé ici. Le CSV contient un seul tableau : en choisir un dans la liste.</p>
          <p><b>PDF</b> : ouvrir un des <a href="#/editions">documents de l'année</a>, la <a href="#/suivi?vue=feuille">feuille de route</a> ou le <a href="#/suivi?vue=bilan">bilan</a>, cliquer sur « Imprimer », puis choisir « Enregistrer au format PDF » comme imprimante.</p>
        </div>
        <div class="card">
          <h2>Sauvegarder</h2>
          <p>Fichier JSON contenant toutes les données (écoles, classes, agents, séances, toutes les années, liste des outils). Les fichiers de la bibliothèque, même importés, n'y sont pas inclus.</p>
          <button class="btn btn-primary" id="dExport">⭱ Exporter les données</button>
        </div>
        <div class="card">
          <h2>Restaurer</h2>
          <p>Reprend un fichier JSON exporté par l'application (les anciennes versions sont converties automatiquement). <strong>Les données actuelles sont remplacées.</strong></p>
          <button class="btn" id="dImport">⭳ Importer un fichier JSON</button>
        </div>
        ${blocControle(db)}
        ${blocProtection(db)}
        ${PR.donnees.vide ? '' : `<div class="card">
          <h2>Réinitialiser</h2>
          <p>Revenir aux données initiales (programmation ${esc(PR.seed.annee)} au 11/11/2026, 42 écoles de l'annuaire). <strong>Les autres années préparées sont effacées.</strong></p>
          <button class="btn btn-danger-ghost" id="dReset">Réinitialiser</button>
        </div>`}
      </div>
`;
    $('#dExport', root).addEventListener('click', exporter);
    $('#dDocument', root).addEventListener('click', PR.documentsImportes.choisir);
    $('#dExcel', root).addEventListener('click', () => choisir('.xlsx,.xlsm,.xls'));
    $('#dImport', root).addEventListener('click', () => choisir('.json'));
    const sel = $('#fExport select', root), csv = $('[data-format=csv]', root);
    sel.addEventListener('change', () => { csv.disabled = T[sel.value][1].length > 1; });
    $$('[data-format]', root).forEach(b => b.addEventListener('click', () => exporterTableau(sel.value, b.dataset.format)));
    if ($('#dArrets', root)) $('#dArrets', root).addEventListener('click', () => {
      if (!confirmer('Remplacer « Arrêt maladie » (AM) par « Absence » (ABS) dans le planning ? Les agents restent indisponibles ces jours-là. Votre fichier Excel n\'est pas modifié.')) return;
      PR.store.remplacer(PR.protection.neutraliserArrets(PR.store.snapshot())); resultat = null; toast('Le planning indique maintenant « Absence »'); PR.app.route();
    });
    const ann = $('#annulerImport', root);
    if (ann) ann.addEventListener('click', () => {
      PR.store.importJSON(resultat.avant); resultat = null; toast('Import annulé : données précédentes rétablies'); PR.app.route();
    });
    if ($('#dReset', root)) $('#dReset', root).addEventListener('click', () => {
      if (confirmer('Remplacer toutes les données par les données initiales ? Pensez à exporter avant.' + (PR.synchro.liee() ? ' La synchronisation vous demandera ensuite quelles données garder.' : ''))) {
        PR.store.reset(); resultat = null; toast('Données réinitialisées'); PR.app.route();
      }
    });
  }

  PR.modules = PR.modules || {};
  PR.modules.donnees = { telecharger, render, exporter, choisir, importer, exporterTableau, apercuOuvert: () => !!enCours };
})(window.PR = window.PR || {});
