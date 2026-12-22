/*
 * Module Années scolaires (v0.5)
 * - Liste des années enregistrées, choix de l'année affichée
 * - Reconduction : préparer l'année suivante à partir de l'année affichée (classes, séances types, outils annuels)
 * Adresse : #/annees
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, isoDate, toast, formDialog, confirmer } = PR.ui;
  const Y = PR.annees;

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
    const courante = Y.anneeDe(isoDate(new Date()));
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
        const eleves = a.classes.reduce((n, c) => n + (c.eleves || 0), 0);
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
          <div class="head-actions">${a.affichee ? '' : `<button class="btn" data-afficher="${esc(a.id)}">Afficher cette année</button>`}
            ${suppr ? `<button class="btn btn-danger-ghost" data-suppr="${esc(a.id)}">Supprimer</button>` : ''}</div>
        </section>`;
      }).join('')}</div>`;
    const b = $('#preparer', root);
    if (b) b.addEventListener('click', () => formReconduire(root, prochaine));
    $$('[data-afficher]', root).forEach(x => x.addEventListener('click', () => afficher(x.dataset.afficher)));
    $$('[data-suppr]', root).forEach(x => x.addEventListener('click', () => {
      const annee = x.dataset.suppr;
      if (!confirmer('Supprimer l\'année préparée ' + annee + ' (classes copiées et séances à planifier) ? Les autres années ne changent pas.')) return;
      const r = Y.supprimer(PR.store.snapshot(), annee);
      if (!r.ok) { toast(r.raison); return; }
      PR.store.remplacer(r.valeur); toast('Année ' + annee + ' supprimée'); render(root);
    }));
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
