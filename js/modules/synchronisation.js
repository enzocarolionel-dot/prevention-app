/*
 * Module Synchronisation (v0.8)
 * - Mise en route en trois étapes : clé Dropbox, autorisation, mot de passe ; sur le téléphone : code QR puis mot de passe
 * - État des échanges, modifications à vérifier, copies de sécurité, code QR pour relier un téléphone
 * - Pastille d'état dans la barre du haut et dans le menu
 * Le moteur est dans js/synchro.js ; cette page ne fait qu'afficher et transmettre.
 */
(function (PR) {
  'use strict';
  const { $, $$, esc, toast, confirmer } = PR.ui;
  const S = PR.synchro, C = PR.chiffrement;
  const DUREE_CODE = 180000; // le code QR disparaît au bout de 3 minutes

  let erreur = '', oubli = false, choix = null, motDePasse = '', codeVisible = false, minuterieCode = null, travail = false, volet = '';
  const tel = () => S.appareil() === 'téléphone';
  const ici = () => (tel() ? 'ce téléphone' : 'cet ordinateur');
  const quand = iso => {
    if (!iso) return '';
    const d = new Date(iso), jour = PR.ui.isoDate(d), h = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    return (jour === PR.ui.isoDate(new Date()) ? 'aujourd\'hui' : 'le ' + jour.split('-').reverse().join('/')) + ' à ' + h.replace(':', 'h');
  };

  // ===================================================================== ÉTAT (page, barre du haut, menu)
  const PHASES = {
    absente: ['local', 'Local', 'Non synchronisé'], encours: ['encours', 'Échange…', 'Échange en cours'], ok: ['ok', 'À jour', 'Tout est à jour'],
    attente: ['attente', 'À envoyer', 'Changements en attente'], horsligne: ['attente', 'Hors connexion', 'Hors connexion'],
    motdepasse: ['alerte', 'Mot de passe', 'Mot de passe demandé'], choix: ['alerte', 'À choisir', 'Une réponse est attendue'], erreur: ['alerte', 'À vérifier', 'Échange impossible']
  };
  function explication(e) {
    if (e.phase === 'ok') return 'Dernier échange ' + quand(e.derniere) + '.';
    if (e.phase === 'encours') return e.derniere ? 'Dernier échange ' + quand(e.derniere) + '.' : 'Premier échange.';
    if (e.phase === 'attente') return e.message || 'L\'envoi se fait dans quelques secondes.';
    if (e.phase === 'horsligne') return 'Continuez à travailler : vos changements sont enregistrés sur ' + ici() + ' et partiront au retour du réseau.' + (e.derniere ? ' Dernier échange ' + quand(e.derniere) + '.' : '');
    return e.message || '';
  }
  /** Couleur, libellé court et libellé long d'un état. */
  function presentation(e) {
    if (e.phase === 'ok' && e.aVerifier) return ['alerte', e.aVerifier + ' à vérifier', e.aVerifier + ' point' + (e.aVerifier > 1 ? 's' : '') + ' à vérifier'];
    if (e.phase === 'attente' && e.message) return ['attente', 'À recevoir', 'Des données sont arrivées'];
    return PHASES[e.phase] || PHASES.erreur;
  }
  /** Appelée par le moteur à chaque changement d'état. */
  function surEtat() {
    const e = S.etat(), p = presentation(e);
    const lien = $('#syncState'), bouton = $('#btnSync');
    if (lien) { lien.textContent = '● ' + p[1]; lien.className = 'sync-state sync-' + p[0]; lien.title = p[2]; }
    if (bouton) { bouton.className = 'icon-btn sync-btn sync-' + p[0]; bouton.title = 'Synchronisation : ' + p[2].toLowerCase(); bouton.setAttribute('aria-label', bouton.title); }
    const page = $('#syncPage'), bloc = $('#syncEtat');
    if (!page || travail) return;
    if (page.dataset.vue !== vueDe(e)) { if (!PR.app.occupe()) PR.app.rafraichir(); } else if (bloc) { bloc.innerHTML = blocEtat(e); brancherEtat(bloc); listerJournal(); listerCopies(); }
  }
  /** Ce que la page doit montrer : une étape de la mise en route, une question, ou l'état des échanges. */
  function vueDe(e) {
    if (!S.liee()) { const l = S.liaisonEnCours(); return 'absente' + (choix ? 'choix' : l ? l.etape + (l.existe || '') : ''); }
    if (e.phase === 'encours') { const p = $('#syncPage'); if (p && !/^absente/.test(p.dataset.vue)) return p.dataset.vue; }
    return e.phase === 'motdepasse' || e.phase === 'choix' || (e.phase === 'erreur' && ['autorisation', 'droits', 'format'].includes(e.code)) ? e.phase + (e.code || '') : 'normale';
  }
  /** Une clé, un code ou un mot de passe est en train d'être tapé. */
  const saisie = () => !travail && $$('#syncPage input').some(i => i.type !== 'url' && i.type !== 'checkbox' && i.value && i.value !== i.defaultValue);

  function blocEtat(e) {
    const p = presentation(e);
    return `<p class="sync-titre sync-${p[0]}"><span aria-hidden="true">●</span> ${esc(p[2])}</p><p>${esc(explication(e))}</p>
      <button class="btn btn-primary" id="syncMaintenant"${e.phase === 'encours' ? ' disabled' : ''}>Synchroniser maintenant</button>`;
  }
  function brancherEtat(bloc) { const b = $('#syncMaintenant', bloc); if (b) b.addEventListener('click', () => S.synchroniser()); }

  // ===================================================================== PAGE
  function render(root) {
    const lie = S.liee(), e = S.etat(), v = vueDe(e), vierge = !lie && PR.synchroRegles.estVide(PR.store.snapshot());
    root.innerHTML = `<div class="page-head"><div><h1>${vierge ? 'Bienvenue' : 'Synchronisation'}</h1>
      <p>${vierge ? 'Cette application est vide : vos données arriveront de votre ordinateur.' : 'Les mêmes données sur l\'ordinateur et sur le téléphone.'}</p></div></div>
      <div id="syncPage" class="sync-page" data-vue="${esc(v)}">${lie ? pageLiee(e, v) : pageAbsente()}</div>`;
    if (lie) brancherLiee(root, v); else brancherAbsente(root);
  }
  const redessiner = () => { if ($('#syncPage')) PR.app.rafraichir(); };
  /** Exécute une étape : bouton bloqué pendant le calcul, message en clair si elle échoue. */
  async function faire(fn) {
    if (travail) return;
    travail = true; erreur = '';
    const p = $('#syncPage');
    if (p) { $$('button', p).forEach(b => { b.disabled = true; }); p.classList.add('sync-travail'); }
    try { await fn(); } catch (e) { if (!e.code) console.error(e); erreur = e.code ? e.message + (e.detail ? ' (' + e.detail + ')' : '') : 'Erreur inattendue : ' + e.message; }
    travail = false;
    redessiner(); surEtat();
    const m = $('#syncErreur'); if (m) m.scrollIntoView({ block: 'nearest' });
  }
  const messageErreur = () => (erreur ? `<p class="banner banner-warn" id="syncErreur" role="alert">${esc(erreur)}</p>` : '');

  // --------------------------------------------------------------------- Appareil non relié : mise en route
  const etapeCarte = (n, titre, actif, fait, corps) => `<li class="card etape${actif ? ' active' : ''}${fait ? ' faite' : ''}"${actif ? ' aria-current="step"' : ''}><h2><span class="etape-n">${fait ? '✓' : n}</span><span>${titre}</span></h2>${actif ? corps : ''}</li>`;
  function pageAbsente() {
    const l = S.liaisonEnCours(), etape = choix ? 'choix' : l ? l.etape : 'debut';
    if (etape === 'choix') return messageErreur() + pageChoix(choix.distant, choix.local);
    const qr = PR.donnees.vide && etape === 'debut' && volet !== 'sansqr';
    if (qr) return messageErreur() + `<div class="card"><h2>Relier ${ici()}</h2>
        <ol class="etapes-simples"><li>Sur l'ordinateur, ouvrez l'application, puis <b>Synchronisation</b>.</li><li>Dans « Relier un téléphone », cliquez sur <b>Afficher le code</b>.</li><li>Visez ce code avec l'<b>appareil photo</b> de ce téléphone et ouvrez le lien proposé.</li></ol>
        <p class="small muted">Vous n'avez pas encore réglé la synchronisation sur l'ordinateur ? Commencez par lui.</p>
        <button class="btn btn-sm" id="sansQr">Je ne peux pas scanner le code</button></div>`;
    const seul = PR.donnees.vide && etape === 'motdepasse';
    const intro = PR.donnees.vide ? '' : '<div class="card"><p>Vos données restent sur chaque appareil. Pour passer de l\'un à l\'autre, elles voyagent par votre Dropbox dans <b>un fichier chiffré, illisible sans votre mot de passe</b>. La mise en route se fait une seule fois, puis tout est automatique.</p></div>';
    return messageErreur() + intro + `<ol class="etapes">
      ${seul ? '' : etapeCarte(1, 'Préparer Dropbox', etape === 'debut', etape !== 'debut', formCle())}
      ${seul ? '' : etapeCarte(2, 'Autoriser l\'application', etape === 'code', etape === 'motdepasse', l ? formCode(l) : '')}
      ${etapeCarte(seul ? '' : 3, 'Mot de passe de synchronisation', etape === 'motdepasse', false, l ? formMotDePasse(l.existe && !oubli) : '')}</ol>
      ${etape !== 'debut' ? '<button class="btn btn-sm" id="recommencer">Recommencer depuis le début</button>' : ''}`;
  }
  const formCle = () => `<ol class="etapes-simples">
      ${PR.donnees.vide ? '<li>Sur l\'ordinateur, la clé est visible dans <b>Synchronisation › Réglages</b>.</li>' : `<li>Ouvrez <a href="https://www.dropbox.com/developers/console/apps" target="_blank" rel="noopener noreferrer">la page des applications Dropbox</a> (en anglais), connectez-vous à votre compte et cliquez sur <b>Create app</b>.</li>
      <li>Choisissez <b>Scoped access</b>, puis <b>App folder</b> : l'application n'aura accès qu'à son propre dossier, pas à vos autres fichiers.</li>
      <li>Donnez un nom, par exemple <b>${esc(nomPropose())}</b>, acceptez les conditions si une case apparaît, et validez avec <b>Create app</b>.</li>
      <li>Onglet <b>Permissions</b> : cochez <b>files.metadata.read</b>, <b>files.content.write</b> et <b>files.content.read</b>, puis cliquez sur <b>Save changes</b>, en haut à droite.</li>
      <li>Onglet <b>Settings</b> : copiez l'<b>App key</b> et collez-la ici. Laissez les autres réglages tels quels.</li>`}</ol>
    <form id="formCle" class="sync-form"><label for="s-cle">App key</label><input id="s-cle" name="cle" value="${esc(S.cleApp())}" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="15 lettres et chiffres">
      <button class="btn btn-primary">Continuer</button></form>
    <p class="small muted">Ne copiez pas l'« App secret » : l'application n'en a pas besoin.</p>`;
  let propose = '';
  const nomPropose = () => propose || (propose = 'prevention-' + (1000 + C.aleatoire(2).reduce((n, x) => n * 256 + x, 0) % 9000));
  const formCode = l => `<ol class="etapes-simples"><li>Ouvrez Dropbox avec ce bouton : <a class="btn btn-primary btn-sm" href="${esc(l.adresse)}" target="_blank" rel="noopener noreferrer">Ouvrir Dropbox</a></li>
      <li>Connectez-vous si besoin, puis acceptez la demande.</li><li>Dropbox affiche un code : copiez-le et collez-le ici.</li></ol>
    <form id="formCode" class="sync-form"><label for="s-code">Code donné par Dropbox</label><input id="s-code" name="code" autocomplete="off" autocapitalize="none" spellcheck="false"><button class="btn btn-primary">Valider le code</button></form>`;
  const boutonOubli = '<button class="btn btn-sm" id="oubli">Mot de passe oublié</button>';
  const texteOubli = () => `<p class="banner banner-warn">Choisissez un nouveau mot de passe : le fichier de Dropbox sera remplacé par les données de ${ici()}, et vos autres appareils demanderont ce nouveau mot de passe.</p>`;
  const formMotDePasse = existe => (existe
    ? `<p>${PR.donnees.vide ? 'Dernière étape. ' : 'Un autre appareil a déjà déposé des données. '}Tapez le mot de passe choisi sur ${PR.donnees.vide ? 'l\'ordinateur' : 'cet appareil'}.</p>
      <form id="formMdp" class="sync-form"><label for="s-mdp">Mot de passe de synchronisation</label>${champMdp('s-mdp', 'mdp', 'current-password')}<button class="btn btn-primary">Relier ${ici()}</button></form>${PR.donnees.vide ? '' : boutonOubli}`
    : `${oubli ? texteOubli() : ''}<p>Il protège le fichier déposé dans Dropbox et sera demandé une fois sur le téléphone. <b>Notez-le</b> : personne ne peut le retrouver. En cas d'oubli, vos données restent sur ${ici()} et vous pourrez en choisir un autre.</p>
      <form id="formMdp" class="sync-form"><label for="s-mdp">Mot de passe (12 caractères au moins)</label>${champMdp('s-mdp', 'mdp', 'new-password')}
        <label for="s-mdp2">Le même, une seconde fois</label>${champMdp('s-mdp2', 'mdp2', 'new-password')}
        <div class="sync-actions"><button class="btn btn-primary">Terminer</button><button type="button" class="btn" id="proposer">Proposer un mot de passe</button></div></form>`);
  const champMdp = (id, nom, auto) => `<input id="${id}" name="${nom}" type="password" autocomplete="${auto}" autocapitalize="none" spellcheck="false">`;
  const voirMdp = '<label class="check small"><input type="checkbox" data-voir> Afficher le mot de passe</label>';

  function brancherAbsente(root) {
    const f = (id, fn) => { const x = $(id, root); if (x) x.addEventListener('submit', e => { e.preventDefault(); fn(new FormData(x)); }); };
    const b = (id, fn) => { const x = $(id, root); if (x) x.addEventListener('click', fn); };
    b('#sansQr', () => { volet = 'sansqr'; redessiner(); });
    b('#recommencer', () => faire(async () => { await S.abandonner(); choix = null; oubli = false; volet = ''; }));
    b('#oubli', () => { oubli = true; erreur = ''; redessiner(); });
    f('#formCle', fd => faire(async () => {
      const cle = String(fd.get('cle')).trim();
      if (!PR.dropbox.cleValide(cle)) throw C.erreur('saisie', 'Cette clé ne ressemble pas à une « App key » : 15 lettres minuscules et chiffres environ.');
      await S.demander(cle);
    }));
    f('#formCode', fd => faire(async () => { if (!String(fd.get('code')).trim()) throw C.erreur('saisie', 'Coller le code affiché par Dropbox.'); await S.validerCode(fd.get('code')); }));
    f('#formMdp', fd => {
      faire(async () => {
        if (!fd.has('mdp2') && !C.nettoyer(fd.get('mdp'))) throw C.erreur('saisie', 'Taper le mot de passe.');
        await terminer(fd.has('mdp2') ? nouveauMdp(fd.get('mdp'), fd.get('mdp2')) : fd.get('mdp'), oubli ? 'oubli' : undefined);
      });
    });
    brancherMdp(root);
    brancherChoix(root, garder => faire(() => terminer(motDePasse, garder)));
  }
  /** Mot de passe choisi deux fois à l'identique, assez long. */
  function nouveauMdp(a, b) {
    const v = C.verifierMotDePasse(a);
    if (!v.ok) throw C.erreur('saisie', v.raison);
    if (v.valeur !== C.nettoyer(b)) throw C.erreur('saisie', 'Les deux mots de passe sont différents.');
    return v.valeur;
  }
  /** « Afficher le mot de passe » et « Proposer un mot de passe ». */
  function brancherMdp(root) {
    $$('form', root).filter(x => $('input[type=password]', x)).forEach(x => {
      ($('.sync-actions', x) || $('button', x)).insertAdjacentHTML('beforebegin', voirMdp);
      const champs = $$('input[type=password]', x), voir = $('[data-voir]', x), montrer = v => champs.forEach(c => { c.type = v ? 'text' : 'password'; });
      voir.addEventListener('change', () => montrer(voir.checked));
      const p = $('#proposer', x) || $('[data-proposer]', x);
      if (p) p.addEventListener('click', () => { const m = C.proposerMotDePasse(), vieux = $('#syncErreur'); erreur = ''; if (vieux) vieux.remove(); champs.forEach(c => { c.value = m; }); voir.checked = true; montrer(true); toast('Notez ce mot de passe avant de continuer'); });
    });
  }
  async function terminer(mdp, garder) {
    const r = await S.terminer(mdp, garder);
    if (r.choix) { choix = r.choix; motDePasse = mdp; return; }
    choix = null; motDePasse = ''; volet = ''; oubli = false;
    if (r.etat.phase === 'ok') toast(PR.donnees.vide ? 'Données reçues' : 'Synchronisation en place');
  }

  // --------------------------------------------------------------------- Deux jeux de données : lequel garder ?
  const decrireJeu = (titre, x) => `<div class="card"><h3>${titre}</h3><p>${x ? `${x.classes} classes, ${x.seances} séances` + (x.le ? `<br><span class="small muted">Dernière modification ${esc(quand(x.le))}, sur ${x.appareil === 'téléphone' ? 'le téléphone' : 'un ordinateur'}</span>` : '') : '<span class="muted">Données du dernier échange</span>'}</p>`;
  const jeuLocal = () => { const db = PR.store.snapshot(), n = c => PR.annees.toutes(db, c).length; return { classes: n('classes'), seances: n('seances'), le: (db.meta || {}).modifieLe, appareil: S.appareil() }; };
  const pageChoix = (distant, local) => `<div class="card"><h2>Quelles données garder ?</h2><p>Les données de ${ici()} et celles de Dropbox sont différentes. Celles que vous n'aurez pas choisies sont remplacées ; une copie de sécurité de ${ici()} est gardée.</p></div>
    <div class="grid two-cols-even">${decrireJeu('Dans Dropbox', distant)}<button class="btn btn-primary" data-garder="dropbox">Prendre celles de Dropbox</button></div>
      ${decrireJeu('Sur ' + ici(), local)}<button class="btn" data-garder="appareil">Garder celles de ${ici()}</button></div></div>`;
  function brancherChoix(root, fn) { $$('[data-garder]', root).forEach(x => x.addEventListener('click', () => { if (x.dataset.garder === 'dropbox' || confirmer('Les données de Dropbox, reçues aussi par vos autres appareils, seront remplacées par celles de ' + ici() + '. Continuer ?')) fn(x.dataset.garder); })); }

  // --------------------------------------------------------------------- Appareil relié
  function pageLiee(e, v) {
    if (v === 'motdepasse') return messageErreur() + `<div class="card"><h2>Mot de passe demandé</h2>${oubli ? texteOubli() + `<form id="formOubli" class="sync-form"><label for="s-mdp">Nouveau mot de passe (12 caractères au moins)</label>${champMdp('s-mdp', 'mdp', 'new-password')}
          <label for="s-mdp2">Le même, une seconde fois</label>${champMdp('s-mdp2', 'mdp2', 'new-password')}<div class="sync-actions"><button class="btn btn-primary">Valider</button><button type="button" class="btn" data-proposer>Proposer un mot de passe</button></div></form>`
      : `<p>${esc(e.message || 'Le mot de passe a été changé sur un autre appareil.')} Tapez le nouveau pour continuer ; vos données de ${ici()} sont intactes.</p>
        <form id="formNouveau" class="sync-form"><label for="s-mdp">Mot de passe de synchronisation</label>${champMdp('s-mdp', 'mdp', 'current-password')}<button class="btn btn-primary">Valider</button></form>${PR.donnees.vide ? '' : boutonOubli}`}</div>`;
    if (v === 'choix') return messageErreur() + pageChoix(e.distant, jeuLocal());
    if (v === 'erreurformat') return messageErreur() + `<div class="card"><h2>Fichier illisible</h2><p>Le fichier déposé dans Dropbox est abîmé ou a été remplacé. Vos données de ${ici()} sont intactes.</p>
      <button class="btn btn-primary" data-garder="appareil">Le remplacer par les données de ${ici()}</button></div>`;
    if (v !== 'normale') return messageErreur() + `<div class="card"><h2>${e.code === 'droits' ? 'Autorisations manquantes' : 'Autorisation à refaire'}</h2><p>${esc(e.message)}
      ${e.code === 'droits' ? 'Cochez-les sur le site de Dropbox (onglet Permissions, puis Save changes), et reliez de nouveau cet appareil.' : 'Elle a été annulée ou a expiré : reliez de nouveau cet appareil.'} Vos données de ${ici()} sont intactes.</p>
      <button class="btn btn-primary" id="relierDeNouveau">Relier de nouveau</button></div>`;
    return messageErreur() + installation() + `<div class="card sync-etat" id="syncEtat">${blocEtat(e)}</div>
      <div id="syncConflits"></div>
      ${tel() ? '' : blocTelephone()}
      <div class="grid two-cols-even"><div class="card"><h2>Derniers échanges</h2><div id="syncJournal"></div></div>
        <div class="card"><h2>Copies de sécurité</h2><p class="small muted">Une copie par jour, avant la première réception, gardée deux semaines sur ${ici()}.</p><div id="syncCopies"></div></div></div>
      ${reglages()}`;
  }
  /** Proposée sur le téléphone tant que l'application n'est pas sur l'écran d'accueil. */
  const installation = () => (PR.installation && PR.installation.proposable() ? `<div class="card sync-installer"><h2>Installer sur l'écran d'accueil</h2><p>L'application s'ouvrira comme les autres, même sans réseau.</p>
      ${PR.installation.directe() ? '<button class="btn btn-primary" id="installer">Installer</button>' : '<p>Dans Chrome : menu <b>⋮</b>, puis <b>Ajouter à l\'écran d\'accueil</b>, puis <b>Installer</b>.</p>'}</div>` : '');

  const adresseTel = () => ((PR.store.snapshot().reglages || {}).adresseTelephone || PR.serviceData.adresseTelephone || '');
  function blocTelephone() {
    const a = adresseTel();
    return `<div class="card" id="blocTel"><h2>Relier un téléphone</h2>
      ${codeVisible ? `<div class="sync-qr">${PR.qr.svg(S.lienTelephone(a), 'Code à scanner avec le téléphone')}<div><ol class="etapes-simples"><li>Ouvrez l'<b>appareil photo</b> du téléphone et visez ce code.</li><li>Touchez le lien proposé.</li><li>Tapez votre mot de passe de synchronisation.</li></ol>
          <p class="small muted">Ce code disparaît au bout de 3 minutes. Il donne accès au fichier chiffré : ne l'envoyez à personne.</p><button class="btn" id="masquerCode">Masquer le code</button></div></div>`
    : `<p>Un code s'affiche ici ; l'appareil photo du téléphone fait le reste.</p><button class="btn btn-primary" id="afficherCode"${a ? '' : ' disabled'}>Afficher le code</button>`}
      <details${a ? '' : ' open'}><summary class="small">Adresse de l'application du téléphone</summary><form id="formAdresse" class="sync-form"><input type="url" name="adresse" aria-label="Adresse de l'application du téléphone" value="${esc(a)}" placeholder="https://…"><button class="btn btn-sm">Enregistrer</button></form></details></div>`;
  }
  const reglages = () => `<details class="card" id="syncReglages"${volet === 'reglages' ? ' open' : ''}><summary>Réglages</summary>
      <dl class="fiche mt"><dt>Appareil</dt><dd>${tel() ? 'Téléphone' : 'Ordinateur'}</dd><dt>App key</dt><dd><code>${esc(S.cleApp())}</code></dd><dt>Fichier</dt><dd>${esc(PR.dropbox.FICHIER.slice(1))}, dans le dossier de l'application (« Applications » ou « Apps » dans votre Dropbox)</dd></dl>
      <h3 class="mt">Changer le mot de passe</h3><form id="formChanger" class="sync-form"><label for="s-n1">Nouveau mot de passe</label>${champMdp('s-n1', 'n1', 'new-password')}<label for="s-n2">Le même, une seconde fois</label>${champMdp('s-n2', 'n2', 'new-password')}
        <div class="sync-actions"><button class="btn">Changer</button><button type="button" class="btn" data-proposer>Proposer un mot de passe</button></div></form>
      <p class="small muted">Il sera demandé une fois sur vos autres appareils.</p>
      ${PR.donnees.vide ? `<h3 class="mt">Rendre ou changer de téléphone</h3><p class="small">Efface les données et la liaison de ce téléphone. Celles de l'ordinateur ne changent pas.</p><button class="btn btn-danger-ghost" id="effacer">Effacer ce téléphone</button>`
    : `<h3 class="mt">Téléphone perdu ou volé</h3><p class="small">Coupe l'accès à Dropbox pour tous les appareils : le téléphone ne recevra plus rien. Vous relierez ensuite cet ordinateur de nouveau (deux minutes). Les données déjà reçues restent sur le téléphone : effacez-le aussi à distance, depuis votre compte Google.</p><button class="btn btn-danger-ghost" id="revoquer">Couper l'accès</button>
      <h3 class="mt">Arrêter la synchronisation</h3><p class="small">Cet ordinateur garde ses données et n'échange plus.</p><button class="btn btn-danger-ghost" id="delier">Délier cet ordinateur</button>`}</details>`;

  function brancherLiee(root, v) {
    const b = (id, fn) => { const x = $(id, root); if (x) x.addEventListener('click', fn); };
    const f = (id, fn) => { const x = $(id, root); if (x) x.addEventListener('submit', ev => { ev.preventDefault(); fn(new FormData(x)); }); };
    b('#oubli', () => { oubli = true; erreur = ''; redessiner(); });
    if (v === 'normale') { brancherEtat($('#syncEtat', root)); listerJournal(); listerCopies(); }
    const r = $('#syncReglages', root); if (r) r.addEventListener('toggle', () => { volet = r.open ? 'reglages' : ''; });
    b('#afficherCode', () => { codeVisible = true; clearTimeout(minuterieCode); minuterieCode = setTimeout(masquerCode, DUREE_CODE); redessiner(); $('#blocTel').scrollIntoView({ block: 'nearest' }); });
    b('#masquerCode', masquerCode);
    b('#installer', () => PR.installation.installer().then(redessiner));
    // Sur l'ordinateur, la clé est connue : on arrive directement à l'autorisation
    const refaire = async fn => { const cle = S.cleApp(); await fn(); if (!PR.donnees.vide && cle) await S.demander(cle); };
    b('#relierDeNouveau', () => faire(() => refaire(() => S.delier(false))));
    b('#revoquer', () => { if (confirmer('Couper l\'accès à Dropbox pour tous les appareils ?')) faire(async () => { await refaire(S.revoquer); toast('Accès coupé'); }); });
    b('#delier', () => { if (confirmer('Arrêter la synchronisation sur cet ordinateur ? Ses données sont conservées.')) faire(() => S.delier(false)); });
    b('#effacer', () => { const reste = ['attente', 'horsligne', 'erreur'].includes(S.etat().phase) ? ' Attention : des changements n\'ont pas encore été envoyés, ils seront perdus.' : ''; if (confirmer('Effacer toutes les données de ce téléphone ?' + reste)) faire(async () => { await S.delier(true); volet = ''; toast('Téléphone effacé'); }); });
    f('#formAdresse', fd => {
      const a = String(fd.get('adresse')).trim();
      if (a && !/^https:\/\/[\w.-]+\//.test(a)) { erreur = 'Adresse attendue : https://…/'; redessiner(); return; }
      const db = PR.store.snapshot(), reglages = Object.assign({}, db.reglages, { adresseTelephone: a }); if (!a) delete reglages.adresseTelephone;
      PR.store.remplacer(Object.assign({}, db, { reglages })); toast('Adresse enregistrée'); redessiner();
    });
    f('#formNouveau', fd => faire(() => S.saisirMotDePasse(fd.get('mdp'))));
    f('#formOubli', fd => faire(async () => { await S.oublierMotDePasse(nouveauMdp(fd.get('mdp'), fd.get('mdp2'))); oubli = false; }));
    f('#formChanger', fd => faire(async () => {
      await S.changerMotDePasse(nouveauMdp(fd.get('n1'), fd.get('n2'))); toast('Mot de passe changé : le taper aussi sur vos autres appareils');
    }));
    brancherMdp(root);
    brancherChoix(root, garder => faire(() => S.choisir(garder)));
  }
  function masquerCode() { clearTimeout(minuterieCode); codeVisible = false; redessiner(); }

  async function listerJournal() {
    const j = await S.journal(), c = $('#syncConflits'), l = $('#syncJournal');
    if (!c || !l) return;
    const conflits = j.filter(x => x.conflit && !x.vu), autres = j.filter(x => !x.conflit).slice(0, 8);
    c.innerHTML = !conflits.length ? '' : `<div class="card sync-conflits"><h2>À vérifier (${conflits.length})</h2><p>La même information a été changée sur les deux appareils. La plus récente a été gardée.</p>
      <ul class="list">${conflits.map(x => `<li><b>${esc(x.objet)}</b><br>${esc(x.champ)} : <b>${esc(x.valeur)}</b><br><span class="muted">Sur l'autre appareil : ${esc(x.autre)}</span>
        <div class="sync-actions"><button class="btn btn-sm btn-primary" data-ok="${esc(x.id)}">C'est bon</button><button class="btn btn-sm" data-autre="${esc(x.id)}">Prendre l'autre</button></div></li>`).join('')}</ul></div>`;
    $$('[data-ok]', c).forEach(b => b.addEventListener('click', () => S.trancher(b.dataset.ok, false).then(listerJournal)));
    $$('[data-autre]', c).forEach(b => b.addEventListener('click', () => S.trancher(b.dataset.autre, true).then(ok => { toast(ok ? 'Autre valeur reprise' : 'Cette fiche n\'existe plus'); return ok ? null : S.trancher(b.dataset.autre, false); }).then(listerJournal)));
    l.innerHTML = !autres.length ? '<p class="muted small">Aucun échange pour le moment.</p>' : `<ul class="list compact">${autres.map(x => `<li><span class="small muted">${esc(quand(x.le))}</span><br>${x.info ? esc(x.info) : [x.recu && 'Reçu : ' + esc(x.recu), x.envoye && 'Envoyé : ' + esc(x.envoye)].filter(Boolean).join(' · ')}</li>`).join('')}</ul>`;
  }
  async function listerCopies() {
    const l = await S.copies(), z = $('#syncCopies');
    if (!z) return;
    z.innerHTML = !l.length ? '<p class="muted small">Aucune copie pour le moment.</p>' : `<ul class="list compact">${l.map(x => `<li class="sync-copie"><span>${esc(quand(x.le))}<br><span class="small muted">${esc(x.raison)}</span></span><button class="btn btn-sm" data-restaurer="${esc(x.le)}">Restaurer</button></li>`).join('')}</ul>`;
    $$('[data-restaurer]', z).forEach(b => b.addEventListener('click', () => {
      if (confirmer('Revenir aux données de cette copie ? Les changements faits depuis seront annulés sur tous vos appareils.')) S.restaurer(b.dataset.restaurer).then(ok => toast(ok ? 'Copie restaurée' : 'Copie introuvable'));
    }));
  }

  /** Lien du code QR ouvert sur un téléphone : l'autorisation est vérifiée, il ne reste que le mot de passe. */
  function accueillir(lien) {
    if (S.liee()) { toast('Cet appareil est déjà relié'); return; }
    faire(() => S.validerLien(lien));
  }

  PR.modules = PR.modules || {};
  PR.modules.synchronisation = { render, surEtat, saisie, accueillir };
})(window.PR = window.PR || {});
