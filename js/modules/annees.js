/*
 * Module Années scolaires (v0.5)
 * - Liste des années enregistrées, choix de l'année affichée
 * - Reconduction : préparer l'année suivante à partir de l'année affichée (classes, séances types, outils annuels)
 * - Fin d'année : effacer les données personnelles d'une année terminée (v0.9)
 * Adresse : #/annees
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, isoDate, toast, formDialog, confirmer, pluriel } = PR.ui;
  const Y = PR.annees, P = PR.protection;

  function afficher(annee) {
    const r = Y.basculer(PR.store.snapshot(), annee);
    if (!r.ok) { toast(r.raison); return false; }
    PR.store.remplacer(r.valeur);
    toast('Année affichée : ' + annee);
    PR.app.route();
    return true;
  }

  function render(root) {
    const db = PR.store.snapshot();
    const today = isoDate(new Date()), courante = Y.anneeDe(today);
    const prochaine = Y.prochaine(db);
    const recente = Y.liste(db)[0].id;
    root.innerHTML = `
      <div class="page-head">
        <div><h1>Années scolaires</h1><p>Année affichée : <b>${esc(db.annee)}</b> · les écoles, agents, plannings et outils sont communs à toutes les années</p></div>
        <div class="head-actions">${db.annee === recente
          ? `<button class="btn btn-primary" id="preparer">Préparer ${esc(prochaine)}</button>`
          : `<span class="muted small">Pour préparer ${esc(prochaine)}, afficher d'abord ${esc(recente)}.</span>`}</div>
      </div>
      <div class="grid two-cols-even">${Y.liste(db).map(a => {
        const eleves = a.classes.reduce((n, c) => n + (Number(c.eleves) || 0), 0);
        const aConfirmer = a.classes.filter(c => c.aConfirmer).length;
        const nb = st => a.seances.filter(s => s.statut === st).length;
        const suppr = Y.peutSupprimer(db, a.id).ok;
        return `<section class="card annee-card${a.affichee ? ' affichee' : ''}" data-annee="${esc(a.id)}">
          <h2>${esc(a.id)} <span>${a.id === courante ? '<span class="badge badge-primaire">En cours</span> ' : ''}${a.affichee ? '<span class="badge badge-team">Affichée</span>' : ''}</span></h2>
          <div class="mini-kpis">
            <div><b>${a.classes.length}</b><span>classes</span></div><div><b>${eleves}</b><span>élèves</span></div>
            <div><b>${a.seances.length}</b><span>séances</span></div><div><b>${nb('realise')}</b><span>réalisées</span></div>
          </div>
          <p class="muted small">${nb('a_planifier')} séance${nb('a_planifier') > 1 ? 's' : ''} à planifier${aConfirmer ? ` · <b class="alerte-txt">${aConfirmer} classe${aConfirmer > 1 ? 's' : ''} à confirmer</b>` : ''}</p>
          ${{ affichee: '<p class="muted small">Année terminée : pour effacer ses données personnelles, afficher d\'abord une autre année.</p>', effacee: '<p class="muted small">Données personnelles effacées. Les classes, les effectifs et les séances sont conservés.</p>' }[P.etat(db, a.id, today)] || ''}
          <div class="head-actions">${a.affichee ? '' : `<button class="btn" data-afficher="${esc(a.id)}">Afficher cette année</button>`}
            ${P.etat(db, a.id, today) === 'effacable' ? `<button class="btn btn-danger-ghost" data-effacer="${esc(a.id)}">Effacer les données personnelles</button>` : ''}
            ${suppr ? `<button class="btn btn-danger-ghost" data-suppr="${esc(a.id)}">Supprimer</button>` : ''}</div>
        </section>`;
      }).join('')}</div>`;
    const b = $('#preparer', root);
    if (b) b.addEventListener('click', () => formReconduire(root, prochaine));
    $$('[data-afficher]', root).forEach(x => x.addEventListener('click', () => afficher(x.dataset.afficher)));
    $$('[data-effacer]', root).forEach(x => x.addEventListener('click', () => effacer(x.dataset.effacer, () => render(root))));
    $$('[data-suppr]', root).forEach(x => x.addEventListener('click', () => {
      const annee = x.dataset.suppr;
      if (!confirmer('Supprimer l\'année préparée ' + annee + ' (classes copiées et séances à planifier) ? Les autres années ne changent pas.')) return;
      const r = Y.supprimer(PR.store.snapshot(), annee);
      if (!r.ok) { toast(r.raison); return; }
      PR.store.remplacer(r.valeur); toast('Année ' + annee + ' supprimée'); render(root);
    }));
  }

  /** Fin d'année : noms, coordonnées, notes, agents et planning effacés ; classes, effectifs et séances conservés. */
  function effacer(annee, apres) {
    const db = PR.store.snapshot(), b = P.bilan(db, annee);
    const parties = [b.enseignants && 'les noms et coordonnées de ' + pluriel(b.enseignants, 'enseignant'), b.notes && pluriel(b.notes, 'note'), 'les agents affectés', b.mois && 'le planning de ' + b.mois + ' mois'].filter(Boolean);
    if (!confirmer('Effacer les données personnelles de ' + annee + ' ?\n\nSeront effacés, sur tous vos appareils : ' + parties.join(', ') + '.\nSeront conservés : les classes, les effectifs, les séances et les statistiques (sans le détail par agent).'
      + (b.ouvertes ? '\n\nAttention : ' + pluriel(b.ouvertes, 'séance') + ' de cette année ' + (b.ouvertes > 1 ? 'ne sont pas clôturées.' : 'n\'est pas clôturée.') : '')
      + '\n\nÀ supprimer ensuite à la main : ' + (b.importes ? pluriel(b.importes, 'document') + ' (Bibliothèque d\'outils, onglet « Documents importés »), ' : '') + 'les sauvegardes et les tableaux exportés, y compris dans le dossier « sauvegardes » de l\'application.'
      + '\n\nC\'est définitif. Si ces noms doivent être gardés, exporter d\'abord une sauvegarde.')) return;
    const r = P.effacer(db, annee, isoDate(new Date()));
    if (!r.ok) { toast(r.raison); return; }
    PR.store.remplacer(r.valeur); PR.store.oublierAnciennes();
    toast('Données personnelles de ' + annee + ' effacées' + (b.fichiers ? ' ; ' + pluriel(b.fichiers, 'fichier') + ' de cette année en ' + (b.fichiers > 1 ? 'contiennent' : 'contient') + ' encore dans Dropbox' : ''));
    apres();
  }

  function formReconduire(root, annee) {
    const db = PR.store.snapshot();
    const ecoles = PR.stats.indexBy(db.ecoles);
    const parEcole = {};
    db.classes.forEach(c => { (parEcole[c.ecoleId] = parEcole[c.ecoleId] || []).push(c); });
    const nom = id => ecoles[id] ? ecoles[id].nom : id;
    const annuels = db.documents.filter(d => d.annuel && d.actif !== false && d.annee === db.annee).length;
    const fermees = new Set(db.ecoles.filter(e => e.actif === false).map(e => e.id));
    const html = `
      <p class="full">L'année ${esc(db.annee)} reste intacte. Les classes reprises seront marquées « à confirmer » : enseignant(e), niveau et effectif changent souvent à la rentrée.</p>
      <fieldset class="field full"><legend>Classes à reprendre <span class="muted small" id="nbClasses"></span></legend>
        <p class="rangee"><button type="button" class="btn btn-sm" data-tout="1">Tout cocher</button> <button type="button" class="btn btn-sm" data-tout="0">Tout décocher</button></p>
        <div class="reprise">${Object.keys(parEcole).sort((a, b) => nom(a).localeCompare(nom(b), 'fr')).map(id => `<div class="reprise-ecole"><b>${esc(nom(id))}</b>${fermees.has(id) ? ' <span class="badge badge-off">Inactive</span>' : ''}
          ${parEcole[id].map(c => `<label class="check"><input type="checkbox" name="classe" value="${esc(c.id)}"${fermees.has(id) ? '' : ' checked'}> ${esc(c.niveau + ' · ' + c.enseignant.civilite + ' ' + c.enseignant.nom)}</label>`).join('')}</div>`).join('')}</div>
      </fieldset>
      <label class="check full"><input type="checkbox" name="seances" checked> Reprendre les séances types (action et module, sans date, équipe ni agent)</label>
      <label class="check full"><input type="checkbox" name="outils"${annuels ? ' checked' : ' disabled'}> Créer les fiches « à adapter » des ${annuels} outils annuels (tableaux, messages)</label>`;
    const dlg = formDialog({
      titre: 'Préparer ' + annee, html, large: true, libelleOk: 'Préparer ' + annee,
      valider(fd) {
        const r = Y.reconduire(PR.store.snapshot(), { annee, classeIds: fd.getAll('classe'), seances: fd.get('seances') === 'on', outils: fd.get('outils') === 'on' });
        if (!r.ok) { toast(r.raison); return { ok: false }; }
        PR.store.remplacer(r.valeur);
        toast(annee + ' préparée : ' + r.bilan.classes + ' classes, ' + r.bilan.seances + ' séances, ' + r.bilan.outils + ' outils');
        render(root);
        return { ok: true };
      }
    });
    const cases = () => $$('input[name=classe]', dlg);
    const compter = () => { $('#nbClasses', dlg).textContent = cases().filter(c => c.checked).length + ' sur ' + cases().length; };
    $$('[data-tout]', dlg).forEach(b => b.addEventListener('click', () => { cases().forEach(c => { c.checked = b.dataset.tout === '1'; }); compter(); }));
    dlg.addEventListener('change', compter);
    compter();
  }

  /** Bandeau affiché en haut des pages quand l'année affichée n'est pas l'année en cours. */
  function bandeau(content) {
    const db = PR.store.snapshot();
    const courante = Y.anneeDe(isoDate(new Date()));
    if (db.annee === courante) return;
    const p = document.createElement('p');
    p.className = 'banner banner-warn no-print bandeau-annee';
    p.innerHTML = `Vous travaillez sur l'année ${esc(db.annee)}. <a href="#/annees">Changer d'année</a>`;
    content.prepend(p);
  }

  PR.modules = PR.modules || {};
  PR.modules.annees = { render, afficher, bandeau };
})(window.PR = window.PR || {});
