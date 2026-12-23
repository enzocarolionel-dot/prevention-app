/*
 * Module Séances (v0.4)
 * - Liste filtrable (statut, action, module, école, équipe, période, recherche),
 *   séances sans date en tête, puis ordre chronologique
 * - Création / modification : école → classes (séance commune possible), action → module,
 *   date, heure, équipe, agents (même choix que l'onglet Affectations), statut, note,
 *   contrôles en direct (férié, week-end, vacances, public, doublon, conflits, alertes)
 * - Changement de statut rapide ; suppression limitée aux séances « à planifier » sans historique (R5)
 * Adresses : #/seances?id=S05 (ouvre la séance) · #/seances?nouveau=1&date=AAAA-MM-JJ&ecole=UAI
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, isoDate, parseISO, fmt, heure, toast, formDialog, confirmer } = PR.ui;
  const S = PR.seancesRegles;
  const A = PR.agentsRegles;

  // Filtres conservés pendant la navigation (une adresse peut les imposer : #/seances?statut=reporte)
  const VIDE = { q: '', statut: '', action: '', module: '', ecole: '', equipe: '', periode: '' };
  const filtres = Object.assign({}, VIDE);

  const tagAction = id => `<span class="tag tag-${esc(String(id).toLowerCase())}">${esc(id)}</span>`;
  const badgeStatut = st => `<span class="statut statut-${esc(st)}">${esc(S.LIBELLES[st] || st)}</span>`;
  const LIB_RAPIDE = { realise: '✓ Réalisé', reporte: '↻ Reporté', annule: '✕ Annulé', a_venir: 'À venir' };
  const dateHeure = s => s.date ? esc(fmt.court.format(parseISO(s.date))) + (s.heure ? ' · ' + esc(heure(s.heure)) : '') : '<span class="muted">Date à fixer</span>';

  function render(root, params) {
    const cles = Object.keys(VIDE).filter(k => params.has(k));
    if (cles.length) { Object.assign(filtres, VIDE); cles.forEach(k => { filtres[k] = params.get(k) || ''; }); }
    const id = params.get('id');
    renderListe(root, id);
    const retour = /^#\/[a-z]/.test(params.get('retour') || '') ? params.get('retour') : '';
    const surFermeture = () => {
      if (retour) location.hash = retour;
      else if (/[?&](id|nouveau)=/.test(location.hash)) history.replaceState(null, '', '#/seances');
    };
    const apres = s => { if (!retour) renderListe(root, s && s.id); };
    if (id) {
      const s = PR.store.get('seances', id);
      if (s) ouvrir(s, null, apres, surFermeture);
      else toast('Séance introuvable');
    } else if (params.get('nouveau') === '1') {
      ouvrir(null, { date: params.get('date') || '', ecoleId: params.get('ecole') || '' }, apres, surFermeture);
    }
  }

  // ===================================================================== LISTE
  function renderListe(root, focusId) {
    const db = PR.store.snapshot();
    const today = isoDate(new Date());
    const refs = S.refsDe(db);
    const ecolesAvecClasses = db.ecoles.filter(e => db.classes.some(c => c.ecoleId === e.id)).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const mois = Array.from(new Set(db.seances.filter(s => s.date).map(s => s.date.slice(0, 7)))).sort();
    const compte = st => db.seances.filter(s => s.statut === st).length;
    const modules = db.modules.filter(m => !filtres.action || m.action === filtres.action);
    const opt = (v, l, cur) => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(l)}</option>`;

    root.innerHTML = `
      <div class="page-head">
        <div><h1>Séances</h1>
          <p>${db.seances.length} séances ${esc(db.annee)} · ${compte('a_venir')} à venir · ${compte('realise')} réalisée${compte('realise') > 1 ? 's' : ''} · ${compte('a_planifier') + compte('reporte')} à planifier ou reportée${compte('a_planifier') + compte('reporte') > 1 ? 's' : ''}</p></div>
        <div class="head-actions">
          <a class="btn" href="#/calendrier">▦ Calendrier</a>
          <button class="btn btn-primary" id="addSeance">+ Nouvelle séance</button>
        </div>
      </div>
      <form class="filters card" id="fSeances" role="search">
        <input type="search" name="q" placeholder="Rechercher une école, un enseignant, un agent, une note…" value="${esc(filtres.q)}" aria-label="Rechercher">
        <select name="statut" aria-label="Statut">${opt('', 'Tous les statuts', filtres.statut)}${S.STATUTS.map(st => opt(st, S.LIBELLES[st], filtres.statut)).join('')}</select>
        <select name="action" aria-label="Action">${opt('', 'Toutes les actions', filtres.action)}${db.actions.map(a => opt(a.id, a.id + ' — ' + a.libelle, filtres.action)).join('')}</select>
        <select name="module" aria-label="Module">${opt('', 'Tous les modules', filtres.module)}${modules.map(m => opt(m.id, m.libelle, filtres.module)).join('')}</select>
        <select name="ecole" aria-label="École">${opt('', 'Toutes les écoles', filtres.ecole)}${ecolesAvecClasses.map(e => opt(e.id, e.nom, filtres.ecole)).join('')}</select>
        <select name="equipe" aria-label="Équipe">${opt('', 'Toutes les équipes', filtres.equipe)}${db.equipes.map(e => opt(e.id, e.libelle, filtres.equipe)).join('')}</select>
        <select name="periode" aria-label="Période">${opt('', 'Toute l\'année', filtres.periode)}${opt('avenir', 'À venir', filtres.periode)}${opt('passees', 'Passées', filtres.periode)}${mois.map(m => opt(m, fmt.moisAnnee.format(parseISO(m + '-01')), filtres.periode)).join('')}</select>
        <button type="button" class="btn" id="resetSeances">Effacer</button>
      </form>
      <div id="resultat"></div>`;

    const form = $('#fSeances', root);
    form.addEventListener('submit', e => e.preventDefault());
    form.addEventListener('input', e => {
      const fd = new FormData(form);
      Object.keys(VIDE).forEach(k => { filtres[k] = fd.get(k) || ''; });
      if (e.target.name === 'action') { filtres.module = ''; renderListe(root); return; }
      dessiner($('#resultat', root), root);
    });
    $('#resetSeances', root).addEventListener('click', () => {
      Object.assign(filtres, VIDE);
      if (location.hash !== '#/seances') location.hash = '#/seances'; else renderListe(root);
    });
    $('#addSeance', root).addEventListener('click', () => ouvrir(null, {}, s => renderListe(root, s && s.id)));
    dessiner($('#resultat', root), root, focusId, refs, today);
  }

  function dessiner(el, root, focusId, refs, today) {
    const db = PR.store.snapshot();
    refs = refs || S.refsDe(db);
    today = today || isoDate(new Date());
    const liste = S.filtrer(db.seances, filtres, refs, today);
    const sansDate = liste.filter(s => !s.date);
    const datees = liste.filter(s => s.date);
    const eleves = liste.reduce((n, s) => n + S.decrire(s, refs).eleves, 0);

    const ligne = s => {
      const d = S.decrire(s, refs);
      const mod = refs.modules[s.moduleId];
      const eq = refs.equipes[s.equipeId];
      const alertes = A.alertesSeance(s, db).filter(a => a.niveau === 'erreur');
      const aCloturer = s.statut === 'a_venir' && s.date && s.date < today;
      const suppr = S.peutSupprimer(s).ok;
      return `<tr id="seance-${esc(s.id)}" class="${s.id === focusId ? 'focus ' : ''}st-${esc(s.statut)}">
        <td data-label="Date"><b>${s.date ? esc(fmt.court.format(parseISO(s.date))) : '<span class="muted">Date à fixer</span>'}</b><div class="muted small">${esc(heure(s.heure))} · ${esc(s.id)}</div></td>
        <td data-label="École">${d.ecole ? `<a href="#/ecoles?id=${encodeURIComponent(d.ecole.id)}">${esc(d.ecole.nom)}</a>` : '—'}
          <div class="small">${esc(d.texteClasses)} · ${d.eleves} élèves${s.classeIds.length > 1 ? ' · <b>séance commune</b>' : ''}</div>
          ${s.note ? `<div class="muted small note-ligne">${esc(s.note)}</div>` : ''}</td>
        <td data-label="Module">${tagAction(s.actionId)} ${esc(mod ? mod.libelle : s.moduleId)}
          <div class="small"><a href="#/documents?module=${encodeURIComponent(s.moduleId)}">Outils du module</a></div></td>
        <td data-label="Équipe">${eq ? `<span class="tag tag-team">${esc(eq.libelle)}</span>` : '<span class="muted">—</span>'}
          <div class="chips-agents">${(s.agentIds || []).map(id => {
            const code = s.date ? A.codeAgent(db.planning, id, s.date) : '';
            const ok = !s.date || (code && A.estDisponible(code, db.codes));
            return `<span class="chip-agent ${ok ? 'ok' : 'ko'}" title="${esc(A.libelleCode(code, db.codes))}">${esc(refs.agents[id] ? refs.agents[id].nom : id)}</span>`;
          }).join('')}</div></td>
        <td data-label="Statut">${badgeStatut(s.statut)}${aCloturer ? '<div class="alerte-txt small" title="Date passée : indiquer si la séance a été réalisée">à clôturer</div>' : ''}${alertes.length ? ` <span class="alerte" title="${esc(alertes.map(a => a.texte).join('\n'))}">⚠</span>` : ''}</td>
        <td class="row-actions">
          <button class="btn btn-sm" data-edit="${esc(s.id)}">Modifier</button>
          <div class="statut-rapide" role="group" aria-label="Changer le statut de la séance ${esc(s.id)}">${S.statutsRapides(s).map(st => `<button class="btn btn-sm st-btn st-btn-${st}" data-id="${esc(s.id)}" data-statut="${st}">${esc(LIB_RAPIDE[st])}</button>`).join('')}</div>
          ${suppr ? `<button class="btn btn-sm btn-danger-ghost" data-del="${esc(s.id)}">Supprimer</button>` : ''}
        </td>
      </tr>`;
    };
    const table = rows => `<div class="card table-wrap"><table class="table table-seances">
      <colgroup><col class="c-date"><col><col class="c-module"><col class="c-equipe"><col class="c-statut"><col class="c-gestion"></colgroup>
      <thead><tr><th>Date</th><th>École · classes</th><th>Module</th><th>Équipe · agents</th><th>Statut</th><th><span class="sr-only">Gestion</span></th></tr></thead>
      <tbody>${rows.map(ligne).join('')}</tbody></table></div>`;

    el.innerHTML = !liste.length ? '<div class="empty">Aucune séance ne correspond aux filtres.</div>' : `
      <p class="count">${liste.length} séance${liste.length > 1 ? 's' : ''} · ${eleves} élèves</p>
      ${sansDate.length ? `<h2 class="section-titre">À planifier — sans date <span class="muted small">${sansDate.length}</span></h2>${table(sansDate)}` : ''}
      ${datees.length ? `${sansDate.length ? '<h2 class="section-titre">Séances datées</h2>' : ''}${table(datees)}` : ''}`;

    const refresh = id => renderListe(root, id);
    $$('[data-edit]', el).forEach(b => b.addEventListener('click', () => ouvrir(PR.store.get('seances', b.dataset.edit), null, s => refresh(s && s.id))));
    $$('[data-statut]', el).forEach(b => b.addEventListener('click', () => changerStatut(b.dataset.id, b.dataset.statut, refresh)));
    $$('[data-del]', el).forEach(b => b.addEventListener('click', () => supprimer(b.dataset.del, refresh)));
    const focus = focusId && $('#seance-' + CSS.escape(focusId), el);
    if (focus) focus.scrollIntoView({ block: 'center' });
  }

  function changerStatut(id, statut, apres) {
    const s = PR.store.get('seances', id);
    if (!s) return;
    const r = S.changerStatut(s, statut, isoDate(new Date()), new Date().toISOString());
    if (!r.ok) { toast(r.raison); return; }
    PR.store.upsert('seances', r.valeur);
    toast('Séance ' + id + ' : ' + S.LIBELLES[statut]);
    if (apres) apres(id);
  }

  function supprimer(id, apres) {
    const s = PR.store.get('seances', id);
    if (!s) return;
    const p = S.peutSupprimer(s);
    if (!p.ok) { toast(p.raison); return; }
    if (confirmer('Supprimer la séance ' + id + ' (à planifier, sans historique) ?')) {
      PR.store.remove('seances', id); toast('Séance supprimée'); if (apres) apres();
    }
  }

  // ===================================================================== FORMULAIRE
  /**
   * Ouvre le formulaire d'une séance (seance = null pour une création).
   * prefill = { date, ecoleId } ; apres(seanceEnregistree) ; surFermeture() après fermeture.
   */
  function ouvrir(seance, prefill, apres, surFermeture) {
    const db = PR.store.snapshot();
    const refs = S.refsDe(db);
    const today = isoDate(new Date());
    prefill = prefill || {};
    const s = seance || {
      classeIds: [], actionId: db.actions[0] ? db.actions[0].id : '', moduleId: '', date: prefill.date || '',
      heure: prefill.date ? '13:30' : '', equipeId: '', agentIds: [], statut: '', note: '', historique: []
    };
    const premiere = refs.classes[s.classeIds[0]];
    const ecoleId = premiere ? premiere.ecoleId : (refs.ecoles[prefill.ecoleId] ? prefill.ecoleId : '');
    const ecoles = db.ecoles.filter(e => db.classes.some(c => c.ecoleId === e.id) || e.id === ecoleId).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const histo = s.historique || [];

    const html = `
      ${seance ? `<p class="full muted">Séance ${esc(seance.id)} · ${badgeStatut(seance.statut)}</p>` : ''}
      <div class="field full"><label for="s-ecole">École <span class="req">*</span></label>
        <select id="s-ecole" name="ecoleId"><option value="">— Choisir une école —</option>${ecoles.map(e => `<option value="${esc(e.id)}"${e.id === ecoleId ? ' selected' : ''}>${esc(e.nom)}${e.type === 'maternelle' ? ' (maternelle)' : ''}</option>`).join('')}</select></div>
      <fieldset class="field full"><legend>Classe(s) <span class="req">*</span> <span class="muted small">plusieurs classes = séance commune</span></legend>
        <div class="chips" id="s-classes"></div><small class="err" data-err="classes"></small></fieldset>
      <div class="field"><label for="s-action">Action <span class="req">*</span></label>
        <select id="s-action" name="actionId">${db.actions.map(a => `<option value="${esc(a.id)}"${a.id === s.actionId ? ' selected' : ''}>${esc(a.id + ' — ' + a.libelle)}</option>`).join('')}</select><small class="err" data-err="actionId"></small></div>
      <div class="field"><label for="s-module">Module <span class="req">*</span></label>
        <select id="s-module" name="moduleId"></select><small class="err" data-err="moduleId"></small></div>
      <div class="field"><label for="s-date">Date</label>
        <input id="s-date" name="date" type="date" value="${esc(s.date || '')}"><small class="err" data-err="date"></small></div>
      <div class="field"><label for="s-heure">Heure</label>
        <input id="s-heure" name="heure" type="time" step="300" value="${esc(s.heure || '')}"><small class="err" data-err="heure"></small></div>
      <div class="field"><label for="s-equipe">Équipe</label>
        <select id="s-equipe" name="equipeId"><option value="">—</option>${db.equipes.map(e => `<option value="${esc(e.id)}"${e.id === s.equipeId ? ' selected' : ''}>${esc(e.libelle)}</option>`).join('')}</select><small class="err" data-err="equipeId"></small></div>
      <div class="field"><label for="s-statut">Statut</label>
        <select id="s-statut" name="statut">${S.STATUTS.map(st => `<option value="${st}"${st === (s.statut || (s.date ? 'a_venir' : 'a_planifier')) ? ' selected' : ''}>${esc(S.LIBELLES[st])}</option>`).join('')}</select><small class="err" data-err="statut"></small></div>
      <div class="full agents-zone"><div class="field-titre">Agents</div><div id="s-agents"></div><small class="err" data-err="agents"></small></div>
      <div class="field full"><label for="s-note">Note</label><textarea id="s-note" name="note" rows="2">${esc(s.note || '')}</textarea></div>
      <div class="full controles" id="s-controles" aria-live="polite"></div>
      ${histo.length ? `<details class="full historique"><summary>Historique (${histo.length})</summary><ul>${histo.map(h => `<li>${esc(new Date(h.le).toLocaleString('fr-FR'))} — ${h.champ === 'statut' ? 'statut : ' + esc(S.LIBELLES[h.de] || h.de) + ' → ' + esc(S.LIBELLES[h.vers] || h.vers) : 'date : ' + esc(h.de || '—') + ' → ' + esc(h.vers || '—')}</li>`).join('')}</ul></details>` : ''}`;

    let agentsTouches = !!seance; // une séance existante garde ses agents
    const lire = form => {
      const fd = new FormData(form);
      return Object.assign({}, seance || {}, {
        id: seance ? seance.id : '',
        classeIds: fd.getAll('classe'), actionId: fd.get('actionId'), moduleId: fd.get('moduleId'),
        date: fd.get('date'), heure: fd.get('heure'), equipeId: fd.get('equipeId'),
        agentIds: fd.getAll('agent'), statut: fd.get('statut'), note: fd.get('note'),
        historique: histo
      });
    };

    const dlg = formDialog({
      titre: seance ? 'Modifier la séance ' + seance.id : 'Nouvelle séance',
      html, large: true, surFermeture,
      valider(fd, form) {
        const res = S.validerSeance(lire(form), PR.store.snapshot(), today);
        if (!res.ok) return res;
        const id = seance ? seance.id : PR.referentiel.nouvelId('S', PR.annees.toutes(PR.store.snapshot(), 'seances'));
        const item = S.tracer(seance, Object.assign(res.valeur, {
          id, annee: seance ? seance.annee : PR.store.snapshot().annee
        }), new Date().toISOString());
        if (!seance) item.creeLe = new Date().toISOString();
        PR.store.upsert('seances', item);
        const n = res.avertissements.length;
        toast((seance ? 'Séance ' + id + ' modifiée' : 'Séance ' + id + ' créée') + (n ? ' avec ' + n + ' avertissement' + (n > 1 ? 's' : '') : ''));
        if (apres) apres(item);
        return { ok: true };
      }
    });

    const form = $('form', dlg);
    const choisisClasses = new Set(s.classeIds);
    const dessinerClasses = () => {
      const eid = $('#s-ecole', dlg).value;
      const classes = db.classes.filter(c => c.ecoleId === eid)
        .sort((a, b) => PR.referentiel.NIVEAUX.indexOf(PR.referentiel.niveauxDe(a)[0]) - PR.referentiel.NIVEAUX.indexOf(PR.referentiel.niveauxDe(b)[0]) || a.enseignant.nom.localeCompare(b.enseignant.nom, 'fr'));
      $('#s-classes', dlg).innerHTML = !eid ? '<span class="muted small">Choisir d\'abord une école.</span>'
        : classes.length ? classes.map(c => `<label class="chip"><input type="checkbox" name="classe" value="${esc(c.id)}"${choisisClasses.has(c.id) ? ' checked' : ''}><span>${esc(c.niveau)} · ${esc(c.enseignant.civilite + ' ' + c.enseignant.nom)} (${esc(c.eleves)})</span></label>`).join('')
        : '<span class="muted small">Aucune classe enregistrée : l\'ajouter depuis la fiche école.</span>';
    };
    const dessinerModules = () => {
      const act = $('#s-action', dlg).value;
      const courant = $('#s-module', dlg).value || s.moduleId;
      const mods = db.modules.filter(m => m.action === act);
      $('#s-module', dlg).innerHTML = mods.map(m => `<option value="${esc(m.id)}"${m.id === courant ? ' selected' : ''}>${esc(m.libelle)}</option>`).join('');
    };
    const dessinerAgents = () => {
      const date = $('#s-date', dlg).value;
      const eq = $('#s-equipe', dlg).value;
      let choisis = $$('input[name=agent]:checked', dlg).map(i => i.value);
      if (!$$('input[name=agent]', dlg).length) choisis = s.agentIds || [];
      if (!agentsTouches && date && eq) {
        // Proposition : agents de l'équipe en « P routière » ce jour-là (règle du planning)
        choisis = A.disponibilites(PR.store.snapshot(), date).filter(d => d.agent.equipeId === eq && d.categorie === 'prevention').map(d => d.agent.id);
      }
      $('#s-agents', dlg).innerHTML = date ? PR.modules.agents.choixAgentsHTML(PR.store.snapshot(), date, choisis)
        : '<p class="muted small">Fixer une date pour voir les agents en service ce jour-là.</p>';
    };
    const controler = () => {
      const res = S.validerSeance(lire(form), PR.store.snapshot(), today);
      const errs = Object.values(res.erreurs);
      $('#s-controles', dlg).innerHTML = `<div class="field-titre">Contrôles</div>` +
        (errs.length ? `<ul class="ctrl ctrl-err">${errs.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : '') +
        (res.avertissements.length ? `<ul class="ctrl ctrl-warn">${res.avertissements.map(a => `<li>⚠ ${esc(a)}</li>`).join('')}</ul>` : '') +
        (!errs.length && !res.avertissements.length ? '<p class="ok-txt">✓ Aucun conflit ni alerte.</p>' : '');
    };

    dessinerClasses(); dessinerModules(); dessinerAgents(); controler();
    form.addEventListener('change', e => {
      const n = e.target.name;
      // Une erreur affichée après un premier essai disparaît dès que le champ est corrigé
      const champErr = { classe: 'classes', ecoleId: 'classes', agent: 'agents' }[n] || n;
      const err = $(`[data-err="${champErr}"]`, dlg);
      if (err) { err.textContent = ''; const f = err.parentElement.querySelector('.invalid'); if (f) f.classList.remove('invalid'); }
      if (n === 'classe') { if (e.target.checked) choisisClasses.add(e.target.value); else choisisClasses.delete(e.target.value); }
      if (n === 'ecoleId') { choisisClasses.clear(); dessinerClasses(); }
      if (n === 'actionId') dessinerModules();
      if (n === 'agent') agentsTouches = true;
      if (n === 'date' || n === 'equipeId') {
        dessinerAgents();
        const st = $('#s-statut', dlg);
        if (n === 'date' && $('#s-date', dlg).value && st.value === 'a_planifier') st.value = 'a_venir';
        if (n === 'date' && !$('#s-heure', dlg).value && $('#s-date', dlg).value) $('#s-heure', dlg).value = '13:30';
      }
      controler();
    });
    form.addEventListener('input', e => { if (e.target.name === 'note' || e.target.name === 'heure') controler(); });
    if (!ecoleId) $('#s-ecole', dlg).focus();
    return dlg;
  }

  PR.modules = PR.modules || {};
  PR.modules.seances = { render, ouvrir, changerStatut };
})(window.PR = window.PR || {});
