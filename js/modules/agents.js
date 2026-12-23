/*
 * Module Agents & équipes (v0.3)
 * - Équipes Prox A / Prox B et leurs agents, état du jour
 * - Fiche agent : coordonnées, bilan, planning du mois, séances affectées
 * - Planning mensuel de service (modifiable case par case)
 * - Affectations : agents placés sur chaque séance, avec contrôle de disponibilité
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, isoDate, parseISO, fmt, heure, toast, telLink, formDialog, confirmer } = PR.ui;
  const A = PR.agentsRegles;

  const badgeCode = (code, codes) => {
    const cat = A.categorieCode(code, codes);
    return `<span class="code code-${cat}" title="${esc(A.libelleCode(code, codes))}">${esc(code || '—')}</span>`;
  };

  const moisLibelle = id => fmt.moisAnnee.format(parseISO(id + '-01'));
  const decalerMois = (id, n) => { const d = parseISO(id + '-01'); d.setMonth(d.getMonth() + n); return isoDate(d).slice(0, 7); };

  function onglets(actif) {
    const t = [['equipes', 'Équipes', '#/agents'], ['planning', 'Planning', '#/agents?vue=planning'], ['affectations', 'Affectations', '#/agents?vue=affectations']];
    return `<nav class="tabs" aria-label="Vues du module">${t.map(([id, l, h]) => `<a href="${h}"${id === actif ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
  }

  function libelleSeance(s, db) {
    const classes = s.classeIds.map(id => db.classes.find(c => c.id === id)).filter(Boolean);
    const ecole = classes[0] ? db.ecoles.find(e => e.id === classes[0].ecoleId) : null;
    return {
      ecole,
      texte: (ecole ? ecole.nom : '—') + ' · ' + classes.map(c => c.niveau + ' ' + c.enseignant.nom).join(' + ')
    };
  }

  function render(root, params) {
    const id = params.get('id');
    if (id) {
      const agent = PR.store.get('agents', id);
      if (agent) return renderFiche(root, agent, params.get('mois'));
      toast('Agent introuvable');
    }
    const vue = params.get('vue');
    if (vue === 'planning') return renderPlanning(root, params.get('mois'));
    if (vue === 'affectations') return renderAffectations(root, params);
    renderEquipes(root);
  }

  // ===================================================================== ÉQUIPES
  function renderEquipes(root) {
    const db = PR.store.snapshot();
    const today = isoDate(new Date());
    const aVenir = db.seances.filter(s => s.date && s.date >= today && s.statut === 'a_venir');
    const nbAlertes = aVenir.filter(s => A.alertesSeance(s, db).some(a => a.niveau === 'erreur')).length;
    const groupes = db.equipes.map(e => ({ equipe: e, agents: db.agents.filter(a => a.equipeId === e.id) }));
    const sansEquipe = db.agents.filter(a => !db.equipes.some(e => e.id === a.equipeId));
    if (sansEquipe.length) groupes.push({ equipe: { id: '', libelle: 'Sans équipe', groupe: '' }, agents: sansEquipe });

    root.innerHTML = `
      <div class="page-head">
        <div><h1>Agents & équipes</h1>
          <p>${db.agents.filter(a => a.actif !== false).length} agents actifs · ${db.equipes.map(e => esc(e.libelle) + ' (' + db.agents.filter(a => a.equipeId === e.id && a.actif !== false).length + ')').join(' · ')}</p></div>
        <button class="btn btn-primary" id="addAgent">+ Ajouter un agent</button>
      </div>
      ${onglets('equipes')}
      ${nbAlertes ? `<a class="banner banner-warn" href="#/agents?vue=affectations&alertes=1">⚠ ${nbAlertes} séance${nbAlertes > 1 ? 's' : ''} à venir avec un problème d'affectation — voir les affectations</a>`
        : `<p class="banner banner-ok">✓ Toutes les séances à venir ont un binôme disponible.</p>`}
      <section class="grid two-cols-even">
        ${groupes.map(({ equipe, agents }) => `
          <div class="card">
            <h2>${esc(equipe.libelle)} ${equipe.groupe ? `<span class="muted small">${esc(equipe.groupe)}</span>` : ''}</h2>
            ${agents.length ? `<table class="table table-agents">
              <thead><tr><th>Agent</th><th>Aujourd'hui</th><th class="num">Séances ${esc(db.annee)}</th></tr></thead>
              <tbody>${agents.map(a => {
                const s = A.seancesAgent(db, a.id);
                return `<tr${a.actif === false ? ' class="inactive"' : ''}>
                  <td data-label="Agent"><a href="#/agents?id=${encodeURIComponent(a.id)}"><b>${esc(A.nomAgent(a))}</b></a>${a.grade ? `<div class="muted small">${esc(a.grade)}</div>` : ''}${a.actif === false ? ' <span class="badge badge-off">Inactif</span>' : ''}</td>
                  <td data-label="Aujourd'hui">${badgeCode(A.codeAgent(db.planning, a.id, today), db.codes)}</td>
                  <td data-label="Séances" class="num">${s.liste.length}${s.realisees ? ` <span class="muted small">(${s.realisees} réalisée${s.realisees > 1 ? 's' : ''})</span>` : ''}</td>
                </tr>`;
              }).join('')}</tbody></table>` : '<div class="empty">Aucun agent.</div>'}
          </div>`).join('')}
      </section>
      <p class="source">Planning importé : ${esc(db.planningSource || '—')} · ${db.planning.length} mois.</p>`;

    $('#addAgent', root).addEventListener('click', () => formAgent(null, () => renderEquipes(root)));
  }

  // ===================================================================== FICHE AGENT
  function renderFiche(root, agent, moisParam) {
    const db = PR.store.snapshot();
    const today = isoDate(new Date());
    const mois = /^\d{4}-(0[1-9]|1[0-2])$/.test(moisParam || '') ? moisParam : today.slice(0, 7);
    const equipe = db.equipes.find(e => e.id === agent.equipeId);
    const as = PR.annees.bornes(db.annee);
    const bilan = A.bilanAgent(db, agent.id, as.debut, as.fin);
    const { liste, realisees } = A.seancesAgent(db, agent.id);
    const modules = PR.stats.indexBy(db.modules);
    const statuts = PR.stats.indexBy(db.statuts);
    const peutSuppr = A.peutSupprimerAgent(agent.id, db);

    root.innerHTML = `
      <a class="back" href="#/agents">← Agents & équipes</a>
      <div class="page-head">
        <div><h1>${esc(A.nomAgent(agent))}</h1>
          <div class="badges">${equipe ? `<span class="badge badge-team">${esc(equipe.libelle)}</span>` : '<span class="badge">Sans équipe</span>'}${agent.grade ? `<span class="badge">${esc(agent.grade)}</span>` : ''}${agent.actif === false ? '<span class="badge badge-off">Inactif</span>' : ''}</div></div>
        <div class="head-actions"><button class="btn" id="editAgent">Modifier</button></div>
      </div>
      <section class="grid two-cols">
        <div class="card">
          <h2>Planning — ${esc(moisLibelle(mois))}</h2>
          <div class="cal-head">
            <a class="btn" href="#/agents?id=${encodeURIComponent(agent.id)}&mois=${decalerMois(mois, -1)}" aria-label="Mois précédent">‹</a>
            <a class="btn" href="#/agents?id=${encodeURIComponent(agent.id)}&mois=${today.slice(0, 7)}">Ce mois-ci</a>
            <a class="btn" href="#/agents?id=${encodeURIComponent(agent.id)}&mois=${decalerMois(mois, 1)}" aria-label="Mois suivant">›</a>
          </div>
          <div class="cal cal-agent">${calendrierAgent(db, agent, mois, today)}</div>
          <p class="muted small">Cliquer sur un jour pour modifier le code.</p>
        </div>
        <div class="card">
          <h2>Coordonnées</h2>
          <dl class="fiche">
            <dt>Grade</dt><dd>${esc(agent.grade) || '<span class="muted">à compléter</span>'}</dd>
            <dt>Matricule</dt><dd>${esc(agent.matricule) || '<span class="muted">—</span>'}</dd>
            <dt>Téléphone</dt><dd>${telLink(agent.telephone)}</dd>
            <dt>Équipe</dt><dd>${equipe ? esc(equipe.libelle + ' (' + equipe.groupe + ')') : '<span class="muted">aucune</span>'}</dd>
            ${agent.notes ? `<dt>Notes</dt><dd class="pre">${esc(agent.notes)}</dd>` : ''}
          </dl>
          <h2 class="mt">Année ${esc(db.annee)}</h2>
          <div class="mini-kpis">
            <div><b>${liste.length}</b><span>séance${liste.length > 1 ? 's' : ''} affectée${liste.length > 1 ? 's' : ''}</span></div>
            <div><b>${realisees}</b><span>réalisée${realisees > 1 ? 's' : ''}</span></div>
            <div><b>${bilan.prevention || 0}</b><span>jours P routière</span></div>
            <div><b>${(bilan.formation || 0) + (bilan.conge || 0) + (bilan.absence || 0)}</b><span>jours absent</span></div>
          </div>
        </div>
      </section>
      <section class="card mt">
        <h2>Séances affectées <span class="muted small">${liste.length}</span></h2>
        ${liste.length ? `<ul class="list compact">${liste.map(s => {
          const l = libelleSeance(s, db);
          const alertes = A.alertesSeance(s, db).filter(a => a.agentId === agent.id || !a.agentId);
          return `<li class="seance-line">
            <span class="sl-date">${s.date ? esc(fmt.court.format(parseISO(s.date))) + ' · ' + esc(heure(s.heure)) : '<span class="muted">Date à fixer</span>'}</span>
            <span class="sl-mod"><span class="tag tag-${esc(s.actionId.toLowerCase())}">${esc(s.actionId)}</span> ${esc(modules[s.moduleId] ? modules[s.moduleId].libelle : '')}</span>
            <span class="sl-cl">${l.ecole ? `<a href="#/ecoles?id=${encodeURIComponent(l.ecole.id)}">${esc(l.texte)}</a>` : esc(l.texte)}</span>
            <span class="sl-st">${alertes.length ? `<span class="alerte" title="${esc(alertes.map(a => a.texte).join('\n'))}">⚠</span> ` : ''}<span class="statut statut-${esc(s.statut)}">${esc(statuts[s.statut] ? statuts[s.statut].libelle : s.statut)}</span></span>
          </li>`;
        }).join('')}</ul>` : '<div class="empty">Aucune séance affectée.</div>'}
      </section>
      ${peutSuppr.ok ? '<p class="danger-zone"><button class="btn btn-danger-ghost" id="delAgent">Supprimer cet agent</button></p>' : ''}`;

    const refresh = () => renderFiche(root, PR.store.get('agents', agent.id) || agent, mois);
    $('#editAgent', root).addEventListener('click', () => formAgent(agent, refresh));
    $$('[data-jour]', root).forEach(b => b.addEventListener('click', () => formCode(agent, b.dataset.jour, refresh)));
    const del = $('#delAgent', root);
    if (del) del.addEventListener('click', () => {
      if (confirmer(`Supprimer définitivement l'agent ${A.nomAgent(agent)} ?`)) {
        PR.store.remove('agents', agent.id); toast('Agent supprimé'); location.hash = '#/agents';
      }
    });
  }

  function calendrierAgent(db, agent, mois, today) {
    const first = parseISO(mois + '-01');
    const offset = (first.getDay() + 6) % 7;
    const n = A.joursDuMois(mois);
    const seancesJour = {};
    db.seances.filter(s => (s.agentIds || []).includes(agent.id) && s.date && s.date.startsWith(mois))
      .forEach(s => { (seancesJour[s.date] = seancesJour[s.date] || []).push(s); });
    let html = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<div class="dow">${d}</div>`).join('');
    for (let i = 0; i < offset; i++) html += '<div></div>';
    for (let d = 1; d <= n; d++) {
      const iso = mois + '-' + String(d).padStart(2, '0');
      const code = A.codeAgent(db.planning, agent.id, iso);
      const cat = A.categorieCode(code, db.codes);
      const se = seancesJour[iso];
      html += `<button type="button" class="day-code code-${cat}${iso === today ? ' today' : ''}${se ? ' has-seance' : ''}" data-jour="${iso}"
        title="${esc(fmt.court.format(parseISO(iso)) + ' : ' + A.libelleCode(code, db.codes) + (se ? ' · séance ' + se.map(s => heure(s.heure)).join(', ') : ''))}">
        <span class="n">${d}</span><span class="c">${esc(code || '·')}</span></button>`;
    }
    return html;
  }

  // ===================================================================== PLANNING MENSUEL
  function renderPlanning(root, moisParam) {
    const db = PR.store.snapshot();
    const today = isoDate(new Date());
    const mois = /^\d{4}-(0[1-9]|1[0-2])$/.test(moisParam || '') ? moisParam : today.slice(0, 7);
    const n = A.joursDuMois(mois);
    const cols = db.equipes.map(e => ({ equipe: e, agents: db.agents.filter(a => a.equipeId === e.id && a.actif !== false) }));
    const sansEq = db.agents.filter(a => a.actif !== false && !db.equipes.some(e => e.id === a.equipeId));
    if (sansEq.length) cols.push({ equipe: { id: '', libelle: 'Sans équipe' }, agents: sansEq });
    const equipes = PR.stats.indexBy(db.equipes);
    const seancesJour = {};
    db.seances.filter(s => s.date && s.date.startsWith(mois) && s.statut !== 'annule')
      .forEach(s => { (seancesJour[s.date] = seancesJour[s.date] || []).push(s); });
    const horsPlanning = !db.planning.some(m => m.id === mois);

    let rows = '';
    for (let d = 1; d <= n; d++) {
      const iso = mois + '-' + String(d).padStart(2, '0');
      const dt = parseISO(iso);
      const we = dt.getDay() === 0 || dt.getDay() === 6;
      const se = (seancesJour[iso] || []).sort((a, b) => (a.heure || '').localeCompare(b.heure || ''));
      rows += `<tr class="${we ? 'we' : ''}${iso === today ? ' today' : ''}${dt.getDay() === 1 ? ' lundi' : ''}">
        <th scope="row" class="pl-jour">${esc(dt.toLocaleDateString('fr-FR', { weekday: 'short' }))} <b>${d}</b></th>
        ${cols.map(c => c.agents.map(a => {
          const code = A.codeAgent(db.planning, a.id, iso);
          const affecte = se.some(s => (s.agentIds || []).includes(a.id));
          return `<td class="pl-cell code-${A.categorieCode(code, db.codes)}${affecte ? ' affecte' : ''}"><button type="button" data-agent="${esc(a.id)}" data-jour="${iso}" title="${esc(A.nomAgent(a) + ' · ' + A.libelleCode(code, db.codes))}">${esc(code)}</button></td>`;
        }).join('') + '<td class="pl-sep"></td>').join('')}
        <td class="pl-seances">${se.map(s => {
          const l = libelleSeance(s, db);
          const al = A.alertesSeance(s, db).some(a => a.niveau === 'erreur');
          return `<a href="#/agents?vue=affectations&seance=${encodeURIComponent(s.id)}" class="pl-seance${al ? ' warn' : ''}">${al ? '⚠ ' : ''}${esc(heure(s.heure))} ${esc(l.ecole ? l.ecole.nom : '')} <span class="muted">${esc(equipes[s.equipeId] ? equipes[s.equipeId].libelle : '')}</span></a>`;
        }).join('')}</td>
      </tr>`;
    }
    const categoriesUtilisees = Object.keys(A.CATEGORIES).filter(k => k !== 'inconnu');

    root.innerHTML = `
      <div class="page-head">
        <div><h1>Planning de service</h1><p>${esc(moisLibelle(mois))}${horsPlanning ? ' · <strong>mois absent du planning importé</strong>' : ''}</p></div>
        <div class="head-actions">
          <a class="btn" href="#/agents?vue=planning&mois=${decalerMois(mois, -1)}" aria-label="Mois précédent">‹</a>
          <a class="btn" href="#/agents?vue=planning&mois=${today.slice(0, 7)}">Ce mois-ci</a>
          <a class="btn" href="#/agents?vue=planning&mois=${decalerMois(mois, 1)}" aria-label="Mois suivant">›</a>
          <button class="btn" id="imprimer">Imprimer</button>
        </div>
      </div>
      ${onglets('planning')}
      <div class="legende">${categoriesUtilisees.map(k => `<span class="code code-${k}">${esc(A.CATEGORIES[k].libelle)}</span>`).join('')}<span class="code affecte-leg">Affecté à une séance</span></div>
      <div class="card planning-wrap">
        <table class="planning">
          <thead>
            <tr><td></td>${cols.map(c => `<th colspan="${c.agents.length}" class="pl-groupe">${esc(c.equipe.libelle)}${c.equipe.groupe ? ' · ' + esc(c.equipe.groupe) : ''}</th><td class="pl-sep"></td>`).join('')}<th>Séances</th></tr>
            <tr><th>Jour</th>${cols.map(c => c.agents.map(a => `<th class="pl-agent"><a href="#/agents?id=${encodeURIComponent(a.id)}">${esc(a.nom)}</a></th>`).join('') + '<td class="pl-sep"></td>').join('')}<td></td></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="muted small">Cliquer sur une case pour changer le code. Cycle : semaine courte (mer., jeu., ven.) / semaine longue (mar., mer., sam., dim.) en alternance entre les groupes, lundi repos.</p>`;

    $('#imprimer', root).addEventListener('click', () => window.print());
    $$('.pl-cell button', root).forEach(b => b.addEventListener('click', () => {
      formCode(PR.store.get('agents', b.dataset.agent), b.dataset.jour, () => renderPlanning(root, mois));
    }));
  }

  // ===================================================================== AFFECTATIONS
  function renderAffectations(root, params) {
    const db = PR.store.snapshot();
    const today = isoDate(new Date());
    const f = { periode: params.get('periode') || 'avenir', equipe: params.get('equipe') || '', alertes: params.get('alertes') === '1' };
    const equipes = PR.stats.indexBy(db.equipes);
    const agents = PR.stats.indexBy(db.agents);
    const modules = PR.stats.indexBy(db.modules);
    let liste = db.seances.filter(s => s.date)
      .filter(s => f.periode === 'toutes' || (s.date >= today && s.statut !== 'annule'))
      .filter(s => !f.equipe || s.equipeId === f.equipe)
      .map(s => ({ s, alertes: A.alertesSeance(s, db) }))
      .filter(x => !f.alertes || x.alertes.some(a => a.niveau === 'erreur'))
      .sort((a, b) => (a.s.date + (a.s.heure || '')).localeCompare(b.s.date + (b.s.heure || '')));
    const sansDate = db.seances.filter(s => !s.date && s.statut !== 'annule').length;
    const q = o => '#/agents?vue=affectations&' + new URLSearchParams(Object.assign({ periode: f.periode, equipe: f.equipe, alertes: f.alertes ? '1' : '' }, o)).toString();

    root.innerHTML = `
      <div class="page-head">
        <div><h1>Affectations</h1><p>Agents placés sur chaque séance · contrôle avec le planning de service</p></div>
      </div>
      ${onglets('affectations')}
      <form class="filters card" id="fAff">
        <select name="periode" aria-label="Période"><option value="avenir"${f.periode === 'avenir' ? ' selected' : ''}>Séances à venir</option><option value="toutes"${f.periode === 'toutes' ? ' selected' : ''}>Toutes les séances</option></select>
        <select name="equipe" aria-label="Équipe"><option value="">Toutes les équipes</option>${db.equipes.map(e => `<option value="${esc(e.id)}"${f.equipe === e.id ? ' selected' : ''}>${esc(e.libelle)}</option>`).join('')}</select>
        <label class="check"><input type="checkbox" name="alertes"${f.alertes ? ' checked' : ''}> Avec alerte seulement</label>
      </form>
      <p class="count">${liste.length} séance${liste.length > 1 ? 's' : ''}${sansDate ? ` · ${sansDate} séance${sansDate > 1 ? 's' : ''} sans date (affectation possible une fois la date fixée)` : ''}</p>
      ${liste.length ? `<div class="card table-wrap"><table class="table">
        <thead><tr><th>Date</th><th>École · classe</th><th>Module</th><th>Équipe</th><th>Agents</th><th>Contrôle</th><th><span class="sr-only">Gestion</span></th></tr></thead>
        <tbody>${liste.map(({ s, alertes }) => {
          const l = libelleSeance(s, db);
          const err = alertes.filter(a => a.niveau === 'erreur');
          return `<tr id="seance-${esc(s.id)}"${params.get('seance') === s.id ? ' class="focus"' : ''}>
            <td data-label="Date"><b>${esc(fmt.court.format(parseISO(s.date)))}</b><div class="muted small">${esc(heure(s.heure))}</div></td>
            <td data-label="École">${l.ecole ? `<a href="#/ecoles?id=${encodeURIComponent(l.ecole.id)}">${esc(l.texte)}</a>` : esc(l.texte)}</td>
            <td data-label="Module"><span class="tag tag-${esc(s.actionId.toLowerCase())}">${esc(s.actionId)}</span> ${esc(modules[s.moduleId] ? modules[s.moduleId].abrege : '')}</td>
            <td data-label="Équipe">${equipes[s.equipeId] ? `<span class="tag tag-team">${esc(equipes[s.equipeId].libelle)}</span>` : '<span class="muted">—</span>'}</td>
            <td data-label="Agents"><div class="chips-agents">${(s.agentIds || []).map(id => {
              const code = A.codeAgent(db.planning, id, s.date);
              const ok = code && A.estDisponible(code, db.codes);
              return `<span class="chip-agent ${ok ? 'ok' : 'ko'}" title="${esc(A.libelleCode(code, db.codes))}">${esc(agents[id] ? agents[id].nom : id)}</span>`;
            }).join('') || '<span class="muted">aucun</span>'}</div></td>
            <td data-label="Contrôle">${err.length ? `<span class="alerte-txt">⚠ ${esc(err.map(a => a.texte).join(' · '))}</span>` : '<span class="ok-txt">✓ OK</span>'}</td>
            <td class="row-actions"><button class="btn btn-sm" data-affecter="${esc(s.id)}">Affecter</button></td>
          </tr>`;
        }).join('')}</tbody></table></div>` : '<div class="empty">Aucune séance ne correspond.</div>'}`;

    const form = $('#fAff', root);
    form.addEventListener('change', () => {
      const fd = new FormData(form);
      location.hash = q({ periode: fd.get('periode'), equipe: fd.get('equipe'), alertes: fd.get('alertes') === 'on' ? '1' : '' }).slice(1);
    });
    $$('[data-affecter]', root).forEach(b => b.addEventListener('click', () =>
      formAffectation(PR.store.get('seances', b.dataset.affecter), () => renderAffectations(root, params))));
    const focus = params.get('seance') && $('#seance-' + CSS.escape(params.get('seance')), root);
    if (focus) focus.scrollIntoView({ block: 'center' });
  }

  // ===================================================================== FORMULAIRES
  function formAffectation(seance, apres) {
    const db = PR.store.snapshot();
    const l = libelleSeance(seance, db);
    const html = `
      <p class="full muted">${esc(fmt.long.format(parseISO(seance.date)))} · ${esc(heure(seance.heure))} — ${esc(l.texte)}</p>
      <div class="field full"><label for="a-eq">Équipe responsable</label>
        <select id="a-eq" name="equipeId"><option value="">—</option>${db.equipes.map(e => `<option value="${esc(e.id)}"${seance.equipeId === e.id ? ' selected' : ''}>${esc(e.libelle)}</option>`).join('')}</select></div>
      ${choixAgentsHTML(db, seance.date, seance.agentIds)}
      <small class="err full" data-err="agents"></small>`;
    formDialog({
      titre: 'Affecter des agents',
      html,
      valider(fd) {
        const ids = fd.getAll('agent');
        const item = Object.assign({}, seance, { agentIds: ids, equipeId: fd.get('equipeId') || null });
        PR.store.upsert('seances', item);
        const err = A.alertesSeance(item, PR.store.snapshot()).filter(a => a.niveau === 'erreur');
        toast(err.length ? '⚠ Affectation enregistrée avec ' + err.length + ' alerte' + (err.length > 1 ? 's' : '') : 'Affectation enregistrée');
        apres();
        return { ok: true };
      }
    });
  }

  /**
   * Choix des agents pour une date (onglet Affectations et formulaire de séance) :
   * agents regroupés par équipe, code planning du jour, agents indisponibles grisés.
   */
  function choixAgentsHTML(db, date, agentIds) {
    const dispo = A.disponibilites(db, date);
    const choisis = new Set(agentIds || []);
    const parEquipe = db.equipes.map(e => ({ e, liste: dispo.filter(d => d.agent.equipeId === e.id) }))
      .concat([{ e: { id: '', libelle: 'Sans équipe' }, liste: dispo.filter(d => !db.equipes.some(e => e.id === d.agent.equipeId)) }])
      .filter(g => g.liste.length);
    return parEquipe.map(g => `<fieldset class="field full"><legend>${esc(g.e.libelle)}</legend>
        <div class="choix-agents">${g.liste.map(d => `<label class="choix-agent${d.disponible ? '' : ' indispo'}">
          <input type="checkbox" name="agent" value="${esc(d.agent.id)}"${choisis.has(d.agent.id) ? ' checked' : ''}>
          <span class="nom">${esc(A.nomAgent(d.agent))}</span>${badgeCode(d.code, db.codes)}
        </label>`).join('')}</div></fieldset>`).join('') +
      '<p class="full muted small">Les agents grisés ne sont pas en service ce jour-là selon le planning. Leur affectation reste possible mais sera signalée.</p>';
  }

  function formCode(agent, iso, apres) {
    const db = PR.store.snapshot();
    const actuel = A.codeAgent(db.planning, agent.id, iso);
    const ABS = PR.protection.NEUTRE, sansAbsence = !db.codes.some(c => c.id === ABS.id), codes = sansAbsence ? db.codes.concat(ABS) : db.codes; // toujours proposée, même avec d'anciennes données
    const connu = codes.some(c => c.id === actuel);
    const cats = Object.keys(A.CATEGORIES).filter(k => codes.some(c => c.categorie === k));
    const html = `
      <p class="full muted">${esc(A.nomAgent(agent))} · ${esc(fmt.long.format(parseISO(iso)))}</p>
      <div class="field"><label for="c-code">Code</label>
        <select id="c-code" name="code"><option value="">— Autre (saisie libre) —</option>
          ${cats.map(k => `<optgroup label="${esc(A.CATEGORIES[k].libelle)}">${codes.filter(c => c.categorie === k).map(c => `<option value="${esc(c.id)}"${c.id === actuel ? ' selected' : ''}>${esc(c.id)} — ${esc(c.libelle)}</option>`).join('')}</optgroup>`).join('')}
        </select></div>
      <div class="field"><label for="c-libre">Ou horaire / code libre</label>
        <input id="c-libre" name="libre" placeholder="ex. 13h/18h, HS 7h/13h" value="${connu ? '' : esc(actuel)}"><small class="err" data-err="libre"></small></div>
      <div class="field"><label for="c-fin">Jusqu'au <span class="muted small">(si l'absence dure)</span></label>
        <input id="c-fin" name="fin" type="date" min="${esc(iso)}"><small class="err" data-err="fin"></small></div>
      <p class="full muted small">Avec une date de fin, ses jours de repos ne changent pas.</p>`;
    formDialog({
      titre: 'Modifier le planning',
      html,
      valider(fd) {
        const code = String(fd.get('libre') || '').trim() || fd.get('code');
        if (!code) return { ok: false, erreurs: { libre: 'Choisir un code ou saisir un horaire.' } };
        const fin = String(fd.get('fin') || '') || iso;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(fin) || fin < iso) return { ok: false, erreurs: { fin: 'Le dernier jour vient après le premier.' } };
        if ((Date.parse(fin) - Date.parse(iso)) / 864e5 > 366) return { ok: false, erreurs: { fin: 'Un an au plus en une fois.' } };
        if (sansAbsence && (code === ABS.id || code.startsWith(ABS.id + ' '))) PR.store.upsert('codes', Object.assign({}, ABS));
        const r = A.definirPeriode(PR.store.snapshot(), agent.id, iso, fin, code);
        if (!r.jours) return { ok: false, erreurs: { fin: 'Aucun jour travaillé entre ces deux dates.' } };
        r.mois.forEach(m => PR.store.upsert('planning', m));
        const apresSaisie = PR.store.snapshot(), touchees = apresSaisie.seances.filter(s => s.date >= iso && s.date <= fin && A.alertesSeance(s, apresSaisie).some(a => a.agentId === agent.id && a.niveau === 'erreur')).length;
        toast('Planning mis à jour' + (fin > iso ? ' : ' + PR.ui.pluriel(r.jours, 'jour') : '') + (touchees ? ' · ' + PR.ui.pluriel(touchees, 'séance') + ' à réaffecter' : ''));
        apres();
        return { ok: true };
      }
    });
  }

  function formAgent(agent, apres) {
    const db = PR.store.snapshot();
    const a = agent || { nom: '', prenom: '', grade: '', matricule: '', telephone: '', equipeId: db.equipes[0] ? db.equipes[0].id : '', notes: '', actif: true };
    const html = `
      <div class="field"><label for="g-nom">Nom <span class="req">*</span></label><input id="g-nom" name="nom" autocomplete="off" value="${esc(a.nom)}"><small class="err" data-err="nom"></small></div>
      <div class="field"><label for="g-prenom">Prénom</label><input id="g-prenom" name="prenom" autocomplete="off" value="${esc(a.prenom)}"></div>
      <div class="field"><label for="g-grade">Grade</label><input id="g-grade" name="grade" list="grades" value="${esc(a.grade)}">
        <datalist id="grades"><option value="Gardien-brigadier"><option value="Brigadier-chef principal"><option value="Chef de service"><option value="ASVP"></datalist></div>
      <div class="field"><label for="g-mat">Matricule</label><input id="g-mat" name="matricule" value="${esc(a.matricule)}"></div>
      <div class="field"><label for="g-eq">Équipe</label><select id="g-eq" name="equipeId"><option value="">Aucune</option>${db.equipes.map(e => `<option value="${esc(e.id)}"${a.equipeId === e.id ? ' selected' : ''}>${esc(e.libelle)} (${esc(e.groupe)})</option>`).join('')}</select><small class="err" data-err="equipeId"></small></div>
      <div class="field"><label for="g-tel">Téléphone</label><input id="g-tel" name="telephone" type="tel" value="${esc(a.telephone)}"><small class="err" data-err="telephone"></small></div>
      <div class="field full"><label for="g-notes">Notes</label><textarea id="g-notes" name="notes" rows="2">${esc(a.notes)}</textarea></div>
      <label class="check full"><input type="checkbox" name="actif"${a.actif !== false ? ' checked' : ''}> Agent actif (décocher en cas de départ : l'historique des séances est conservé)</label>`;
    formDialog({
      titre: agent ? 'Modifier l\'agent' : 'Nouvel agent',
      html,
      valider(fd) {
        const id = agent ? agent.id : 'A-' + PR.referentiel.sansAccent(fd.get('nom')).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
        const res = A.validerAgent({
          id, nom: fd.get('nom'), prenom: fd.get('prenom'), grade: fd.get('grade'), matricule: fd.get('matricule'),
          equipeId: fd.get('equipeId'), telephone: fd.get('telephone'), notes: fd.get('notes'), actif: fd.get('actif') === 'on'
        }, PR.store.snapshot());
        if (!res.ok) return res;
        if (!agent && PR.store.get('agents', id)) return { ok: false, erreurs: { nom: 'Identifiant déjà utilisé.' } };
        PR.store.upsert('agents', Object.assign({}, agent || {}, res.valeur));
        toast(agent ? 'Agent modifié' : 'Agent ajouté');
        if (!agent) location.hash = '#/agents?id=' + encodeURIComponent(id); else apres();
        return res;
      }
    });
  }

  PR.modules = PR.modules || {};
  PR.modules.agents = { render, choixAgentsHTML, badgeCode };
})(window.PR = window.PR || {});
