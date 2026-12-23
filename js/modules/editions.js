/*
 * Module Documents de l'année (v0.6 ; bilan : v0.7)
 * Documents du service refaits à partir des séances de l'année affichée, sur le modèle des « Actions finalisées 2026-2027 » :
 * interventions programmées (A4 portrait), récapitulatif des classes (A4 paysage), messages de confirmation aux enseignants, bilan de l'année (A4 portrait).
 * Adresse : #/editions?doc=interventions|recapitulatif|messages|bilan (&periode=annee : tous les messages de l'année)
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, isoDate, toast, formDialog, telLink, nombre, pluriel, pourcent } = PR.ui;
  const E = PR.editionsRegles, G = PR.graphiques;

  const VUES = [['interventions', 'Interventions programmées'], ['recapitulatif', 'Récapitulatif des classes'], ['messages', 'Messages aux enseignants'], ['bilan', 'Bilan de l\'année']];
  const service = () => PR.referentiel.service(PR.store.snapshot());
  const court = iso => iso.split('-').reverse().join('/');
  const point = t => (/[.!?]$/.test(t) ? t : t + '.');
  const majuscule = t => t.charAt(0).toUpperCase() + t.slice(1);
  const h = s => esc((s.heure || '').replace(':', 'h'));
  const classeEquipe = id => 'pa-eq-' + esc(String(id || '').toLowerCase());
  const classeAction = id => 'pa-' + esc(String(id || '').toLowerCase());

  function render(root, params) {
    const doc = VUES.some(v => v[0] === params.get('doc')) ? params.get('doc') : 'interventions';
    const db = PR.store.snapshot(), today = isoDate(new Date());
    root.innerHTML = `
      <div class="page-head no-print">
        <div><h1>Documents de l'année</h1><p>Année scolaire ${esc(db.annee)} · sur le modèle des « Actions finalisées », toujours à jour avec les séances</p></div>
        <div class="head-actions">
          <button class="btn" id="excel">${doc === 'bilan' ? 'Statistiques' : 'Tableau Mobilipass'} (Excel)</button>
          <button class="btn btn-primary" id="imprimer">Imprimer ou PDF</button>
        </div>
      </div>
      <nav class="tabs" aria-label="Documents">${VUES.map(([id, l]) => `<a href="#/editions?doc=${id}"${id === doc ? ' aria-current="page"' : ''}>${esc(l)}</a>`).join('')}</nav>
      ${doc === 'interventions' || doc === 'bilan' ? '' : '<p class="muted small no-print">Ce document contient des coordonnées personnelles d\'enseignants : à garder dans le service.</p>'}
      ${{ interventions, recapitulatif, messages, bilan }[doc](db, today, params)}`;
    $('#imprimer', root).addEventListener('click', () => window.print());
    $('#excel', root).addEventListener('click', () => PR.modules.donnees.exporterTableau(doc === 'bilan' ? 'statistiques' : 'mobilipass', 'xlsx'));
    if (doc === 'messages') brancherMessages(root, db, today, params);
    if (doc === 'bilan') { G.activer(root); const b = $('#rediger', root); if (b) b.addEventListener('click', () => rediger(db, () => render(root, params))); }
  }

  /** Feuille : même présentation à l'écran (clair ou sombre) et à l'impression. */
  const feuille = (format, titre, sous, corps, pied, today, pole) => `
    <article class="papier papier-${format}">
      <p class="pa-service">${esc(service().complet + (pole && service().pole ? ' – ' + service().pole : ''))}</p>
      <h2 class="pa-titre">${esc(titre)}</h2>
      <p class="pa-sous">${esc(sous)}</p>
      ${corps}
      <footer class="pa-pied"><span>${esc([service().complet, pied].filter(Boolean).join(' – '))}</span><span>Établi le ${esc(court(today))}</span></footer>
    </article>`;
  const vide = '<p class="empty">Aucune séance pour cette année. Les créer dans <a href="#/seances">Séances</a> : ce document se remplit tout seul.</p>';
  const legendeModules = l => l.length ? 'Module Mobilipass, en abrégé : ' + l.map(m => `<b>${esc(m.abrege)}</b> = ${esc(m.libelle)}`).join(' · ') : '';

  // ===================================================================== INTERVENTIONS PROGRAMMÉES
  function interventions(db, today) {
    const d = E.interventions(db), etendue = E.etendue(db);
    const equipes = l => l.map(x => esc(x.libelle) + ' ' + x.nombre).join(' · ');
    const legende = [legendeModules(d.legende) + (d.aPreciser ? (d.legende.length ? ' ; sans' : 'Mobilipass sans') + ' précision : module à définir avec l\'enseignant' : '')]
      .concat(observations(d)).filter(Boolean);
    return feuille('portrait', 'Interventions programmées ' + db.annee, 'Actions PM01 Mobilipass (prévention routière) et PM02 « Donner l\'alerte » · écoles ' + service().de + (etendue ? ', ' + etendue : ''), !d.demandees ? vide : `
      <p class="pa-bilan"><b>${pluriel(d.programmees, 'intervention')} programmée${d.programmees > 1 ? 's' : ''} sur ${d.demandees}</b> (${pluriel(d.creneaux, 'créneau', 'x')})
        ${d.parAction.map(a => ` · <b class="${classeAction(a.id)}">${esc(a.libelle)} ${a.nombre}</b>`).join('')}
        ${d.parEquipe.map(e => ` · <b class="${classeEquipe(e.id)} pa-nu">${esc(e.libelle)} ${e.nombre}</b>`).join('')}</p>
      ${d.attente.length ? `<div class="pa-attente"><p><b>En attente (${d.attente.length}) :</b> ${d.attente.map(l => `<b>${esc(l.enseignant)}</b> (école ${esc(l.ecole)}, ${esc(l.classe.niveau)}, ${esc(l.action.toLowerCase())}) – ${esc(motifAttente(l.seance))}`).join('</p><p>')}</p></div>` : ''}
      ${!d.programmees ? '' : `<div class="pa-defile"><table class="pa-table pa-interv">
        <thead><tr><th>Date</th><th>Horaire</th><th>Équipe</th><th>École</th><th>Classe</th><th>Enseignant(e)</th><th>Module</th></tr></thead>
        ${d.parMois.map(m => `<tbody><tr class="pa-mois"><th colspan="7" scope="colgroup"><b>${esc(m.libelle)}</b> · ${pluriel(m.lignes.length, 'intervention')}${m.parEquipe.length ? ' : ' + equipes(m.parEquipe) : ''}</th></tr>
          ${m.lignes.map(l => `<tr>
            <td><b>${esc(majuscule(E.jour(l.seance.date)))}</b> ${esc(E.quantieme(l.seance.date))}</td><td class="pa-c">${h(l.seance)}</td>
            <td class="pa-c ${classeEquipe(l.seance.equipeId)}">${esc(l.equipe)}</td><td>${esc(l.ecole)}</td><td class="pa-c">${esc(l.classe.niveau)}</td><td class="pa-nom">${esc(l.enseignant)}</td>
            <td><b class="${classeAction(l.actionId)}">${esc(l.action)}</b>${l.module ? ' · ' + esc(l.module) : ''}${l.mention ? ` <small>· ${esc(l.mention)}</small>` : ''}</td></tr>`).join('')}</tbody>`).join('')}
      </table></div>`}
      ${legende.length ? `<div class="pa-legende">${legende.map(t => `<p>${point(t)}</p>`).join('')}</div>` : ''}`, 'Interventions programmées ' + db.annee, today, true);
  }

  const observations = d => d.observations.length ? 'Observations : ' + d.observations.map(o => `<b>${esc(court(o.date))}, ${esc(o.ecole)}</b> : ${esc(o.texte)}`).join(' · ') : '';
  const motifAttente = s => s.statut === 'reporte' ? 'séance' + (s.date ? ' du ' + court(s.date) : '') + ' reportée, nouvelle date à fixer' + (s.note ? '. ' + s.note : '') : s.note || 'date à fixer';

  // ===================================================================== RÉCAPITULATIF DES CLASSES
  function recapitulatif(db, today) {
    const r = E.recapitulatif(db), etendue = E.etendue(db), i = E.interventions(db);
    const coche = c => a => `<td class="pa-c pa-coche${c.double ? ' pa-deux' : ''}" rowspan="${Math.max(1, c.demandes.length)}">${c.inscrite[a.id] ? '✓' : ''}</td>`;
    const demande = (d, plusieurs) => {
      if (!d) return '<td></td><td class="pa-c" colspan="3"><small>aucune action demandée</small></td>';
      const etiquette = plusieurs ? `<small>${esc(d.rubrique)}</small>` : '', module = `<td class="pa-c pa-saisie${d.module === '—' ? ' pa-sans' : ''}">${esc(d.module)}</td>`;
      if (!d.seance.date || d.etat === 'reporte' || d.etat === 'annule') return module + `<td class="pa-c pa-note" colspan="3"><div>${etiquette}${esc(d.etat === 'annule' ? 'Séance annulée' : majuscule(motifAttente(d.seance)))}</div></td>`;
      return module + `<td class="pa-c pa-saisie">${etiquette}${esc(court(d.seance.date))}${d.mention === 'séance commune' ? ' <span class="pa-commune">◊</span>' : d.mention ? `<small>${esc(d.mention)}</small>` : ''}</td><td class="pa-c pa-saisie">${h(d.seance)}</td><td class="pa-c pa-saisie">${esc(d.equipe)}</td>`;
    };
    const notes = [
      r.deux ? 'Cases vertes : classe inscrite aux deux actions, avec une ligne par action. Ses élèves ne sont comptés qu\'une fois dans le total.' : '',
      (i.legende.length ? legendeModules(i.legende) + '. ' : '') + 'Case grisée « — » : sans objet (Donner l\'alerte)' + (i.aPreciser ? ' ; case vide : module à définir avec l\'enseignant' : ''),
      '<i>En bleu</i> : interventions fixées (' + i.programmees + ' sur ' + i.demandees + ').' + (i.parMois.some(m => m.lignes.some(l => l.mention === 'séance commune')) ? ' ◊ Séance commune (classes réunies).' : '')
    ].concat(observations(i)).filter(Boolean);
    return feuille('paysage', 'Actions de prévention en milieu scolaire – Récapitulatif des classes', 'PM01 Action de prévention de sécurité routière · PM02 Donner l\'alerte (15, 17, 18, 112, 114)' + (etendue ? ' · ' + majuscule(etendue) : ''), !r.classes ? vide : `
      <p class="pa-bilan"><b>${r.classes}</b> classe${r.classes > 1 ? 's' : ''} · <b>${r.ecoles.length}</b> école${r.ecoles.length > 1 ? 's' : ''} · <b>${r.eleves}</b> élèves —
        ${r.parAction.map(a => `${esc(a.rubrique)} : ${pluriel(a.classes, 'classe')} (${a.eleves} élèves)`).join(' · ')}${r.deux ? ` · <b>${r.deux}</b> classe${r.deux > 1 ? 's' : ''} inscrite${r.deux > 1 ? 's' : ''} aux deux actions` : ''}</p>
      <div class="pa-defile"><table class="pa-table pa-recap">
        <thead><tr><th>N°</th><th>École</th><th>Classe</th><th>Enseignant(e)</th><th>Téléphone</th><th>E-mail</th><th>Élèves</th>${r.parAction.map(a => `<th>${esc(a.rubrique)} ${esc(a.id)}</th>`).join('')}<th>Module</th><th>Date</th><th>Horaire</th><th>Prox</th></tr></thead>
        ${r.ecoles.map(e => `<tbody>${e.classes.map((c, k) => {
          const x = c.classe.enseignant, l = Math.max(1, c.demandes.length), rs = l > 1 ? ` rowspan="${l}"` : '';
          return `<tr><td class="pa-c pa-num"${rs}>${c.numero}</td>${k ? '' : `<th scope="rowgroup" class="pa-ecole" rowspan="${e.classes.reduce((t, y) => t + Math.max(1, y.demandes.length), 0)}">${esc(e.sigle)} ${esc(e.ecole.nom)}</th>`}
            <td class="pa-c"${rs}>${esc(c.classe.niveau)}</td><td${rs}>${esc([x.nom, x.prenom].filter(Boolean).join(' '))}</td><td class="pa-c"${rs}>${x.telephone ? telLink(x.telephone) : '<i>non communiqué</i>'}</td><td${rs}>${x.email ? `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : '<i>non communiqué</i>'}</td><td class="pa-c"${rs}>${esc(c.classe.eleves)}</td>
            ${db.actions.map(coche(c)).join('')}${demande(c.demandes[0], l > 1)}</tr>${c.demandes.slice(1).map(d => `<tr>${demande(d, true)}</tr>`).join('')}`;
        }).join('')}</tbody>`).join('')}
        <tbody class="pa-total"><tr><td colspan="6">Total – ${pluriel(r.ecoles.length, 'école')} · ${pluriel(r.classes, 'classe')}</td><td class="pa-c">${r.eleves}</td>${r.parAction.map(a => `<td class="pa-c">${a.classes}</td>`).join('')}<td colspan="4"></td></tr></tbody>
      </table></div>
      <div class="pa-legende">${notes.map(t => `<p>${point(t)}</p>`).join('')}</div>`, 'Récapitulatif des classes ' + db.annee + ' · Document interne, ne pas diffuser', today);
  }

  // ===================================================================== MESSAGES AUX ENSEIGNANTS
  const listeMessages = (db, today, params) => E.messages(db, { today, toutes: params.get('periode') === 'annee' });

  function messages(db, today, params) {
    const toutes = params.get('periode') === 'annee', liste = listeMessages(db, today, params), commun = E.texteCommun(db), attente = E.interventions(db).attente;
    const nb = new Set(liste.flatMap(m => m.seances.map(s => s.seance.id + m.classe.id))).size;
    return `<div class="filters card no-print">
        <label>Séances <select id="periode"><option value="">À venir</option><option value="annee"${toutes ? ' selected' : ''}>Toute l'année</option></select></label>
        <button class="btn" id="modifierTexte">Modifier le texte commun</button>
        <span class="muted small">« Écrire un e-mail » ouvre votre messagerie avec le message prêt : rien n'est envoyé sans vous.</span>
      </div>` + feuille('portrait', 'Messages de confirmation aux enseignants', `${toutes ? 'Année ' + db.annee : 'Séances à venir au ' + court(today)} · ${pluriel(liste.length, 'enseignant')} · ${pluriel(nb, 'intervention')} fixée${nb > 1 ? 's' : ''}`, `
      <div class="pa-message"><p><b>Objet :</b> ${esc(commun.objet)}</p><p>Madame, <small>ou</small> Monsieur,</p><p class="pa-inserer">[ phrase de l'enseignant, ci-dessous ]</p>${commun.fin.split(/\n+/).map(t => `<p>${esc(t)}</p>`).join('')}</div>
      ${!liste.length ? '<p class="empty">Aucune séance à confirmer.</p>' : `<div class="pa-defile"><table class="pa-table pa-messages">
        <thead><tr><th>Date</th><th>Enseignant(e) – adresse mail</th><th>Phrase à insérer</th></tr></thead>
        <tbody>${liste.map((m, i) => `<tr>
          <td>${m.seances.map(x => `<p><b>${esc(court(x.seance.date))}</b><br>${h(x.seance)}<br><small class="${classeAction(x.seance.actionId)}">${esc(x.action)}</small></p>`).join('')}</td>
          <td><p class="pa-nom">${esc(m.enseignant)}</p><p>${esc(m.ecole)} · ${esc(m.classe.niveau)}</p><p class="pa-mail">${m.email ? esc(m.email) : '<i>adresse non communiquée</i>'}</p>
            <div class="pa-actions no-print">${m.email ? `<a class="btn btn-sm btn-primary" data-ecrire="${i}" href="${esc(E.courriel(m).href)}">Écrire un e-mail</a>` : ''}<button class="btn btn-sm" data-copier="${i}">Copier le message</button></div></td>
          <td>${esc(m.phrase)}</td></tr>`).join('')}</tbody></table></div>`}
      ${attente.length ? `<div class="pa-legende"><p><b>Reste à fixer (${attente.length})</b> : ${attente.map(l => esc(l.enseignant + ', ' + l.ecole + ', ' + l.classe.niveau + ', ' + l.action.toLowerCase())).join(' ; ')}.</p></div>` : ''}`, 'Messages de confirmation ' + db.annee + ' · Document interne, ne pas diffuser', today);
  }

  function brancherMessages(root, db, today, params) {
    const liste = listeMessages(db, today, params);
    $('#periode', root).addEventListener('change', e => { location.hash = '#/editions?doc=messages' + (e.target.value ? '&periode=' + e.target.value : ''); });
    $('#modifierTexte', root).addEventListener('click', () => modifierTexte(db, () => render(root, params)));
    $$('[data-copier]', root).forEach(b => b.addEventListener('click', () => { const m = liste[b.dataset.copier]; PR.ui.copier(m.corps, 'Message copié : ' + m.enseignant); }));
    $$('[data-ecrire]', root).forEach(a => a.addEventListener('click', () => {
      const m = liste[a.dataset.ecrire];
      if (!E.courriel(m).complet) PR.ui.copier(m.corps, 'Message trop long pour être rempli automatiquement : il est copié, le coller dans l\'e-mail');
    }));
  }

  /** Objet et fin du message, communs à tous les enseignants. Champ vidé : retour au texte d'origine. */
  function modifierTexte(db, apres) {
    const t = E.texteCommun(db);
    formDialog({
      titre: 'Texte commun des messages', large: true,
      html: `<div class="field full"><label for="m-objet">Objet</label><input id="m-objet" name="objet" value="${esc(t.objet)}"></div>
        <div class="field full"><label for="m-fin">Texte placé après la phrase</label><textarea id="m-fin" name="fin" rows="9">${esc(t.fin)}</textarea></div>
        <p class="full muted small">La formule d'appel et la phrase (dates, horaires, modules) sont écrites par l'application. Pour revenir au texte d'origine, vider le champ.</p>`,
      valider(fd) {
        const message = {}; ['objet', 'fin'].forEach(k => { const v = texteSaisi(fd.get(k)); if (v) message[k] = v; });
        return enregistrer(() => ({ message }), apres);
      }
    });
  }

  const texteSaisi = v => String(v || '').replace(/\r\n/g, '\n').trim();
  /** Textes des documents, gardés dans les réglages. modif(réglages actuels) → réglages changés. */
  function enregistrer(modif, apres) {
    const actuel = PR.store.snapshot(), reglages = actuel.reglages || {};
    try { PR.store.remplacer(Object.assign({}, actuel, { reglages: Object.assign({}, reglages, modif(reglages)) })); }
    catch (e) { toast('Enregistrement impossible : ' + e.message); return { ok: false }; }
    toast('Texte enregistré'); apres();
    return { ok: true };
  }

  // ===================================================================== BILAN DE L'ANNÉE
  /** Chiffres seulement : aucun nom d'enseignant ni d'agent. Tant qu'il reste des interventions à faire, c'est un « bilan d'étape ». */
  function bilan(db, today) {
    const b = E.bilan(db, today), t = b.total, etendue = E.etendue(db), avant = PR.stats.comparer(db).filter(a => a.id <= db.annee && a.demandees);
    const rapport = x => (x.programmees ? x.realisees + ' / ' + x.programmees : x.attente ? '<small>en attente</small>' : '—');
    const cle = (valeur, titre, sous) => `<div><b>${valeur}</b><span>${titre}</span><small>${sous}</small></div>`;
    const table = (lignes, colonnes, total) => `<table class="pa-table pa-stat"><thead><tr>${colonnes.map(c => `<th>${esc(c[0])}</th>`).join('')}</tr></thead>
      <tbody>${lignes.map(l => `<tr>${colonnes.map((c, i) => `<td${i ? ' class="pa-c"' : ''}>${c[1](l)}</td>`).join('')}</tr>`).join('')}</tbody>
      ${total ? `<tbody class="pa-total"><tr>${total.map((v, i) => `<td${i ? ' class="pa-c"' : ''}>${v}</td>`).join('')}</tr></tbody>` : ''}</table>`;
    const partie = (titre, corps, classe) => `<section class="pa-partie${classe || ''}"><h3>${esc(titre)}</h3>${corps}</section>`;
    const LIB = ['', x => esc(x.libelle)], PROG = ['Programmées', x => x.programmees], REAL = ['Réalisées', x => x.realisees], ELEVES = ['Élèves sensibilisés', x => nombre(x.elevesSensibilises)], titre = t => [t, LIB[1]];
    const nonFaites = b.nonRealisees.map(x => `${esc(x.ecole)}, ${esc(x.niveau)}, ${esc(x.action)} (${esc(x.etat)})`).join('\u00a0; ');
    return feuille('portrait', (b.definitif ? 'Bilan ' : 'Bilan d\'étape ') + db.annee + ' – Prévention en milieu scolaire', 'Actions PM01 Mobilipass (prévention routière) et PM02 « Donner l\'alerte » · écoles ' + service().de + (etendue ? ', ' + etendue : ''), !t.demandees ? vide : `
      ${b.definitif ? '' : `<p class="no-print small pa-etape">Bilan d'étape : il reste ${[t.aVenir && pluriel(t.aVenir, 'intervention') + ' à venir', t.attente && t.attente + ' en attente'].filter(Boolean).join(' et ')}. Il deviendra définitif quand tout sera réalisé ou annulé.</p>`}
      <div class="pa-cles">
        ${cle(`${nombre(t.realisees)} <i>/ ${nombre(t.programmees)}</i>`, 'interventions réalisées', pourcent(t.taux) + ' du programme')}
        ${cle(nombre(t.elevesSensibilises), `élève${t.elevesSensibilises > 1 ? 's' : ''} sensibilisé${t.elevesSensibilises > 1 ? 's' : ''}`, `sur ${pluriel(t.elevesProgrammes, 'prévu')} · ${pluriel(t.elevesDifferents, 'élève')} différent${t.elevesDifferents > 1 ? 's' : ''}`)}
        ${cle(`${nombre(t.classesVues)} <i>/ ${nombre(t.classes)}</i>`, 'classes vues', pluriel(t.elevesConcernes, 'élève') + ' concerné' + (t.elevesConcernes > 1 ? 's' : ''))}
        ${cle(`${nombre(t.ecolesVues)} <i>/ ${nombre(t.ecoles)}</i>`, 'écoles vues', pluriel(t.seancesRealisees, 'créneau', 'x') + ' effectué' + (t.seancesRealisees > 1 ? 's' : '') + ' sur ' + t.seances)}
      </div>
      ${b.aCloturer ? `<div class="pa-attente"><p><b>À compléter :</b> ${pluriel(b.aCloturer, 'séance')} passée${b.aCloturer > 1 ? 's' : ''} sans résultat enregistré. <a class="no-print" href="#/suivi?vue=relances">Clôturer ces séances</a></p></div>` : ''}
      ${partie('Les actions', table(b.parAction.map(a => Object.assign({}, a, { libelle: E.COURT[a.id] ? E.COURT[a.id] + ' (' + a.id + ')' : a.libelle })), [titre('Action'), ['Écoles', x => x.ecoles], ['Classes', x => x.classes], PROG, REAL, ['Taux', x => pourcent(x.taux)], ['Élèves prévus', x => nombre(x.elevesProgrammes)], ELEVES],
        ['Total', t.ecoles, t.classes, t.programmees, t.realisees, pourcent(t.taux), nombre(t.elevesProgrammes), nombre(t.elevesSensibilises)]) + (b.parAction.length > 1 ? '<p class="pa-note-bas">Une classe inscrite aux deux actions est comptée une seule fois dans le total des écoles et des classes ; ses élèves comptent pour chaque intervention.</p>' : ''))}
      <div class="pa-duo">
        ${partie('Interventions par mois', G.parMois(b.parMois))}
        ${partie('Détail par mois', table(b.parMois, [titre('Mois'), PROG, REAL, ELEVES], ['Total', t.programmees, t.realisees, nombre(t.elevesSensibilises)]))}
      </div>
      <div class="pa-duo">
        ${partie('Par module', table(b.parModule, [titre('Module'), PROG, REAL, ELEVES]))}
        ${partie('Par niveau de classe', table(b.parNiveau, [titre('Niveau'), PROG, REAL, ELEVES]))}
      </div>
      ${partie('Par école', table(b.parEcole, [titre('École'), ['Classes', x => x.classes], ['Élèves', x => nombre(x.elevesConcernes)]].concat(db.actions.map(a => [E.COURT[a.id] || a.id, x => rapport(x.parAction[a.id])]), [['Total', x => `<b>${rapport(x)}</b>`], ELEVES]),
        ['Total – ' + pluriel(b.parEcole.length, 'école'), t.classes, nombre(t.elevesConcernes)].concat(db.actions.map(a => rapport(b.parAction.find(x => x.id === a.id) || {})), rapport(t), nombre(t.elevesSensibilises))) + '<p class="pa-note-bas">Interventions réalisées / programmées.</p>')}
      ${avant.length > 1 ? partie('Évolution', table(avant, [['Année', x => esc(x.id)], ['Écoles', x => x.ecoles], ['Classes', x => x.classes], PROG, REAL, ['Taux', x => pourcent(x.taux)], ELEVES])) : ''}
      ${b.nonRealisees.length ? partie(b.nonRealisees.length > 1 ? 'Interventions sans date ou non réalisées (' + b.nonRealisees.length + ')' : 'Intervention sans date ou non réalisée', `<p>${nonFaites}.</p>`) : ''}
      ${b.sansAction.length ? partie(`Écoles sans action cette année (${b.sansAction.length} sur ${b.eligibles} élémentaires et primaires)`, `<p>${b.sansAction.map(esc).join(', ')}.</p>`) : ''}
      ${partie('Observations et perspectives', (b.observations ? b.observations.split(/\n+/).map(p => `<p>${esc(p)}</p>`).join('') : '<p class="no-print muted">À rédiger : points forts, difficultés, améliorations pour l\'année suivante. Sans texte, des lignes à compléter à la main sont imprimées.</p><div class="pa-lignes"><i></i><i></i><i></i><i></i></div>')
        + `<p class="no-print pa-rediger"><button class="btn btn-sm" id="rediger">${b.observations ? 'Modifier' : 'Rédiger'} ce texte</button></p>`)}
      <div class="pa-signature"><p>Fait ${esc(service().a)}${service().a ? ', ' : ''}le <i></i></p><p>Signature et qualité de l'agent</p></div>`, 'Bilan ' + db.annee, today, true);
  }

  function rediger(db, apres) {
    formDialog({
      titre: 'Observations et perspectives ' + db.annee, large: true,
      html: `<div class="field full"><label for="b-obs">Texte du bilan</label><textarea id="b-obs" name="texte" rows="12">${esc(((db.reglages || {}).bilan || {})[db.annee] || '')}</textarea></div>
        <p class="full muted small">Points forts, difficultés, améliorations pour l'année suivante. Ne pas y écrire de nom d'élève ni d'information de santé.</p>`,
      valider(fd) {
        const texte = texteSaisi(fd.get('texte'));
        return enregistrer(r => { const b = Object.assign({}, r.bilan); if (texte) b[db.annee] = texte; else delete b[db.annee]; return { bilan: b }; }, apres);
      }
    });
  }

  PR.modules = PR.modules || {};
  PR.modules.editions = { render };
})(window.PR = window.PR || {});
