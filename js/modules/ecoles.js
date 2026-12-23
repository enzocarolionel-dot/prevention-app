/*
 * Module Écoles & classes (v0.2)
 * - Liste des écoles (annuaire officiel) avec filtres
 * - Fiche école : coordonnées, classes, séances
 * - Ajout / modification / suppression contrôlée des classes et des écoles
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, parseISO, fmt, heure, toast, telLink, mailLink, formDialog, confirmer } = PR.ui;
  const R = PR.referentiel;

  // Filtres conservés pendant la navigation
  const filtres = { q: '', type: '', statut: '', secteur: '', ep: '', inscrites: false };

  const badgeType = e => `<span class="badge badge-${esc(e.type)}">${esc(R.TYPES[e.type] || e.type)}</span>`;
  const badgeStatut = e => e.statut === 'prive' ? '<span class="badge badge-prive">Privé</span>' : '';
  const badgeEP = e => e.educationPrioritaire ? `<span class="badge badge-ep">${esc(e.educationPrioritaire)}</span>` : '';
  const badgeInactif = e => e.actif === false ? '<span class="badge badge-off">Désactivée</span>' : '';

  function render(root, params) {
    if (params.get('inscrites') === '1') filtres.inscrites = true;
    const id = params.get('id');
    if (id) {
      const ecole = PR.store.get('ecoles', id);
      if (ecole) return renderFiche(root, ecole);
      toast('École introuvable');
    }
    renderListe(root);
  }

  // ===================================================================== LISTE
  function renderListe(root) {
    const db = PR.store.snapshot();
    const synth = R.syntheseEcoles(db);
    const secteurs = Array.from(new Set(db.ecoles.map(e => e.secteur).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'fr'));
    const nbInscrites = db.ecoles.filter(e => synth[e.id] && synth[e.id].classes > 0).length;
    const nbMat = db.ecoles.filter(e => e.type === 'maternelle').length;

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>Écoles & classes</h1>
          <p>${db.ecoles.length} écoles ${esc(R.service(db).a)} (dont ${nbMat} maternelles) · ${nbInscrites} inscrites en ${esc(db.annee)} · ${db.classes.length} classes</p>
        </div>
        <button class="btn btn-primary" id="addEcole">+ Ajouter une école</button>
      </div>

      <form class="filters card" id="filtres" role="search">
        <input type="search" name="q" placeholder="Rechercher une école, un secteur, une adresse…" value="${esc(filtres.q)}" aria-label="Rechercher">
        <select name="type" aria-label="Type d'école">
          <option value="">Tous les types</option>
          ${Object.entries(R.TYPES).map(([k, v]) => `<option value="${k}"${filtres.type === k ? ' selected' : ''}>${esc(v)}s</option>`).join('')}
        </select>
        <select name="statut" aria-label="Statut">
          <option value="">Public et privé</option>
          <option value="public"${filtres.statut === 'public' ? ' selected' : ''}>Public</option>
          <option value="prive"${filtres.statut === 'prive' ? ' selected' : ''}>Privé</option>
        </select>
        <select name="secteur" aria-label="Secteur">
          <option value="">Tous les secteurs</option>
          ${secteurs.map(s => `<option${filtres.secteur === s ? ' selected' : ''}>${esc(s)}</option>`).join('')}
        </select>
        <select name="ep" aria-label="Éducation prioritaire">
          <option value="">REP / hors REP</option>
          <option value="oui"${filtres.ep === 'oui' ? ' selected' : ''}>REP / REP+</option>
          <option value="non"${filtres.ep === 'non' ? ' selected' : ''}>Hors REP</option>
        </select>
        <label class="check"><input type="checkbox" name="inscrites"${filtres.inscrites ? ' checked' : ''}> Inscrites ${esc(db.annee)}</label>
        <button type="button" class="btn" id="resetFiltres">Effacer</button>
      </form>

      <div id="resultat"></div>`;

    const form = $('#filtres', root);
    const maj = () => {
      const fd = new FormData(form);
      Object.assign(filtres, { q: fd.get('q') || '', type: fd.get('type') || '', statut: fd.get('statut') || '', secteur: fd.get('secteur') || '', ep: fd.get('ep') || '', inscrites: fd.get('inscrites') === 'on' });
      dessinerResultat($('#resultat', root), db, synth);
    };
    form.addEventListener('input', maj);
    form.addEventListener('submit', e => e.preventDefault());
    $('#resetFiltres', root).addEventListener('click', () => {
      Object.assign(filtres, { q: '', type: '', statut: '', secteur: '', ep: '', inscrites: false });
      if (location.hash !== '#/ecoles') location.hash = '#/ecoles'; else renderListe(root);
    });
    $('#addEcole', root).addEventListener('click', () => formEcole(null, () => renderListe(root)));
    dessinerResultat($('#resultat', root), db, synth);
  }

  function dessinerResultat(el, db, synth) {
    const liste = R.filtrerEcoles(db.ecoles, filtres, synth)
      .sort((a, b) => (synth[b.id].classes > 0) - (synth[a.id].classes > 0) || a.nom.localeCompare(b.nom, 'fr') || a.type.localeCompare(b.type));
    if (!liste.length) { el.innerHTML = '<div class="empty">Aucune école ne correspond aux filtres.</div>'; return; }
    el.innerHTML = `<p class="count">${liste.length} école${liste.length > 1 ? 's' : ''}</p>
      <div class="ecoles-grid">${liste.map(e => {
        const s = synth[e.id];
        const actions = Array.from(s.actions).sort().map(a => `<span class="tag tag-${esc(a.toLowerCase())}">${esc(a)}</span>`).join(' ');
        return `<a class="card ecole-card${s.classes ? ' inscrite' : ''}${e.actif === false ? ' inactive' : ''}" href="#/ecoles?id=${encodeURIComponent(e.id)}">
          <div class="ecole-card-head">
            <div class="ecole-nom">${esc(e.nom)}</div>
            <div class="badges">${badgeType(e)}${badgeStatut(e)}${badgeEP(e)}${badgeInactif(e)}</div>
          </div>
          <div class="ecole-adresse">${esc(e.adresse)}${e.secteur ? ' · <strong>' + esc(e.secteur) + '</strong>' : ''}</div>
          <div class="ecole-stats">
            ${s.classes
              ? `<span><b>${s.classes}</b> classe${s.classes > 1 ? 's' : ''}</span><span><b>${s.eleves}</b> élèves</span><span><b>${s.seances}</b> séance${s.seances > 1 ? 's' : ''}</span><span class="actions">${actions}</span>`
              : '<span class="muted">Aucune classe inscrite</span>'}
          </div>
        </a>`;
      }).join('')}</div>`;
  }

  // ===================================================================== FICHE
  function renderFiche(root, ecole) {
    const db = PR.store.snapshot();
    const classes = db.classes.filter(c => c.ecoleId === ecole.id)
      .sort((a, b) => R.NIVEAUX.indexOf(R.niveauxDe(a)[0]) - R.NIVEAUX.indexOf(R.niveauxDe(b)[0]) || a.enseignant.nom.localeCompare(b.enseignant.nom, 'fr'));
    const ids = new Set(classes.map(c => c.id));
    const seances = db.seances.filter(s => s.classeIds.some(id => ids.has(id)))
      .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
    const modules = PR.stats.indexBy(db.modules);
    const equipes = PR.stats.indexBy(db.equipes);
    const agentsById = PR.stats.indexBy(db.agents);
    const statuts = PR.stats.indexBy(db.statuts);
    const classesById = PR.stats.indexBy(db.classes);
    const eleves = classes.reduce((n, c) => n + (Number(c.eleves) || 0), 0);
    const realisees = seances.filter(s => s.statut === 'realise').length;

    const actionsDeClasse = id => Array.from(new Set(seances.filter(s => s.classeIds.includes(id)).map(s => s.actionId))).sort();

    root.innerHTML = `
      <a class="back" href="#/ecoles">← Toutes les écoles</a>
      <div class="page-head">
        <div>
          <h1>École ${esc(ecole.nom)}</h1>
          <div class="badges">${badgeType(ecole)}${badgeStatut(ecole)}${badgeEP(ecole)}${badgeInactif(ecole)}</div>
        </div>
        <div class="head-actions">
          <button class="btn" id="editEcole">Modifier l'école</button>
          <button class="btn btn-primary" id="addClasse">+ Ajouter une classe</button>
          ${classes.length ? `<a class="btn" id="addSeance" href="#/seances?nouveau=1&ecole=${encodeURIComponent(ecole.id)}&retour=${encodeURIComponent('#/ecoles?id=' + ecole.id)}">+ Programmer une séance</a>` : ''}
        </div>
      </div>

      <section class="grid two-cols">
        <div class="card">
          <h2>Coordonnées</h2>
          <dl class="fiche">
            <dt>Adresse</dt><dd>${esc(ecole.adresse) || '<span class="muted">—</span>'}${ecole.codePostal ? '<br>' + esc(ecole.codePostal + ' ' + R.service(PR.store.snapshot()).ville) : ''}</dd>
            <dt>Secteur</dt><dd>${esc(ecole.secteur) || '<span class="muted">à compléter</span>'}</dd>
            <dt>Téléphone</dt><dd>${telLink(ecole.telephone)}</dd>
            <dt>E-mail</dt><dd>${mailLink(ecole.email)}</dd>
            <dt>Direction</dt><dd>${esc(ecole.directeur) || '<span class="muted">à compléter</span>'}</dd>
            <dt>Code UAI</dt><dd>${esc(ecole.uai) || '<span class="muted">—</span>'}</dd>
            ${ecole.notes ? `<dt>Notes</dt><dd class="pre">${esc(ecole.notes)}</dd>` : ''}
          </dl>
          <p class="source">${ecole.source === 'annuaire' ? 'Source : annuaire de l\'Éducation nationale' : 'École ajoutée manuellement'}</p>
        </div>
        <div class="card">
          <h2>Année ${esc(db.annee)}</h2>
          <div class="mini-kpis">
            <div><b>${classes.length}</b><span>classe${classes.length > 1 ? 's' : ''}</span></div>
            <div><b>${eleves}</b><span>élèves</span></div>
            <div><b>${seances.length}</b><span>séance${seances.length > 1 ? 's' : ''}</span></div>
            <div><b>${realisees}</b><span>réalisée${realisees > 1 ? 's' : ''}</span></div>
          </div>
          ${seances.length ? `<ul class="list compact">${seances.map(s => {
            const cl = s.classeIds.map(id => classesById[id]).filter(Boolean);
            return `<li class="seance-line">
              <span class="sl-date"><a href="#/seances?id=${encodeURIComponent(s.id)}&retour=${encodeURIComponent('#/ecoles?id=' + ecole.id)}" title="Ouvrir la séance ${esc(s.id)}">${s.date ? esc(fmt.court.format(parseISO(s.date))) + ' · ' + esc(heure(s.heure)) : 'Date à fixer'}</a></span>
              <span class="sl-mod"><span class="tag tag-${esc(s.actionId.toLowerCase())}">${esc(s.actionId)}</span> ${esc(modules[s.moduleId] ? modules[s.moduleId].libelle : '')}</span>
              <span class="sl-cl">${esc(cl.map(c => c.niveau + ' ' + c.enseignant.nom).join(' + '))}${(s.agentIds || []).length ? `<br><span class="muted">${esc(s.agentIds.map(id => agentsById[id] ? agentsById[id].nom : id).join(', '))}</span>` : ''}</span>
              <span class="sl-st">${equipes[s.equipeId] ? `<span class="tag tag-team">${esc(equipes[s.equipeId].libelle)}</span> ` : ''}<span class="statut statut-${esc(s.statut)}">${esc(statuts[s.statut] ? statuts[s.statut].libelle : s.statut)}</span></span>
            </li>`;
          }).join('')}</ul>` : '<div class="empty">Aucune séance programmée.</div>'}
        </div>
      </section>

      <section class="card mt">
        <h2>Classes <span class="muted small">${classes.length}</span></h2>
        ${classes.length ? `<div class="table-wrap"><table class="table">
          <thead><tr><th>Niveau</th><th>Enseignant(e)</th><th>Téléphone</th><th>E-mail</th><th class="num">Élèves</th><th>Actions</th><th><span class="sr-only">Gestion</span></th></tr></thead>
          <tbody>${classes.map(c => `<tr>
            <td data-label="Niveau"><b>${esc(c.niveau)}</b>${c.aConfirmer ? ' <span class="badge badge-ep" title="Classe reprise de l\'année précédente : vérifier puis enregistrer">À confirmer</span>' : ''}</td>
            <td data-label="Enseignant(e)">${esc(c.enseignant.civilite)} ${esc(c.enseignant.nom)} ${esc(c.enseignant.prenom)}</td>
            <td data-label="Téléphone">${telLink(c.enseignant.telephone)}</td>
            <td data-label="E-mail" class="ellipsis">${mailLink(c.enseignant.email)}</td>
            <td data-label="Élèves" class="num">${esc(c.eleves)}</td>
            <td data-label="Actions">${actionsDeClasse(c.id).map(a => `<span class="tag tag-${esc(a.toLowerCase())}">${esc(a)}</span>`).join(' ') || '<span class="muted">—</span>'}</td>
            <td class="row-actions"><button class="btn btn-sm" data-edit="${esc(c.id)}">Modifier</button> <button class="btn btn-sm btn-danger-ghost" data-del="${esc(c.id)}" aria-label="Supprimer la classe ${esc(c.niveau)} ${esc(c.enseignant.nom)}">Supprimer</button></td>
          </tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="4">Total</td><td class="num">${eleves}</td><td colspan="2"></td></tr></tfoot>
        </table></div>` : '<div class="empty">Aucune classe enregistrée pour cette école.</div>'}
      </section>
      ${PR.referentiel.peutSupprimerEcole(ecole, PR.annees.toutes(db, 'classes')).ok ? '<p class="danger-zone"><button class="btn btn-danger-ghost" id="delEcole">Supprimer cette école</button></p>' : ''}`;

    const refresh = () => renderFiche(root, PR.store.get('ecoles', ecole.id) || ecole);
    $('#editEcole', root).addEventListener('click', () => formEcole(ecole, refresh));
    $('#addClasse', root).addEventListener('click', () => formClasse(ecole, null, refresh));
    $$('[data-edit]', root).forEach(b => b.addEventListener('click', () => formClasse(ecole, PR.store.get('classes', b.dataset.edit), refresh)));
    $$('[data-del]', root).forEach(b => b.addEventListener('click', () => supprimerClasse(b.dataset.del, refresh)));
    const del = $('#delEcole', root);
    if (del) del.addEventListener('click', () => {
      if (confirmer(`Supprimer définitivement l'école « ${ecole.nom} » ?`)) {
        PR.store.remove('ecoles', ecole.id); toast('École supprimée'); location.hash = '#/ecoles';
      }
    });
  }

  function supprimerClasse(id, refresh) {
    const c = PR.store.get('classes', id);
    if (!c) return;
    const liees = R.seancesDeClasse(id, PR.store.all('seances'));
    if (liees.length) {
      toast(`Impossible : ${liees.length} séance${liees.length > 1 ? 's' : ''} liée${liees.length > 1 ? 's' : ''} à cette classe. Annulez ou réaffectez d'abord.`);
      return;
    }
    if (confirmer(`Supprimer la classe ${c.niveau} de ${c.enseignant.civilite} ${c.enseignant.nom} ?`)) {
      PR.store.remove('classes', id); toast('Classe supprimée'); refresh();
    }
  }

  // ===================================================================== FORMULAIRES
  function niveauxPour(ecole) {
    if (ecole.type === 'maternelle') return R.NIVEAUX_MATERNELLE;
    if (ecole.type === 'elementaire') return R.NIVEAUX.filter(n => !R.NIVEAUX_MATERNELLE.includes(n));
    return R.NIVEAUX;
  }

  function formClasse(ecole, classe, apres) {
    const c = classe || { niveau: '', eleves: '', enseignant: { civilite: 'Mme', nom: '', prenom: '', telephone: '', email: '' } };
    const choisis = new Set(R.niveauxDe(c));
    const html = `
      <fieldset class="field full"><legend>Niveau(x) <span class="req">*</span></legend>
        <div class="chips">${niveauxPour(ecole).map(n => `<label class="chip"><input type="checkbox" name="niveau" value="${n}"${choisis.has(n) ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>
        <small class="err" data-err="niveau"></small>
      </fieldset>
      <div class="field"><label for="f-eleves">Effectif <span class="req">*</span></label>
        <input id="f-eleves" name="eleves" type="number" min="1" max="40" inputmode="numeric" value="${esc(c.eleves)}"><small class="err" data-err="eleves"></small></div>
      <div class="field"><label for="f-civ">Civilité</label>
        <select id="f-civ" name="civilite"><option${c.enseignant.civilite === 'Mme' ? ' selected' : ''}>Mme</option><option${c.enseignant.civilite === 'M.' ? ' selected' : ''}>M.</option></select></div>
      <div class="field"><label for="f-nom">Nom de l'enseignant(e) <span class="req">*</span></label>
        <input id="f-nom" name="nom" autocomplete="off" value="${esc(c.enseignant.nom)}"><small class="err" data-err="nom"></small></div>
      <div class="field"><label for="f-prenom">Prénom</label>
        <input id="f-prenom" name="prenom" autocomplete="off" value="${esc(c.enseignant.prenom)}"></div>
      <div class="field"><label for="f-tel">Téléphone</label>
        <input id="f-tel" name="telephone" type="tel" inputmode="tel" value="${esc(c.enseignant.telephone)}"><small class="err" data-err="telephone"></small></div>
      <div class="field"><label for="f-mail">E-mail</label>
        <input id="f-mail" name="email" type="email" value="${esc(c.enseignant.email)}"><small class="err" data-err="email"></small></div>`;

    formDialog({
      titre: (classe ? 'Modifier la classe' : 'Nouvelle classe') + ' — ' + ecole.nom,
      html,
      valider(fd) {
        const res = R.validerClasse({
          niveau: fd.getAll('niveau'),
          eleves: fd.get('eleves'),
          enseignant: { civilite: fd.get('civilite'), nom: fd.get('nom'), prenom: fd.get('prenom'), telephone: fd.get('telephone'), email: fd.get('email') }
        }, ecole);
        if (!res.ok) return res;
        const item = Object.assign({}, classe || {}, res.valeur, {
          id: classe ? classe.id : R.nouvelId('C', PR.annees.toutes(PR.store.snapshot(), 'classes')),
          ecoleId: ecole.id,
          annee: classe ? classe.annee : PR.store.snapshot().annee
        });
        delete item.aConfirmer; // une classe enregistrée est vérifiée
        PR.store.upsert('classes', item);
        toast(classe ? 'Classe modifiée' : 'Classe ajoutée');
        apres();
        return res;
      }
    });
  }

  function formEcole(ecole, apres) {
    const e = ecole || { nom: '', type: 'elementaire', statut: 'public', secteur: '', adresse: '', codePostal: '13200', telephone: '', email: '', directeur: '', notes: '', actif: true };
    const secteurs = Array.from(new Set(PR.store.all('ecoles').map(x => x.secteur).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'fr'));
    const html = `
      <div class="field full"><label for="e-nom">Nom usuel <span class="req">*</span></label>
        <input id="e-nom" name="nom" value="${esc(e.nom)}"><small class="err" data-err="nom"></small></div>
      <div class="field"><label for="e-type">Type</label>
        <select id="e-type" name="type">${Object.entries(R.TYPES).map(([k, v]) => `<option value="${k}"${e.type === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select><small class="err" data-err="type"></small></div>
      <div class="field"><label for="e-statut">Statut</label>
        <select id="e-statut" name="statut"><option value="public"${e.statut !== 'prive' ? ' selected' : ''}>Public</option><option value="prive"${e.statut === 'prive' ? ' selected' : ''}>Privé</option></select></div>
      <div class="field full"><label for="e-adr">Adresse</label><input id="e-adr" name="adresse" value="${esc(e.adresse)}"></div>
      <div class="field"><label for="e-cp">Code postal</label><input id="e-cp" name="codePostal" inputmode="numeric" value="${esc(e.codePostal)}"><small class="err" data-err="codePostal"></small></div>
      <div class="field"><label for="e-sect">Secteur / quartier</label><input id="e-sect" name="secteur" list="secteurs" value="${esc(e.secteur)}">
        <datalist id="secteurs">${secteurs.map(s => `<option value="${esc(s)}">`).join('')}</datalist></div>
      <div class="field"><label for="e-tel">Téléphone</label><input id="e-tel" name="telephone" type="tel" value="${esc(e.telephone)}"><small class="err" data-err="telephone"></small></div>
      <div class="field"><label for="e-mail">E-mail</label><input id="e-mail" name="email" type="email" value="${esc(e.email)}"><small class="err" data-err="email"></small></div>
      <div class="field full"><label for="e-dir">Direction (nom du directeur / de la directrice)</label><input id="e-dir" name="directeur" value="${esc(e.directeur)}"></div>
      <div class="field full"><label for="e-notes">Notes (accès, stationnement, contact…)</label><textarea id="e-notes" name="notes" rows="3">${esc(e.notes)}</textarea></div>
      <label class="check full"><input type="checkbox" name="actif"${e.actif !== false ? ' checked' : ''}> École active (décocher si fermée)</label>
      ${ecole && ecole.uai ? `<p class="muted small full">Code UAI ${esc(ecole.uai)} · issu de l'annuaire officiel</p>` : ''}`;

    formDialog({
      titre: ecole ? 'Modifier l\'école' : 'Nouvelle école',
      html,
      valider(fd) {
        const res = R.validerEcole({
          nom: fd.get('nom'), type: fd.get('type'), statut: fd.get('statut'), adresse: fd.get('adresse'), codePostal: fd.get('codePostal'),
          secteur: fd.get('secteur'), telephone: fd.get('telephone'), email: fd.get('email'), directeur: fd.get('directeur'),
          notes: fd.get('notes'), actif: fd.get('actif') === 'on'
        }, ecole ? PR.store.all('classes').filter(c => c.ecoleId === ecole.id) : []);
        if (!res.ok) return res;
        const item = Object.assign({}, ecole || { source: 'manuel', uai: '' }, res.valeur, {
          id: ecole ? ecole.id : R.nouvelId('M', PR.store.all('ecoles'))
        });
        PR.store.upsert('ecoles', item);
        toast(ecole ? 'École modifiée' : 'École ajoutée');
        if (!ecole) location.hash = '#/ecoles?id=' + encodeURIComponent(item.id); else apres();
        return res;
      }
    });
  }

  PR.modules = PR.modules || {};
  PR.modules.ecoles = { render };
})(window.PR = window.PR || {});
