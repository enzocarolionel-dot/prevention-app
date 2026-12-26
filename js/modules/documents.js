/*
 * Module Bibliothèque d'outils (v0.5)
 * - Outils du service (modèles), ressources pédagogiques, archives : liens vers les fichiers, aucun fichier copié
 * - Filtres, ouverture, copie du chemin, ajout / modification, reprise d'un modèle pour l'année suivante
 * - « Actions finalisées » : documents de référence du service, avec leur version à jour (v0.6)
 * - « Documents importés » : gardés par l'application, sur l'appareil et dans Dropbox (v1.3, js/modules/documents-importes.js)
 * Adresse : #/documents?groupe=reference|importe|modele|ressource|archive&module=MOTS&type=…&etat=a_adapter&annee=2026-2027&q=…
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, toast, formDialog, confirmer, copier } = PR.ui;
  const D = PR.documentsRegles, I = PR.documentsImportes;

  // Emplacement des documents : propre à chaque appareil, donc hors des données exportées.
  const CLE_RACINE = PR.serviceData.cle + '-dossier-documents';
  const RACINE_DEFAUT = PR.donnees.dossierDocuments || '';
  const racine = () => localStorage.getItem(CLE_RACINE) || RACINE_DEFAUT;

  const VIDE = { q: '', groupe: '', type: '', module: '', annee: '', etat: '', masques: '' };
  const filtres = Object.assign({}, VIDE, { groupe: 'reference' });
  const opt = (v, l, cur) => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(l)}</option>`;
  const ONGLETS = [['reference', 'Actions finalisées'], ['importe', 'Documents importés'], ['modele', 'Modèles du service'], ['ressource', 'Ressources pédagogiques'], ['archive', 'Archives'], ['', 'Tout']];

  function render(root, params) {
    const cles = Object.keys(VIDE).filter(k => params.has(k));
    if (cles.length) { Object.assign(filtres, VIDE); cles.forEach(k => { filtres[k] = params.get(k) || ''; }); }
    dessinerPage(root);
    I.oublierRefus(); // affichés une seule fois
  }

  function dessinerPage(root) {
    const db = PR.store.snapshot();
    const actifs = db.documents.filter(d => d.actif !== false);
    const nb = g => actifs.filter(d => !g || (g === 'reference' ? D.estReference(d) : g === 'importe' ? D.estImporte(d) : d.groupe === g)).length;
    if (filtres.groupe === 'reference' && !nb('reference')) filtres.groupe = 'modele';
    const aAdapter = actifs.filter(d => d.etat === 'a_adapter').length;
    const annees = Array.from(new Set(actifs.map(d => d.annee).filter(Boolean))).sort().reverse();
    const manques = D.manques(db, db.annee);
    const modules = PR.stats.indexBy(db.modules);

    root.innerHTML = `
      <div class="page-head">
        <div><h1>Bibliothèque d'outils</h1>
          <p>${actifs.length} outils · ${nb('modele')} modèles du service, dont ${nb('reference')} documents de référence · ${nb('ressource')} ressources pédagogiques${nb('importe') ? ` · ${nb('importe')} document${nb('importe') > 1 ? 's' : ''} importé${nb('importe') > 1 ? 's' : ''}` : ''}</p></div>
        <div class="head-actions">
          <button class="btn btn-primary" id="importerDoc">⭳ Importer un document</button>
          <button class="btn" id="addDoc">+ Ajouter un outil</button>
          ${location.protocol === 'file:' ? '<button class="btn" id="reglerDossier">Dossier des documents</button>' : ''}
        </div>
      </div>
      ${I.blocRefus()}
      ${aAdapter ? `<a class="banner banner-warn" href="#/documents?etat=a_adapter">${aAdapter} outil${aAdapter > 1 ? 's' : ''} à adapter pour une nouvelle année</a>` : ''}
      <nav class="tabs" aria-label="Classement">${ONGLETS.map(([id, l]) => `<a href="#/documents?groupe=${id}"${filtres.groupe === id ? ' aria-current="page"' : ''}>${esc(l)} <span class="small">${nb(id)}</span></a>`).join('')}</nav>
      <form class="filters card" id="fDocs" role="search">
        <input type="search" name="q" placeholder="Rechercher un titre, un type, un fichier…" value="${esc(filtres.q)}" aria-label="Rechercher">
        <select name="module" aria-label="Module">${opt('', 'Tous les modules', filtres.module)}${db.modules.map(m => opt(m.id, m.libelle, filtres.module)).join('')}</select>
        <select name="type" aria-label="Type">${opt('', 'Tous les types', filtres.type)}${Object.entries(D.TYPES).map(([k, v]) => opt(k, v, filtres.type)).join('')}</select>
        <select name="annee" aria-label="Année">${opt('', 'Toutes les années', filtres.annee)}${annees.map(a => opt(a, a, filtres.annee)).join('')}</select>
        <select name="etat" aria-label="État">${opt('', 'Tous les états', filtres.etat)}${Object.entries(D.ETATS).map(([k, v]) => opt(k, v, filtres.etat)).join('')}</select>
        <label class="check"><input type="checkbox" name="masques" value="1"${filtres.masques ? ' checked' : ''}> Masqués</label>
        <button type="button" class="btn" id="resetDocs">Effacer</button>
      </form>
      <div id="resultat"></div>
      ${manques.length ? `<details class="card mt" id="manques"><summary><b>Outils à créer ?</b> <span class="muted small">évaluation ou mot aux parents sans modèle ${esc(db.annee)}</span></summary>
        <ul class="list">${manques.map(m => `<li class="manque"><span>${esc(D.TYPES[m.type])} — ${esc(modules[m.moduleId].libelle)}</span>
          ${m.ressource ? `<a class="small" href="#/documents?module=${encodeURIComponent(m.moduleId)}&type=${m.type}">voir la ressource existante</a>` : '<span class="muted small">aucune ressource</span>'}</li>`).join('')}</ul></details>` : ''}
      <p class="source">Un document importé est gardé par l'application, chiffré, ${PR.synchro.liee() ? 'sur vos appareils et dans votre Dropbox' : 'sur cet appareil'}. Les autres outils sont des liens : l'application ne copie, ne déplace et ne supprime pas ces fichiers. Selon le navigateur, un fichier Word, Excel ou PowerPoint s'ouvre en copie téléchargée :
        pour modifier l'original, utiliser « Copier le chemin » et le coller dans l'Explorateur.</p>`;

    const form = $('#fDocs', root);
    form.addEventListener('submit', e => e.preventDefault());
    form.addEventListener('input', () => {
      const fd = new FormData(form);
      ['q', 'module', 'type', 'annee', 'etat', 'masques'].forEach(k => { filtres[k] = fd.get(k) || ''; });
      dessinerListe($('#resultat', root), root);
    });
    $('#resetDocs', root).addEventListener('click', () => { const g = filtres.groupe; Object.assign(filtres, VIDE, { groupe: g }); dessinerPage(root); });
    $('#addDoc', root).addEventListener('click', () => formulaire(null, () => dessinerPage(root)));
    $('#importerDoc', root).addEventListener('click', I.choisir);
    if ($('#reglerDossier', root)) $('#reglerDossier', root).addEventListener('click', () => reglerDossier(() => dessinerPage(root)));
    dessinerListe($('#resultat', root), root);
  }

  /** Lien vers le même document, refait par l'application avec les séances de l'année affichée. */
  function boutonAJour(d) {
    const v = D.versionAJour(d);
    if (!v) return '';
    return v === 'mobilipass' ? `<button class="btn btn-sm btn-primary" data-excel="mobilipass">Version à jour (Excel)</button>` : `<a class="btn btn-sm btn-primary" href="#/editions?doc=${v}">Version à jour</a>`;
  }

  function dessinerListe(el, root) {
    const db = PR.store.snapshot();
    const modules = PR.stats.indexBy(db.modules);
    const r = racine();
    // Les liens file:// ne fonctionnent que si l'application est elle-même ouverte depuis le PC.
    const local = location.protocol === 'file:', dossier = PR.referentiel.service(db).dossierDropbox, lienDe = d => (local ? D.lien(d, r) : D.lienDropbox(d, dossier));
    const liste = D.filtrer(db.documents, filtres, db.modules);
    const ligne = d => {
      const href = lienDe(d), ouvrable = !!href;
      const origine = d.modeleId && db.documents.find(x => x.id === d.modeleId);
      const hrefOrigine = origine ? lienDe(origine) : '';
      const suivante = PR.annees.suivante(d.annee || db.annee);
      const ext = D.extension(d), importe = D.estImporte(d), bouton = (x, texte) => `<button type="button" class="lien-bouton" data-ouvrir="${esc(x.id)}">${esc(texte)}</button>`;
      return `<tr id="doc-${esc(d.id)}">
        <td data-label="${importe ? 'Document' : 'Outil'}"><b>${importe ? bouton(d, d.titre) : ouvrable ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(d.titre)}</a>` : esc(d.titre)}</b>
          <div class="muted small chemin">${importe ? esc(d.fichier.nom) : d.chemin ? esc(d.chemin.split('/').pop()) : 'Fichier à créer à partir du modèle'}${d.notes ? ' · ' + esc(d.notes) : ''}</div>
          ${importe ? I.pastille(d) : ''}
          ${origine ? `<div class="small">Modèle : ${D.estImporte(origine) ? bouton(origine, origine.titre + ' (' + (origine.annee || 'sans année') + ')') : hrefOrigine ? `<a href="${esc(hrefOrigine)}" target="_blank" rel="noopener noreferrer">${esc(origine.titre)} (${esc(origine.annee || 'sans année')})</a>` : esc(origine.titre)}</div>` : ''}</td>
        <td data-label="Type">${esc(D.TYPES[d.type] || d.type)}<div class="muted small">${esc([ext.toUpperCase(), D.tailleEnClair(d.taille)].filter(Boolean).join(' · '))}</div></td>
        <td data-label="Module">${d.actionId ? `<span class="tag tag-${esc(d.actionId.toLowerCase())}">${esc(d.actionId)}</span> ` : ''}${esc(modules[d.moduleId] ? modules[d.moduleId].libelle : 'Tous modules')}</td>
        <td data-label="Année"><span>${esc(d.annee || '—')}</span>
          <div class="badges">${d.etat === 'a_adapter' ? '<span class="badge badge-ep">À adapter</span>' : ''}${filtres.groupe !== 'reference' && D.estReference(d) ? '<span class="badge badge-primaire" title="Dossier « Actions finalisées »">Référence</span>' : ''}${d.annuel ? '<span class="badge" title="À refaire chaque année">Annuel</span>' : ''}${d.donneesPerso ? '<span class="badge badge-off" title="Contient des noms ou coordonnées : ne pas diffuser">Données personnelles</span>' : ''}</div></td>
        <td class="row-actions">
          ${importe ? `<button class="btn btn-sm btn-primary" data-ouvrir="${esc(d.id)}">Ouvrir</button> ${I.affichable(d) ? `<button class="btn btn-sm" data-copie="${esc(d.id)}">Enregistrer une copie</button>` : ''}` : d.chemin && local ? `<button class="btn btn-sm" data-copier="${esc(d.id)}">Copier le chemin</button>` : ''}
          ${boutonAJour(d)}
          <button class="btn btn-sm" data-edit="${esc(d.id)}">Modifier</button>
          ${d.groupe === 'modele' && d.etat !== 'a_adapter' && d.actif !== false && D.reprendre(d, suivante, db.documents).ok ? `<button class="btn btn-sm" data-reprendre="${esc(d.id)}" data-annee="${esc(suivante)}">Reprendre en ${esc(suivante)}</button>` : ''}
        </td></tr>`;
    };
    const importes = filtres.groupe === 'importe';
    el.innerHTML = `${local ? '' : `<p class="muted small">${importes ? 'Un document déjà ouvert sur cet appareil s\'ouvre ensuite sans réseau.' : 'Sur cet appareil, les fichiers du service s\'ouvrent dans votre Dropbox.'}</p>`}
      ${!liste.length ? `<div class="empty">${importes && !db.documents.some(D.estImporte) ? 'Aucun document importé pour le moment. Le bouton « Importer un document » accepte un PDF, un fichier Word, Excel ou PowerPoint, une photo…' : filtres.groupe === 'archive' && !filtres.q ? 'Aucune archive pour le moment. Les anciens documents (CM2, jeunes conducteurs) pourront être ajoutés ensuite.' : 'Aucun outil ne correspond aux filtres.'}</div>` : `
      <p class="count">${liste.length} ${importes ? 'document' : 'outil'}${liste.length > 1 ? 's' : ''}</p>
      <div class="card table-wrap"><table class="table table-docs">
        <thead><tr><th>${importes ? 'Document' : 'Outil'}</th><th>Type</th><th>Module</th><th>Année</th><th><span class="sr-only">Gestion</span></th></tr></thead>
        <tbody>${liste.map(ligne).join('')}</tbody></table></div>`}`;
    $$('[data-edit]', el).forEach(b => b.addEventListener('click', () => formulaire(PR.store.get('documents', b.dataset.edit), () => dessinerPage(root))));
    $$('[data-copier]', el).forEach(b => b.addEventListener('click', () => copier(D.cheminWindows(PR.store.get('documents', b.dataset.copier), racine()), 'Chemin copié')));
    I.brancher(el);
    $$('[data-excel]', el).forEach(b => b.addEventListener('click', () => PR.modules.donnees.exporterTableau(b.dataset.excel, 'xlsx')));
    $$('[data-reprendre]', el).forEach(b => b.addEventListener('click', () => {
      const res = D.reprendre(PR.store.get('documents', b.dataset.reprendre), b.dataset.annee, PR.store.all('documents'));
      if (!res.ok) { toast(res.raison); return; }
      PR.store.upsert('documents', res.valeur);
      toast('Fiche « à adapter » créée pour ' + b.dataset.annee);
      dessinerPage(root);
    }));
  }

  function reglerDossier(apres) {
    formDialog({
      titre: 'Dossier des documents',
      html: `<div class="field full"><label for="d-racine">Emplacement du dossier${RACINE_DEFAUT ? ` « ${esc(RACINE_DEFAUT.split('/').pop())} »` : ' des documents'} sur ce PC</label>
        <input id="d-racine" name="racine" value="${esc(racine().replace(/\//g, '\\'))}"><small class="err" data-err="racine"></small></div>
        <p class="full muted small">Réglage propre à cet appareil : il n'est pas exporté avec les données.</p>`,
      valider(fd) {
        const r = D.nettoyerRacine(fd.get('racine'));
        if (!/^[a-z]:\/.+/i.test(r)) return { ok: false, erreurs: { racine: 'Chemin complet attendu, par exemple C:\\Users\\…\\Documents.' } };
        localStorage.setItem(CLE_RACINE, r);
        toast('Dossier enregistré'); apres();
        return { ok: true };
      }
    });
  }

  function formulaire(doc, apres) {
    const db = PR.store.snapshot();
    const d = doc || { titre: '', type: '', groupe: D.GROUPES[filtres.groupe] ? filtres.groupe : 'modele', actionId: '', moduleId: filtres.module, annee: db.annee, chemin: '', etat: 'pret', notes: '' };
    const visee = d.moduleId ? 'M:' + d.moduleId : d.actionId ? 'A:' + d.actionId : '';
    const inventaire = d.source === 'inventaire', importe = !!doc && D.estImporte(doc);
    const possible = doc && D.peutSupprimer(doc, db.documents), suppr = possible && possible.ok;
    const html = `
      <div class="field full"><label for="d-titre">Titre <span class="req">*</span></label><input id="d-titre" name="titre" value="${esc(d.titre)}"><small class="err" data-err="titre"></small></div>
      ${importe ? `<p class="full small">Document importé : <b class="nom-fichier">${esc(doc.fichier.nom)}</b> · ${esc(D.tailleEnClair(doc.taille))} · ${I.pastille(doc)}</p>` : `<div class="field full"><label for="d-chemin">Fichier ou adresse web</label>
        <input id="d-chemin" name="chemin" value="${esc(D.estWeb(d.chemin) ? d.chemin : (d.chemin || '').replace(/\//g, '\\'))}" placeholder="Clic droit sur le fichier › Copier en tant que chemin, puis coller ici"><small class="err" data-err="chemin"></small></div>`}
      <div class="field"><label for="d-type">Type <span class="req">*</span></label><select id="d-type" name="type">${opt('', '— Choisir —', d.type)}${Object.entries(D.TYPES).map(([k, v]) => opt(k, v, d.type)).join('')}</select><small class="err" data-err="type"></small></div>
      <div class="field"><label for="d-groupe">Classement</label><select id="d-groupe" name="groupe">${Object.entries(D.GROUPES).map(([k, v]) => opt(k, v, d.groupe)).join('')}</select><small class="err" data-err="groupe"></small></div>
      <div class="field"><label for="d-visee">Action ou module</label><select id="d-visee" name="visee">${opt('', 'Toutes les actions', visee)}${db.actions.map(a => opt('A:' + a.id, a.id + ' — tous modules', visee) + db.modules.filter(m => m.action === a.id).map(m => opt('M:' + m.id, a.id + ' — ' + m.libelle, visee)).join('')).join('')}</select><small class="err" data-err="moduleId"></small></div>
      <div class="field"><label for="d-annee">Année scolaire</label><input id="d-annee" name="annee" value="${esc(d.annee)}" placeholder="2026-2027 (vide si permanent)"><small class="err" data-err="annee"></small></div>
      <div class="field"><label for="d-etat">État</label><select id="d-etat" name="etat">${Object.entries(D.ETATS).map(([k, v]) => opt(k, v, d.etat)).join('')}</select></div>
      <div class="field full"><label for="d-notes">Notes (améliorations à prévoir…)</label><textarea id="d-notes" name="notes" rows="2">${esc(d.notes)}</textarea></div>
      <label class="check full"><input type="checkbox" name="annuel"${d.annuel ? ' checked' : ''}> À refaire chaque année (proposé lors de la reconduction)</label>
      <label class="check full"><input type="checkbox" name="donneesPerso"${d.donneesPerso ? ' checked' : ''}> Contient des données personnelles</label>
      ${doc ? `<label class="check full"><input type="checkbox" name="masquer"${d.actif === false ? ' checked' : ''}> Masquer dans la bibliothèque (le fichier n'est pas touché)</label>` : ''}
      ${importe ? `<p class="full">${suppr ? '<button type="button" class="btn btn-sm btn-danger-ghost" id="delDoc">Supprimer le document</button>' : `<span class="muted small">Ce document ne peut pas être supprimé. ${esc(possible.raison)}</span>`}</p>`
    : suppr ? '<p class="full"><button type="button" class="btn btn-sm btn-danger-ghost" id="delDoc">Retirer de la bibliothèque</button> <span class="muted small">le fichier n\'est pas supprimé</span></p>' : ''}
      ${inventaire ? '<p class="full muted small">Issu de l\'inventaire du 20/12/2026.</p>' : ''}`;
    const dlg = formDialog({
      titre: importe ? 'Modifier le document' : doc ? 'Modifier l\'outil' : 'Nouvel outil', html,
      valider(fd) {
        const v = fd.get('visee') || '';
        const base = Object.assign({ id: '', source: 'manuel', taille: 0, date: '' }, doc || {});
        const res = D.valider(Object.assign(base, {
          titre: fd.get('titre'), chemin: importe ? '' : fd.get('chemin'), type: fd.get('type'), groupe: fd.get('groupe'), annee: fd.get('annee'), etat: fd.get('etat'), notes: fd.get('notes'),
          moduleId: v.startsWith('M:') ? v.slice(2) : '', actionId: v.startsWith('A:') ? v.slice(2) : '',
          annuel: fd.get('annuel') === 'on', donneesPerso: fd.get('donneesPerso') === 'on', actif: fd.get('masquer') !== 'on'
        }), PR.store.snapshot(), racine());
        if (!res.ok) return res;
        if (!doc) res.valeur.id = D.nouvelId(PR.store.all('documents'));
        else if (res.valeur.chemin !== doc.chemin) { res.valeur.taille = 0; res.valeur.date = ''; } // ancien fichier : taille et date ne valent plus
        PR.store.upsert('documents', res.valeur);
        toast(importe ? 'Document modifié' : doc ? 'Outil modifié' : 'Outil ajouté'); apres();
        return res;
      }
    });
    const del = $('#delDoc', dlg);
    if (del) del.addEventListener('click', async () => {
      if (importe) { if (await I.supprimer(doc)) { dlg.close(); dlg.remove(); apres(); } return; }
      if (!confirmer('Retirer « ' + doc.titre + ' » de la bibliothèque ? Le fichier n\'est pas supprimé.')) return;
      PR.store.remove('documents', doc.id); dlg.close(); dlg.remove(); toast('Outil retiré'); apres();
    });
  }

  PR.modules = PR.modules || {};
  PR.modules.documents = { render, racine, filtres: () => filtres };
})(window.PR = window.PR || {});
