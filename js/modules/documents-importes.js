/*
 * Documents importés (v1.3) — choix des fichiers, formulaire, ouverture, suppression. Le moteur est dans js/fichiers.js.
 * - Une image s'affiche dans l'application ; un PDF, dans un nouvel onglet de l'ordinateur. Pour le reste, une copie est enregistrée dans
 *   « Téléchargements » et l'appareil l'ouvre avec l'application qui convient (Word, Excel, lecteur PDF du téléphone…).
 * - Aucune page web ni aucun programme n'est ouvert ici : ils sont refusés à l'import.
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, toast, formDialog, confirmer, pluriel } = PR.ui;
  const D = PR.documentsRegles, F = PR.fichiers;
  const ONGLET = '#/documents?groupe=importe';

  let refuses = []; // [{ nom, raison }] : fichiers que le dernier import n'a pas repris
  const tel = () => PR.synchro.appareil() === 'téléphone';
  const dire = e => (typeof e.code === 'string' ? e.message : 'erreur inattendue (' + e.message + ').');
  const majuscule = t => t.charAt(0).toUpperCase() + t.slice(1);
  const opt = (v, l, cur) => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(l)}</option>`;

  // ----- Importer ------------------------------------------------------------------------------------------------
  const choisir = () => $('#fileDocuments').click();
  const blocRefus = () => (!refuses.length ? '' : `<div class="banner banner-warn full" id="refusImport" role="alert">${refuses.length > 1 ? refuses.length + ' fichiers non importés' : 'Fichier non importé'}
      <ul>${refuses.map(r => `<li>« ${esc(r.nom)} » : ${esc(r.raison)}</li>`).join('')}</ul></div>`);
  function montrer() { if (location.hash === ONGLET) PR.app.route(); else location.hash = ONGLET; }

  /** Fichiers choisis : vérifiés un par un, puis un seul formulaire pour ceux qui conviennent. */
  async function importer(fichiers) {
    refuses = [];
    if (!fichiers.length) return;
    if (!F.pret()) { toast('Ce navigateur ne permet pas de garder des documents. Ouvrez l\'application dans une fenêtre normale, pas en navigation privée.'); return; }
    if (fichiers.reduce((s, f) => s + f.size, 0) > 5 * 1048576) toast('Lecture en cours…');
    const bons = [];
    for (const [i, f] of fichiers.entries()) {
      try {
        if (i >= D.NOMBRE_MAX) throw PR.chiffrement.erreur('refuse', 'pas plus de ' + D.NOMBRE_MAX + ' documents à la fois.');
        const p = await F.preparer(f);
        if (bons.some(x => x.empreinte === p.empreinte)) throw PR.chiffrement.erreur('refuse', 'choisi deux fois.');
        bons.push(p);
      } catch (e) { refuses.push({ nom: D.nettoyerNom(f.name, f.type), raison: dire(e) }); }
    }
    if (bons.length) formulaire(bons); else montrer();
  }

  function formulaire(bons) {
    const db = PR.store.snapshot(), un = bons.length === 1, onglet = PR.modules.documents.filtres();
    const visees = db.actions.map(a => opt('A:' + a.id, a.id + ' — tous modules', '') + db.modules.filter(m => m.action === a.id).map(m => opt('M:' + m.id, a.id + ' — ' + m.libelle, onglet.module ? 'M:' + onglet.module : '')).join('')).join('');
    formDialog({
      titre: un ? 'Importer un document' : 'Importer ' + bons.length + ' documents', libelleOk: 'Importer', sansFocus: true,
      html: `${blocRefus()}
      ${bons.map((p, i) => `<div class="field full"><label for="i-titre${i}">Titre${un ? '' : ' du document ' + (i + 1)} <span class="req">*</span></label><input id="i-titre${i}" name="titre${i}" value="${esc(D.titreDe(p.nom, p.date))}">
        <small class="muted nom-fichier">${esc(p.nom)} · ${esc(D.tailleEnClair(p.taille))}</small><small class="err" data-err="titre${i}"></small></div>`).join('')}
      <div class="field"><label for="i-type">Type</label><select id="i-type" name="type">${un ? '' : opt('', 'Selon chaque fichier', '')}${Object.entries(D.TYPES).filter(([k]) => k !== 'dossier').map(([k, v]) => opt(k, v, un ? D.devinerType(bons[0].nom) : '')).join('')}</select></div>
      <div class="field"><label for="i-visee">Action ou module</label><select id="i-visee" name="visee">${opt('', 'Toutes les actions', '')}${visees}</select></div>
      <div class="full"><label class="check"><input type="checkbox" name="donneesPerso"> Contient des données personnelles (noms, téléphones, photos de personnes…)</label>
        <small class="muted">N'importez ni nom ni photo d'élève : l'application n'en garde aucun.</small></div>
      <details class="full plus"><summary>Autres choix</summary><div class="plus-champs">
        <div class="field"><label for="i-groupe">Classement</label><select id="i-groupe" name="groupe">${Object.entries(D.GROUPES).map(([k, v]) => opt(k, v, D.GROUPES[onglet.groupe] ? onglet.groupe : 'ressource')).join('')}</select></div>
        <div class="field"><label for="i-annee">Année scolaire</label><input id="i-annee" name="annee" value="${esc(db.annee)}" placeholder="2026-2027 (vide si permanent)"><small class="err" data-err="annee"></small></div>
        <div class="field full"><label for="i-notes">Notes</label><textarea id="i-notes" name="notes" rows="2"></textarea></div>
        <label class="check full"><input type="checkbox" name="annuel"> À refaire chaque année (proposé lors de la reconduction)</label></div></details>`,
      valider(fd, form) {
        const v = fd.get('visee') || '', erreurs = {}, valeurs = bons.map((p, i) => {
          // « À adapter » le temps du contrôle : la fiche n'a pas encore son fichier
          const r = D.valider({ id: '', titre: fd.get('titre' + i), type: fd.get('type') || D.devinerType(p.nom), groupe: fd.get('groupe'), annee: fd.get('annee'), notes: fd.get('notes'), chemin: '', etat: 'a_adapter',
            moduleId: v.startsWith('M:') ? v.slice(2) : '', actionId: v.startsWith('A:') ? v.slice(2) : '', annuel: fd.get('annuel') === 'on', donneesPerso: fd.get('donneesPerso') === 'on' }, PR.store.snapshot(), '');
          if (r.erreurs.titre) erreurs['titre' + i] = r.erreurs.titre;
          if (r.erreurs.annee) { erreurs.annee = r.erreurs.annee; $('.plus', form).open = true; }
          return r.valeur;
        });
        if (Object.keys(erreurs).length) return { ok: false, erreurs };
        enregistrer(bons, valeurs);
        return { ok: true };
      }
    });
  }

  async function enregistrer(bons, valeurs) {
    let n = 0;
    refuses = [];
    for (const [i, p] of bons.entries()) {
      let g = null;
      try {
        g = await F.garder(p);
        PR.store.upsert('documents', Object.assign(valeurs[i], g, { id: D.nouvelId(PR.store.all('documents')), etat: 'pret', source: 'importe' }));
        n++;
      } catch (e) {
        if (g) await F.oublier(g.fichier.depot).catch(() => {});
        if (e.code !== 'delie') refuses.push({ nom: p.nom, raison: dire(e) });
      }
    }
    if (n) toast(pluriel(n, 'document') + (n > 1 ? ' importés' : ' importé') + (PR.synchro.liee() ? (n > 1 ? '. Ils arrivent' : '. Il arrive') + ' aussi sur vos autres appareils.' : ' sur cet appareil'));
    if (n || refuses.length) montrer();
  }

  // ----- Ouvrir ----------------------------------------------------------------------------------------------------
  const adresse = (octets, nom) => { const u = URL.createObjectURL(new Blob([octets], { type: D.mime(nom) })); setTimeout(() => URL.revokeObjectURL(u), 600000); return u; };
  function enregistrerCopie(url, doc) {
    const a = document.createElement('a'), nom = doc.fichier.nom;
    a.href = url; a.download = nom; document.body.appendChild(a); a.click(); a.remove();
    toast('« ' + nom + ' » est dans « Téléchargements »' + (tel() ? ' : touchez « Ouvrir » dans le message qui s\'affiche, ou la notification.' : '.') + (doc.donneesPerso ? ' Supprimez cette copie après usage : elle contient des données personnelles.' : ''));
  }
  /** copie : enregistrer dans « Téléchargements », même si l'application sait afficher ce document. */
  async function ouvrir(doc, copie) {
    if (F.ou(doc) === 'dropbox') toast('Réception de « ' + doc.titre + ' »…');
    let url;
    try { url = adresse(await F.lire(doc), doc.fichier.nom); } catch (e) { if (typeof e.code !== 'string') console.error(e); toast(majuscule(dire(e))); return; }
    const nom = doc.fichier.nom, pdf = D.extension(doc) === 'pdf' && !tel() && navigator.pdfViewerEnabled;
    if (copie || !(pdf || D.estImage(nom))) { enregistrerCopie(url, doc); return; }
    const fenetre = (html, libelleOk, fn) => formDialog({ titre: doc.titre, large: !pdf, html, libelleOk, libelleFermer: 'Fermer', sansFocus: true, valider() { fn(); return { ok: true }; } });
    if (!pdf) { fenetre(`<img class="full image-document" src="${url}" alt="${esc(doc.titre)}">`, 'Enregistrer une copie', () => enregistrerCopie(url, doc)); return; }
    // Après une longue réception, le navigateur refuse d'ouvrir un onglet sans un nouveau clic
    if (!window.open(url, '_blank')) fenetre('<p class="full">Le document est prêt.</p>', 'Ouvrir', () => window.open(url, '_blank'));
  }
  /** Peut-on aussi en enregistrer une copie ? Inutile quand « Ouvrir » le fait déjà. */
  const affichable = doc => D.estImage(doc.fichier.nom) || (D.extension(doc) === 'pdf' && !tel() && !!navigator.pdfViewerEnabled);

  // ----- Supprimer --------------------------------------------------------------------------------------------------
  async function supprimer(doc) {
    if (!confirmer('Supprimer « ' + doc.titre + ' » ? Le document sera effacé de l\'application sur tous vos appareils, et de Dropbox. Les copies déjà enregistrées ailleurs ne changent pas.')) return false;
    await F.retirer(doc.fichier.depot);
    PR.store.remove('documents', doc.id);
    if (!PR.synchro.liee()) F.echanger(null);
    toast('Document supprimé');
    return true;
  }

  // ----- État affiché -------------------------------------------------------------------------------------------------
  const OU = { ici: 'Sur cet appareil', attente: 'À envoyer', dropbox: 'Dans Dropbox' };
  const pastille = doc => { const ou = F.ou(doc); return `<span class="ou-doc ou-${ou}" data-ou="${esc(doc.id)}">${OU[ou]}</span>`; };
  /** Appelée par le moteur : seules les pastilles changent, la page n'est pas redessinée. */
  function surEtat() {
    $$('[data-ou]').forEach(x => { const doc = PR.store.get('documents', x.dataset.ou); if (doc && D.estImporte(doc)) { const ou = F.ou(doc); x.textContent = OU[ou]; x.className = 'ou-doc ou-' + ou; } });
  }
  /** Boutons d'une liste : data-ouvrir et data-copie portent le numéro de la fiche. */
  function brancher(el) {
    $$('[data-ouvrir]', el).forEach(b => b.addEventListener('click', () => ouvrir(PR.store.get('documents', b.dataset.ouvrir))));
    $$('[data-copie]', el).forEach(b => b.addEventListener('click', () => ouvrir(PR.store.get('documents', b.dataset.copie), true)));
  }

  PR.documentsImportes = { choisir, importer, ouvrir, supprimer, affichable, blocRefus, oublierRefus() { refuses = []; }, pastille, surEtat, brancher };
})(window.PR = window.PR || {});
