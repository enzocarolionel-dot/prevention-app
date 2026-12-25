/*
 * Module Accueil — tableau de bord (indicateurs, prochaines séances, mini-calendrier).
 */
(function (PR) {
  'use strict';
  const { $, esc, isoDate, parseISO, fmt, heure, pluriel } = PR.ui;

  /** Liste des prochaines séances : les premières, ou toutes jusqu'à la dernière. Le choix est retenu sur cet appareil, comme le thème. */
  const COURTE = 6, CLE_LISTE = PR.serviceData.cle + '-accueil-liste';
  let complete = null;
  const listeComplete = () => (complete === null ? (complete = localStorage.getItem(CLE_LISTE) === 'complete') : complete);
  function choisirListe(v) { complete = v; try { localStorage.setItem(CLE_LISTE, v ? 'complete' : 'courte'); } catch (e) { /* stockage plein : le choix vaut jusqu'à la fermeture */ } }

  function libelleSeance(s, refs) {
    const classes = s.classeIds.map(id => refs.classes[id]).filter(Boolean);
    const ecole = classes[0] ? refs.ecoles[classes[0].ecoleId] : null;
    const ens = classes.map(c => (c.enseignant.civilite + ' ' + c.enseignant.nom)).join(' + ');
    const niv = classes.map(c => c.niveau).join(' + ');
    return { ecole, titre: ecole ? 'École ' + ecole.nom : '—', detail: niv + ' · ' + ens };
  }

  function ligneSeance(se, refs, alertes) {
    const d = parseISO(se.date);
    const l = libelleSeance(se, refs);
    const mod = refs.modules[se.moduleId];
    const eq = refs.equipes[se.equipeId];
    const noms = (se.agentIds || []).map(id => refs.agents[id] ? refs.agents[id].nom : id).join(', ');
    const titre = l.ecole ? `<a href="#/ecoles?id=${encodeURIComponent(l.ecole.id)}">${esc(l.titre)}</a>` : esc(l.titre);
    return `<li class="seance">
        <div class="seance-date"><div class="d">${d.getDate()}</div><div class="m">${esc(fmt.moisCourt.format(d))}</div></div>
        <div>
          <div class="seance-title">${titre} — <a href="#/seances?id=${encodeURIComponent(se.id)}" title="Ouvrir la séance ${esc(se.id)}">${esc(mod ? mod.libelle : '')}</a></div>
          <div class="seance-meta">${esc(heure(se.heure))} · ${esc(l.detail)}${se.note ? ' · ' + esc(se.note) : ''}</div>
          <div class="seance-meta">${noms ? 'Agents : ' + esc(noms) : '<span class="alerte-txt">Aucun agent affecté</span>'}${alertes.length ? ` <a class="alerte-txt" href="#/agents?vue=affectations&seance=${encodeURIComponent(se.id)}" title="${esc(alertes.map(a => a.texte).join('\n'))}">⚠ ${esc(alertes[0].texte)}</a>` : ''}</div>
        </div>
        <div><span class="tag tag-${esc(se.actionId.toLowerCase())}">${esc(se.actionId)}</span> ${eq ? `<span class="tag tag-team">${esc(eq.libelle)}</span>` : ''}</div>
      </li>`;
  }

  /** Contenu de la carte « Prochaines séances » ; la liste complète est rangée par mois, et dit où elle s'arrête. */
  function prochainesSeances({ liste, sansDate, refs, erreurs, today }, toutes) {
    if (!liste.length) return '<h2>Prochaines séances</h2><div class="empty">Aucune séance à venir.</div>';
    const reste = liste.length - COURTE, derniere = liste.at(-1).date, longue = toutes && reste > 0, moisDe = se => se.date.slice(0, 7);
    const lignes = (longue ? liste : liste.slice(0, COURTE)).map((se, i) => (longue && (!i || moisDe(liste[i - 1]) !== moisDe(se))
      ? `<li class="seance-mois"><h3>${esc(fmt.moisAnnee.format(parseISO(se.date)))}</h3><span>${pluriel(liste.filter(x => moisDe(x) === moisDe(se)).length, 'séance')}</span></li>` : '') + ligneSeance(se, refs, erreurs[i]));
    return `<h2>Prochaines séances <span class="titre-suite small muted">${liste.length} à venir${longue ? ' <button class="btn btn-sm" type="button" data-liste="courte">Réduire</button>' : ''}</span></h2>
      <ul class="list">${lignes.join('')}</ul>
      ${longue ? `<div class="liste-fin"><p class="small muted">Fin de la liste : la dernière séance programmée est le ${esc(fmt.long.format(parseISO(derniere)))}.${sansDate ? ` <a href="#/suivi?vue=relances">${sansDate > 1 ? sansDate + ' autres attendent' : '1 autre attend'} une date</a>.` : ''}</p>
        <div class="head-actions"><button class="btn" type="button" data-liste="courte">Réduire la liste</button><a class="btn" href="#/suivi?vue=feuille&debut=${today}&fin=${encodeURIComponent(derniere)}">Imprimer cette liste</a></div></div>`
    : reste > 0 ? `<button class="btn btn-suite" type="button" data-liste="complete">Voir jusqu'à la fin <span class="small muted">${pluriel(reste, 'séance')} de plus, la dernière le ${esc(fmt.long.format(parseISO(derniere)))}</span></button>` : ''}`;
  }

  /** Dessine la carte seule (le mini-calendrier garde son mois) ; la page ne saute pas : la suite apparaît à la place du bouton. */
  function brancherListe(carte, contexte) {
    const dessiner = () => { carte.innerHTML = prochainesSeances(contexte, listeComplete()); carte.parentElement.classList.toggle('deroule', !!$('.liste-fin', carte)); };
    carte.addEventListener('click', e => {
      const b = e.target.closest('[data-liste]'); if (!b) return;
      const voir = b.dataset.liste === 'complete', haut = b.getBoundingClientRect().top;
      choisirListe(voir); dessiner();
      if (voir) {
        const suivante = carte.querySelectorAll('.seance')[COURTE];
        window.scrollBy(0, suivante.getBoundingClientRect().top - haut); $('a', suivante).focus({ preventScroll: true });
      } else {
        $('[data-liste]', carte).focus({ preventScroll: true });
        if (carte.getBoundingClientRect().top < $('.topbar').getBoundingClientRect().bottom) carte.scrollIntoView({ block: 'start' });
      }
    });
    dessiner();
  }

  /** Ce qui s'est passé sur cet appareil hors de cette version : ancienne copie rouverte, données illisibles mises de côté. */
  function avis() {
    const le = PR.store.ancienneOuverte(), d = le && new Date(le);
    return (le ? `<div class="card note-relance" id="avisAncienne">
        <p><strong>Une ancienne copie de l'application a été ouverte</strong> le ${esc(d.toLocaleDateString('fr-FR'))} à ${esc(d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }))}. Vos données d'ici sont intactes. Ce qui a été saisi dans l'ancienne copie n'y est pas.</p>
        <p class="muted small">Pour ne plus confondre, supprimez cette ancienne copie ou retirez son raccourci.</p>
        <button class="btn btn-sm" type="button" data-avis="ancienne">J'ai compris</button></div>` : '')
      + (PR.store.illisibles() ? `<div class="card note-relance" id="avisIllisible">
        <p><strong>Les données enregistrées n'ont pas pu être lues.</strong> Elles sont mises de côté, et l'application est repartie des données de départ.</p>
        <p class="muted small">Pour retrouver vos saisies, cliquez sur « Importer » et choisissez votre dernière sauvegarde.</p>
        <button class="btn btn-sm" type="button" data-avis="garder">Enregistrer les données mises de côté</button> <button class="btn btn-sm" type="button" data-avis="oublier">C'est réglé</button></div>` : '');
  }

  function render(root) {
    const db = PR.store.snapshot();
    const today = isoDate(new Date());
    const s = PR.stats.synthese(db, today);
    const refs = {
      classes: PR.stats.indexBy(db.classes),
      ecoles: PR.stats.indexBy(db.ecoles),
      modules: PR.stats.indexBy(db.modules),
      equipes: PR.stats.indexBy(db.equipes),
      agents: PR.stats.indexBy(db.agents)
    };
    const A = PR.agentsRegles;
    const aCloturer = db.seances.filter(x => x.statut === 'a_venir' && x.date && x.date < today).length;
    const erreurs = s.prochaines.map(se => A.alertesSeance(se, db).filter(a => a.niveau === 'erreur'));
    const alertesAVenir = erreurs.filter(e => e.length).length;

    const pm01 = s.parAction.PM01 || { seances: 0 };
    const pm02 = s.parAction.PM02 || { seances: 0 };
    const nbEcoles = db.ecoles.filter(e => e.actif !== false).length;

    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>Tableau de bord</h1>
          <p><a href="#/annees">Année scolaire ${esc(db.annee)}</a> · Actions PM01 (sécurité routière) et PM02 (donner l'alerte)</p>
        </div>
      </div>
      ${avis()}
      <section class="grid kpis" aria-label="Indicateurs clés">
        <a class="card kpi kpi-link" href="#/ecoles?inscrites=1"><div class="label">Écoles inscrites</div><div class="value">${s.ecoles}</div><div class="sub">sur ${nbEcoles} écoles ${esc(PR.referentiel.service(db).a)}</div></a>
        <div class="card kpi"><div class="label">Classes</div><div class="value">${s.classes}</div><div class="sub">${s.elevesInscrits} élèves inscrits</div></div>
        <a class="card kpi kpi-link" href="#/seances"><div class="label">Séances de l'année</div><div class="value">${s.seances}</div><div class="sub">PM01 : ${pm01.seances} · PM02 : ${pm02.seances}</div></a>
        <a class="card kpi kpi-link" href="#/statistiques"><div class="label">Séances réalisées</div><div class="value">${s.seancesRealisees}</div><div class="sub">${pluriel(s.elevesSensibilises, 'élève')} sensibilisé${s.elevesSensibilises > 1 ? 's' : ''}</div></a>
        <a class="card kpi kpi-link${aCloturer ? ' kpi-relance' : ''}" href="#/suivi?vue=relances"><div class="label">À planifier / reportées</div><div class="value">${s.aPlanifier}</div><div class="sub">à recontacter${aCloturer ? ` · ${aCloturer} à clôturer` : ''}</div></a>
        <a class="card kpi kpi-link${alertesAVenir ? ' kpi-warn' : ''}" href="#/agents?vue=affectations&alertes=1"><div class="label">Alertes d'affectation</div><div class="value">${alertesAVenir}</div><div class="sub">${alertesAVenir ? 'agent indisponible ou binôme incomplet' : 'binômes complets et disponibles'}</div></a>
      </section>

      <section class="grid two-cols">
        <div class="card" id="prochaines"></div>
        <div class="card" id="miniCal"></div>
      </section>`;

    root.querySelectorAll('[data-avis]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.avis === 'garder') return PR.modules.donnees.telecharger(PR.store.illisibles(), 'application/json', 'donnees-mises-de-cote.json');
      if (b.dataset.avis === 'ancienne') PR.store.ancienneVue(); else PR.store.oublierIllisibles();
      render(root);
    }));
    brancherListe($('#prochaines', root), { liste: s.prochaines, sansDate: s.aPlanifier, refs, erreurs, today });
    miniCalendrier($('#miniCal', root), new Date(), new Set(db.seances.filter(x => x.date).map(x => x.date)));
  }

  function miniCalendrier(el, ref, datesAvecSeance) {
    let cur = new Date(ref.getFullYear(), ref.getMonth(), 1);
    const todayIso = isoDate(new Date());
    function draw() {
      const y = cur.getFullYear(), m = cur.getMonth();
      const first = new Date(y, m, 1);
      const offset = (first.getDay() + 6) % 7; // semaine commençant le lundi
      const start = new Date(y, m, 1 - offset);
      let cells = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<div class="dow">${d}</div>`).join('');
      for (let i = 0; i < 42; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const iso = isoDate(d);
        const cls = ['day'];
        if (d.getMonth() !== m) cls.push('out');
        if (iso === todayIso) cls.push('today');
        if (datesAvecSeance.has(iso)) cls.push('has');
        if (d.getDay() === 0 || d.getDay() === 6) cls.push('we');
        const f = PR.calendrier.ferie(iso), v = PR.calendrier.vacances(iso);
        if (f) cls.push('ferie');
        else if (v) cls.push('vac');
        const titre = [datesAvecSeance.has(iso) ? 'Séance programmée' : '', f ? f.libelle : '', v ? v.libelle : ''].filter(Boolean).join(' · ');
        cells += `<a class="${cls.join(' ')}" href="#/calendrier?vue=semaine&date=${iso}"${titre ? ` title="${esc(titre)}"` : ''}>${d.getDate()}</a>`;
      }
      el.innerHTML = `<h2>Calendrier <a class="small" href="#/calendrier?vue=mois&date=${isoDate(first)}">Calendrier complet →</a></h2>
        <div class="cal-head">
          <button class="btn" data-nav="-1" aria-label="Mois précédent">‹</button>
          <div class="cal-title">${esc(fmt.moisAnnee.format(first))}</div>
          <button class="btn" data-nav="1" aria-label="Mois suivant">›</button>
        </div>
        <div class="cal">${cells}</div>`;
      el.querySelectorAll('[data-nav]').forEach(b => b.addEventListener('click', () => {
        cur = new Date(y, m + Number(b.dataset.nav), 1); draw();
      }));
    }
    draw();
  }

  PR.modules = PR.modules || {};
  PR.modules.accueil = { render };
})(window.PR = window.PR || {});
