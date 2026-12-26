/*
 * Aide : une réponse par sujet. La page Aide et le guide à imprimer (outils/guide/preparer.js) lisent ce même fichier.
 * **Mot** = libellé exact de l'application (tests/aide.test.js vérifie qu'il existe) ; « mot » = libellé de Windows, du téléphone ou de Dropbox.
 * page : écran concerné, pour le bouton « ? » ; ou : 'pc' ou 'tel' si le sujet ne sert que sur cet appareil. Aucun nom ni coordonnée ici.
 * Une phrase qui commence par [pc] ou [tel] n'est affichée que sur cet appareil ; le guide imprimé garde celles de l'ordinateur.
 */
(function (PR) {
  'use strict';

  const GROUPES = [
    { titre: 'Pour commencer', sujets: [
      { id: 'reperes', page: 'accueil', titre: 'Se repérer dans l\'application', mots: 'menu bouton couleur nuit jour theme heure pastille',
        etapes: ['À gauche, le menu : chaque ligne ouvre une page. Sur le téléphone, le bouton ☰ l\'affiche.',
          'En haut, le bouton **?** explique la page affichée, et ☾ passe à l\'affichage de nuit.',
          'La pastille du bouton ⇄ indique l\'état des échanges : verte, tout est à jour ; orange, des saisies attendent le réseau ; rouge, il y a quelque chose à faire.'],
        savoir: 'Tout s\'enregistre au fur et à mesure : il n\'y a rien à sauvegarder en quittant.' },
      { id: 'accueil', page: 'accueil', titre: 'Lire la page d\'accueil', mots: 'tableau de bord case chiffre prochaine alerte suite derniere fin liste',
        etapes: ['Chaque case du haut est un raccourci : cliquez dessus pour voir le détail.',
          '**À planifier / reportées** compte les séances sans date, et rappelle celles qui sont passées et restent à clôturer.',
          '**Alertes d\'affectation** signale un agent absent ce jour-là ou un binôme incomplet.',
          'Dessous, les **Prochaines séances** et le mois en cours. **Voir jusqu\'à la fin** affiche toutes les suivantes.'] },
      { id: 'icone', page: 'accueil', ou: 'pc', action: 'icone', titre: 'Mettre une icône sur le Bureau', mots: 'raccourci ouvrir trouver application bureau windows',
        etapes: ['Ouvrez **Aide**, puis ce sujet, et cliquez sur **Créer l\'icône**.',
          'Une fenêtre s\'ouvre sur le Bureau, avec le nom déjà écrit : cliquez sur « Enregistrer ».',
          'Sur le Bureau, un double-clic sur « Prévention routière » ouvre désormais l\'application.'],
        savoir: 'Le même bouton est proposé à la fin de chaque installation.' }
    ] },
    { titre: 'Les séances', sujets: [
      { id: 'programmer', page: 'seances', titre: 'Programmer une séance', mots: 'ajouter creer nouvelle date heure calendrier ferie vacances',
        etapes: ['Ouvrez **Séances** et cliquez sur **+ Nouvelle séance**. Depuis le **Calendrier**, cliquez sur le numéro du jour : la date est déjà remplie.',
          'Choisissez l\'école, la ou les classes, l\'action et le module.',
          'Indiquez la date, l\'heure et l\'équipe, puis cliquez sur **Enregistrer**.'],
        savoir: 'Sans date, la séance attend dans **À planifier**. Un week-end ou un jour férié est refusé ; l\'application prévient aussi pendant les vacances, ou si l\'équipe est déjà prise à cette heure.' },
      { id: 'calendrier', page: 'calendrier', titre: 'Utiliser le calendrier', mots: 'mois semaine jour ferie vacances scolaires deplacer',
        etapes: ['Choisissez **Mois** ou **Semaine**. Les flèches changent de période, **Aujourd\'hui** revient à la date du jour.',
          'Cliquez sur une séance pour l\'ouvrir et la modifier.',
          'Cliquez sur le numéro d\'un jour pour y créer une séance.'],
        savoir: 'Les vacances scolaires et les jours fériés sont signalés par une couleur et leur nom.' },
      { id: 'affecter', page: 'agents', titre: 'Placer des agents sur une séance', mots: 'affectation binome equipe disponible alerte',
        etapes: ['Ouvrez **Agents & équipes**, puis l\'onglet **Affectations**.',
          'Sur la ligne de la séance, cliquez sur **Affecter**.',
          'Cochez au moins deux agents. Ceux en gris ne sont pas en service ce jour-là.',
          'Cliquez sur **Enregistrer**.'] },
      { id: 'cloturer', page: 'suivi', titre: 'Après une séance : la clôturer', mots: 'realise fait terminer valider passee relancer statistiques',
        etapes: ['Ouvrez **Suivi des données**, puis l\'onglet **À relancer**.',
          'Sur la séance, cliquez sur **✓ Réalisé**, **↻ Reporté** ou **✕ Annulé**, selon ce qui s\'est passé.'],
        savoir: 'Le plus simple est de le faire sur le téléphone, en sortant de l\'école. Les statistiques et le bilan ne comptent que les séances clôturées.' },
      { id: 'reporter', page: 'seances', titre: 'Reporter ou annuler une séance', mots: 'deplacer changer date absence enseignant greve sortie',
        etapes: ['Ouvrez **Séances**. Sur la séance, cliquez sur **↻ Reporté** ou **✕ Annulé**.',
          'Dès que la nouvelle date est connue, cliquez sur **Modifier** : changez la date et mettez le statut **À venir**.',
          'Cliquez sur **Enregistrer**, puis vérifiez les agents : l\'équipe peut être de repos ce jour-là.'],
        savoir: 'Rien n\'est perdu : la séance garde l\'historique de ses changements.' },
      { id: 'feuille', page: 'suivi', titre: 'Imprimer la feuille de route', mots: 'planning semaine impression papier a4 equipe',
        etapes: ['Ouvrez **Suivi des données**, puis l\'onglet **Feuille de route**.',
          'Choisissez les deux dates, et une équipe si besoin. **Voir jusqu\'à la fin** va jusqu\'à la dernière séance.',
          'Cliquez sur **Imprimer (A4 paysage)**.'] }
    ] },
    { titre: 'Écoles, classes et agents', sujets: [
      { id: 'classe', page: 'ecoles', titre: 'Ajouter ou corriger une classe', mots: 'enseignant eleves effectif niveau telephone mail coordonnees ecole',
        etapes: ['Ouvrez **Écoles & classes** et cliquez sur l\'école.',
          'Cliquez sur **+ Ajouter une classe**, ou sur **Modifier** à côté de la classe.',
          'Remplissez le niveau, l\'effectif et l\'enseignant, puis cliquez sur **Enregistrer**.'],
        savoir: 'Une classe qui a des séances ne peut pas être supprimée : son historique est conservé.' },
      { id: 'absence', page: 'agents', titre: 'Noter l\'absence d\'un agent', mots: 'conge ca arret formation repos planning plusieurs jours vacances maladie malade',
        etapes: ['Ouvrez **Agents & équipes**, puis l\'onglet **Planning**.',
          'Cliquez sur la case de l\'agent, au premier jour de l\'absence.',
          'Choisissez le code. Pour plusieurs jours, indiquez le dernier dans **Jusqu\'au**.',
          'Cliquez sur **Enregistrer** : ses jours de repos ne changent pas.'],
        savoir: 'Les séances où cet agent était prévu passent en alerte sur l\'accueil. Pour une maladie, le code « ABS » suffit : le motif ne doit pas être écrit.' },
      { id: 'planning', page: 'donnees', titre: 'Reprendre le planning depuis Excel', mots: 'importer fichier tableau service mise a jour',
        etapes: ['Ouvrez **Import / Export** et cliquez sur **Choisir un fichier Excel**.',
          'Choisissez le fichier du planning : l\'application montre les mois qui ont changé.',
          'Laissez cochés ceux à reprendre, puis cliquez sur **Importer la sélection**.'] },
      { id: 'agent', page: 'agents', titre: 'Arrivée ou départ d\'un agent', mots: 'nouveau collegue mutation retraite equipe fiche grade telephone',
        etapes: ['Ouvrez **Agents & équipes**.',
          'Pour une arrivée, cliquez sur **+ Ajouter un agent** et choisissez son équipe.',
          'Pour un départ, ouvrez sa fiche, cliquez sur **Modifier** et décochez **Agent actif**.'],
        savoir: 'Les séances déjà faites par un agent parti restent comptées.' }
    ] },
    { titre: 'Documents et tableaux', sujets: [
      { id: 'confirmer', page: 'editions', titre: 'Confirmer une séance à un enseignant', mots: 'message mail courriel prevenir ecrire rappel',
        etapes: ['Ouvrez **Documents de l\'année**, puis l\'onglet **Messages aux enseignants**.',
          'Sous le nom de l\'enseignant, cliquez sur **Écrire un e-mail** ou sur **Copier le message**.',
          'Relisez, puis envoyez depuis votre messagerie. Rien ne part sans vous.'] },
      { id: 'editer', page: 'editions', titre: 'Imprimer un document ou l\'enregistrer en PDF', mots: 'interventions recapitulatif classes impression fichier envoyer',
        etapes: ['Ouvrez **Documents de l\'année** et choisissez l\'onglet voulu.',
          'Cliquez sur **Imprimer ou PDF**.',
          'Dans la fenêtre d\'impression, choisissez l\'imprimante, ou « Enregistrer au format PDF ».'] },
      { id: 'outil', page: 'documents', titre: 'Retrouver un support de séance', mots: 'powerpoint diaporama deroule bibliotheque diplome evaluation fichier ouvrir video',
        etapes: ['Ouvrez **Bibliothèque d\'outils** et tapez un mot dans la case de recherche.',
          'Cliquez sur le titre pour ouvrir le document.',
          '[pc] Pour modifier l\'original, cliquez sur **Copier le chemin**, puis collez-le dans la barre d\'adresse de l\'Explorateur.',
          '[tel] Sur le téléphone, le document s\'ouvre dans votre Dropbox : il faut du réseau.'],
        savoir: '[pc] Si aucun document ne s\'ouvre, cliquez sur **Dossier des documents** et indiquez où il se trouve sur cet ordinateur.' },
      { id: 'document', page: 'documents', titre: 'Importer un document (PDF, Word, photo…)', mots: 'ajouter joindre piece jointe fichier excel scanner numeriser telephone smartphone envoyer',
        etapes: ['Ouvrez **Bibliothèque d\'outils** et cliquez sur **Importer un document**.',
          '[pc] Choisissez un ou plusieurs fichiers. Sur le téléphone, les étapes sont les mêmes.',
          '[tel] Choisissez un ou plusieurs fichiers. Si le téléphone demande l\'accès à l\'appareil photo ou au micro, vous pouvez refuser. Une pièce jointe reçue par message doit d\'abord être enregistrée sur le téléphone.',
          'Vérifiez le titre, puis cliquez sur **Importer**.',
          'Le document est dans l\'onglet **Documents importés** : cliquez sur **Ouvrir** pour le lire.'],
        savoir: 'Il passe tout seul, chiffré, sur vos autres appareils. Pour l\'enlever partout, cliquez sur **Modifier**, puis sur **Supprimer le document**.' },
      { id: 'renouveler', page: 'documents', ou: 'pc', titre: 'Refaire un outil pour l\'année suivante', mots: 'modele reprendre ameliorer adapter nouvelle version powerpoint tableau evolution',
        etapes: ['Ouvrez **Bibliothèque d\'outils**, puis l\'onglet **Modèles du service**.',
          'Sur l\'outil, cliquez sur **Reprendre en** (l\'année suivante) : une fiche **À adapter** est créée, avec un lien vers l\'original.',
          'Ouvrez l\'original, améliorez-le et enregistrez-le sous un autre nom.',
          'Sur la nouvelle fiche, cliquez sur **Modifier**, indiquez ce fichier et choisissez l\'état **Prêt**.'],
        savoir: 'Toute l\'année, écrivez vos idées d\'amélioration dans les notes de l\'outil : vous les retrouverez sur sa fiche.' },
      { id: 'tableau', page: 'donnees', titre: 'Travailler sur le tableau Excel', mots: 'mobilipass exporter importer xlsx csv modifier',
        etapes: ['Ouvrez **Import / Export**, choisissez le tableau dans la liste et cliquez sur **Excel**.',
          'Modifiez-le dans Excel et enregistrez-le.',
          'De retour ici, cliquez sur **Choisir un fichier Excel** : les différences s\'affichent.',
          'Cochez ce qui doit être repris, puis cliquez sur **Importer la sélection**.'],
        savoir: 'L\'import ne supprime jamais rien, et vous pouvez l\'annuler juste après.' }
    ] },
    { titre: 'D\'une année à l\'autre', sujets: [
      { id: 'chiffres', page: 'statistiques', titre: 'Voir les statistiques', mots: 'graphique filtre trimestre action equipe module niveau',
        etapes: ['Ouvrez **Statistiques**. Les listes du haut limitent les chiffres à une période, une action ou une équipe.',
          'Sous un graphique, **Voir les chiffres** ouvre le tableau.',
          '**Exporter (Excel)** enregistre tous les tableaux dans un fichier.'] },
      { id: 'bilan', page: 'statistiques', titre: 'Faire le bilan de l\'année', mots: 'rapport hierarchie juin signature observations',
        etapes: ['Clôturez d\'abord les séances passées, dans **Suivi des données**.',
          'Ouvrez **Statistiques** et cliquez sur **Bilan annuel à imprimer**.',
          'Sous « Observations », cliquez sur **Rédiger** pour ajouter vos remarques.',
          'Cliquez sur **Imprimer ou PDF**.'] },
      { id: 'preparer', page: 'annees', titre: 'Préparer l\'année suivante', mots: 'rentree reconduire nouvelle annee scolaire copier classes confirmer',
        etapes: ['Ouvrez **Années scolaires** et cliquez sur le bouton **Préparer**, en haut.',
          'Décochez les classes qui ne continuent pas, puis validez. L\'année en cours reste intacte.',
          'Cliquez sur **Afficher cette année** pour y travailler.',
          'À la rentrée, corrigez l\'enseignant et l\'effectif de chaque classe marquée **à confirmer**.'] },
      { id: 'effacer', page: 'annees', titre: 'Effacer les noms d\'une année terminée', mots: 'rgpd donnees personnelles supprimer conservation enseignants',
        etapes: ['Ouvrez **Années scolaires**. Si l\'année terminée est affichée, affichez d\'abord une autre année.',
          'Sur l\'année terminée, cliquez sur **Effacer les données personnelles**.',
          'Lisez ce qui sera effacé, puis confirmez : c\'est définitif.'],
        savoir: 'Les classes, les effectifs, les séances et les statistiques sont conservés.' }
    ] },
    { titre: 'Téléphone et synchronisation', sujets: [
      { id: 'terrain', page: 'synchronisation', titre: 'Utiliser le téléphone dans une école', mots: 'reseau hors ligne connexion terrain wifi',
        etapes: ['Avant de partir, ouvrez une fois l\'application avec du réseau.',
          'Dans l\'école, elle fonctionne même sans réseau : vos saisies attendent dans le téléphone.',
          'Dès que le réseau revient, rouvrez-la : les saisies partent seules vers l\'ordinateur.'],
        savoir: 'Un document importé, ouvert une première fois sur le téléphone avec du réseau, reste ensuite lisible sans réseau.' },
      { id: 'relier', page: 'synchronisation', titre: 'Relier un téléphone', mots: 'qr code scanner nouveau appareil installer',
        etapes: ['Sur l\'ordinateur, ouvrez **Synchronisation**, cliquez sur **Relier un téléphone** et suivez les étapes, jusqu\'au carré noir et blanc.',
          'Sur le téléphone, ouvrez l\'appareil photo et visez le carré, sans prendre de photo. Touchez le lien qui apparaît. Si un autre navigateur que Chrome s\'ouvre, cliquez sur **Ouvrir dans Chrome**.',
          'Tapez votre mot de passe de synchronisation.',
          'Touchez **Installer** pour avoir l\'icône sur l\'écran d\'accueil.'],
        savoir: 'Ce carré donne accès à vos données chiffrées : ne le photographiez pas. S\'il a été vu, cliquez sur **Annuler ce code**.' },
      { id: 'chrome', page: 'synchronisation', ou: 'tel', titre: 'Passer l\'application dans Chrome', mots: 'avast firefox opera navigateur ouvre pas rien bloque',
        etapes: ['Ouvrez **Synchronisation** et cliquez sur **Ouvrir dans Chrome**. Si ce bouton n\'y est pas, ouvrez **Réglages** et cliquez sur **Passer dans Chrome**.',
          'Dans Chrome, tapez votre mot de passe de synchronisation, puis cliquez sur **Relier ce téléphone** et sur **Installer**.',
          'Quand Chrome affiche **Tout est à jour**, revenez dans l\'ancienne application et cliquez sur **Effacer cette copie**.',
          'Sur l\'écran d\'accueil, supprimez l\'ancienne icône : celle qui ouvre une page « Bienvenue ».'],
        savoir: 'À faire si l\'application s\'est ouverte dans Avast, Firefox ou un autre navigateur : ailleurs que dans Chrome, la liste de vos fichiers peut ne pas s\'ouvrir.' },
      { id: 'verifier', page: 'synchronisation', titre: 'Répondre au message « À vérifier »', mots: 'conflit deux appareils meme information',
        etapes: ['La même information a été changée sur les deux appareils : la plus récente a été gardée.',
          'Si elle est juste, cliquez sur **C\'est bon**.',
          'Sinon, cliquez sur **Prendre l\'autre**.'] },
      { id: 'perdu', page: 'synchronisation', titre: 'Téléphone perdu ou volé', mots: 'vol acces couper securite google',
        etapes: ['Sur l\'ordinateur, ouvrez **Synchronisation**. Dans **Téléphones autorisés**, cliquez sur **Couper son accès**.',
          'Effacez le téléphone à distance, avec le service « Localiser » de votre compte Google.',
          'Prévenez votre responsable et le délégué à la protection des données : ce téléphone contient des coordonnées d\'enseignants.'],
        savoir: 'S\'il n\'est pas dans la liste, ouvrez **Réglages** et cliquez sur **Couper tous les accès**, puis reliez de nouveau l\'ordinateur.' },
      { id: 'changer', page: 'synchronisation', titre: 'Changer de téléphone', mots: 'nouveau remplacer ancien rendre effacer',
        etapes: ['Sur l\'ancien téléphone, ouvrez **Synchronisation**, puis **Réglages**, et touchez **Effacer ce téléphone**.',
          'Sur le nouveau, suivez « Relier un téléphone ».',
          'Sur l\'ordinateur, dans **Téléphones autorisés**, coupez l\'accès de l\'ancien.'] },
      { id: 'motdepasse', page: 'synchronisation', titre: 'Mot de passe oublié', mots: 'perdu changer synchronisation',
        etapes: ['Sur l\'ordinateur déjà relié, ouvrez **Synchronisation**, puis **Réglages**.',
          'Sous **Changer le mot de passe**, tapez-en un nouveau deux fois et cliquez sur **Changer**.',
          'Notez-le sur papier, en lieu sûr. Il sera demandé une fois sur chaque autre appareil.'],
        savoir: 'Vos données ne sont pas perdues : elles sont toujours sur vos appareils.' }
    ] },
    { titre: 'Sauvegardes et mises à jour', sujets: [
      { id: 'sauvegarder', page: 'donnees', titre: 'Garder une sauvegarde', mots: 'copie exporter cle usb json securite',
        etapes: ['Ouvrez **Import / Export** et cliquez sur **Exporter les données**.',
          'Le fichier arrive dans « Téléchargements », avec la date du jour dans son nom.',
          'Rangez-le sur un support du service. Une fois par mois suffit.'],
        savoir: 'Ce fichier contient les coordonnées des enseignants : ne l\'envoyez à personne. Les documents importés n\'y sont pas : ils restent sur vos appareils et dans votre Dropbox.' },
      { id: 'restaurer', page: 'donnees', titre: 'Revenir en arrière après une erreur', mots: 'annuler recuperer perdu disparu copie restaurer',
        etapes: ['Pour une erreur récente, ouvrez **Synchronisation**. Dans **Copies de sécurité**, choisissez le jour et cliquez sur **Restaurer**.',
          'Sinon, ouvrez **Import / Export**, cliquez sur **Importer un fichier JSON** et choisissez votre sauvegarde.'],
        savoir: 'Tout ce qui a été saisi depuis cette copie est annulé, sur tous vos appareils.' },
      { id: 'version', page: 'accueil', ou: 'pc', titre: 'Installer une nouvelle version', mots: 'mise a jour telecharger installer numero',
        etapes: ['Téléchargez la page d\'installation reçue, puis double-cliquez dessus dans « Téléchargements ».',
          'Suivez les étapes affichées. Vos saisies sont copiées avant.',
          'Ouvrez l\'application : le nouveau numéro s\'affiche en bas du menu.'],
        savoir: 'Sur le téléphone, il n\'y a rien à faire : l\'application se met à jour seule quand on la ferme puis la rouvre avec du réseau.' },
      { id: 'ordinateur', page: 'donnees', ou: 'pc', titre: 'Changer d\'ordinateur', mots: 'nouveau pc remplacer copier dossier panne',
        etapes: ['Copiez tout le dossier de l\'application sur le nouvel ordinateur, avec une clé USB, ou reprenez l\'archive complète.',
          'Dans ce dossier, ouvrez « app », puis double-cliquez sur « index ».',
          'Ouvrez **Import / Export**, cliquez sur **Importer un fichier JSON** et choisissez votre dernière sauvegarde.',
          'Ouvrez **Synchronisation** et reliez ce nouvel ordinateur, avec le même mot de passe.'] }
    ] }
  ];

  /** Phrase destinée à cet appareil ? */
  const pourIci = (t, tel) => !(tel ? /^\[pc\] / : /^\[tel\] /).test(t || '');
  const SUJETS = GROUPES.flatMap(g => g.sujets.map(s => Object.assign({ groupe: g.titre }, s)));
  const simple = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’]/g, '\'').toLowerCase();
  /** Sujets utiles sur cet appareil, avec les phrases qui le concernent. */
  const pour = tel => SUJETS.filter(s => !s.ou || s.ou === (tel ? 'tel' : 'pc')).map(s => Object.assign({}, s, { etapes: s.etapes.filter(e => pourIci(e, tel)).map(e => adapter(e, tel)), savoir: s.savoir && pourIci(s.savoir, tel) ? adapter(s.savoir, tel) : '' }));
  /** Tous les mots cherchés doivent s'y trouver ; ceux dont le titre répond passent devant. */
  function chercher(texte, tel) {
    const mots = simple(texte).split(/[^a-z0-9]+/).filter(m => m.length > 1 && !/^(la|le|les|un|une|des|du|de|en|et|ou|je|comment|dans|sur|pour)$/.test(m)).map(m => (m.length > 4 ? m.replace(/(es|s|er|x)$/, '') : m));
    if (!mots.length) return pour(tel);
    const dans = (t, m) => simple(t).includes(m), note = s => mots.reduce((n, m) => n + (dans(s.titre, m) ? 3 : dans(s.mots, m) ? 2 : 0), 0);
    return pour(tel).filter(s => mots.every(m => dans([s.titre, s.mots, ...s.etapes, s.savoir].join(' '), m))).map(s => [note(s), s]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
  }
  /** Sur un téléphone, on touche ; on ne clique pas. */
  function adapter(texte, tel) { const t = texte.replace(/^\[(pc|tel)\] /, ''); return tel ? t.replace(/\b([Cc])liquez sur\b/g, (m, c) => (c === 'C' ? 'Touchez' : 'touchez')).replace(/\bcliquez dessus\b/g, 'touchez-la') : t; }

  PR.aide = { GROUPES, SUJETS, pour, chercher, adapter };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
