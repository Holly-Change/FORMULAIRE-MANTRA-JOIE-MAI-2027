/**
 * PORTAIL FESTIVAL : réglages, suivi des candidatures et emails
 *
 * Fichier à AJOUTER au projet Apps Script, à côté de Code.gs (Fichier > Nouveau > Script).
 *
 * INSTALLATION
 * 1. Coller ce code dans un nouveau fichier nommé Portail.
 * 2. Exécuter installerPortail() une fois et accepter les autorisations.
 * 3. Ouvrir le Sheet : 5 onglets sont créés (Réglages, Pôles, Suivi, Textes emails, Journal emails).
 * 4. Remplir Réglages et Pôles. Les emails restent en mode TEST tant que mode_envoi n'est pas REEL.
 *
 * FONCTIONNEMENT
 * - Dans l'onglet Suivi, changer un statut avec la liste déroulante PRÉPARE l'email (statut « À envoyer »).
 * - Rien ne part avant que la case « Envoyer l'email » de la ligne soit cochée (ou Portail > Envoyer les emails prêts).
 * - Changé d'avis ? Changer le statut à nouveau remplace l'email prêt, ou Portail > Annuler les emails prêts.
 * - Un email n'est jamais prêt s'il reste une information à compléter : l'erreur est écrite dans le Journal.
 * - Confirmé est refusé si la sélection, le dossier final ou le paiement ne sont pas en règle.
 * - Plus tard, l'interface organisateurs appellera les mêmes fonctions (changerStatut_).
 */

// =====================================================================
// 01. STRUCTURE DES ONGLETS
// =====================================================================
const P_TABS = { REGLAGES: 'Réglages', POLES: 'Pôles', SUIVI: 'Suivi', TEXTES: 'Textes emails', JOURNAL: 'Journal emails', CANDIDATURES: 'Candidatures', CONTRATS: 'Contrats à envoyer', TEXTES_POLE: 'Textes par pôle', LIENS: 'Liens dossier final', IBAN: 'Coordonnées bancaires' };

const COL_ENVOYER = "Envoyer l'email";
const SUIVI_HEADERS = ['id', 'Pôle', 'Projet', 'Formule', 'Prénom', 'Nom', 'Email', 'Sélection', 'Dossier final', 'Paiement', 'Confirmation', 'Dernier email', COL_ENVOYER, 'Alerte', 'Date du dernier email', 'Notes', 'Origine'];
// Pôles qui paient (décision de l'équipe). « Autre » est laissé vide : à confirmer.
const PAYANT_DEFAUT = { 'Artiste': 'NON', 'Atelier': 'NON', 'Bien-être': 'OUI', 'Artisan': 'OUI', "L'Antre deux mondes": 'OUI', 'Stand / Miam Miam': 'OUI' };
const POLES_HEADERS = ['Pôle', 'Ouvert', 'Payant', 'Montant', 'Montant duo', 'Lien HelloAsso', 'Référent', 'Email référent', 'Conditions (texte complet)', 'Description courte', 'Message si fermé', 'À préparer', 'Montant (option 2)', 'Lien HelloAsso (option 2)', 'Ouverture', 'Fermeture', 'Afficher le contact', 'Lien WhatsApp'];
// Une ligne par pôle, avec exactement autant de cases que de colonnes (Google Sheets refuse des lignes plus courtes que la plage).
function lignesPolesDefaut_() {
  return CATEGORIES.map(function (c) {
    const ligne = [c, 'OUI', PAYANT_DEFAUT[c] || ''];
    while (ligne.length < POLES_HEADERS.length) ligne.push('');
    return ligne;
  });
}
const JOURNAL_HEADERS = ['Date', 'id', 'Projet', 'Email du participant', 'Email', 'Mode', 'Statut', 'Détail', 'Objet', 'Texte'];   // Objet et Texte : ce qui est réellement parti, pour que l'équipe le relise dans la fiche

const SUIVI_LISTES = {
  'Formule': ['Individuel', 'Duo'],
  'Sélection': ['À étudier', 'Accepté', "Liste d'attente", 'Refusé', 'Confirmé', 'Désistement'],   // Confirmé et Désistement : surtout pour les bénévoles (aucun email n'y est rattaché)
  'Dossier final': ['Non reçu', 'Reçu', 'À compléter', 'Validé'],
  'Paiement': ['Non concerné', 'À vérifier', 'Vérifié'],
  'Confirmation': ['En attente', 'Confirmé']
};

// Quel statut déclenche quel email (clés de l'onglet Textes emails)
// Les bénévoles ont une ligne dans Suivi, comme les candidatures, avec ce nom à la place du pôle.
const POLE_BENEVOLE = 'Bénévole';

const EMAIL_PAR_STATUT = {
  'Sélection': { 'Accepté': 'acceptee', "Liste d'attente": 'attente', 'Refusé': 'refusee' },
  'Dossier final': { 'Reçu': 'final_recu' },
  'Confirmation': { 'Confirmé': 'confirmee' }
};

const HEBERGEMENT_ARTISTES_DEFAUT = 'Je dors en tente\nJe dors dans mon van\nJe souhaite bénéficier d’un lit (sous réserve de disponibilité)';
const REGLAGES_DEFAUT = [
  ['premier_jour', '2027-05-26', 'Premier jour du festival (AAAA-MM-JJ) : les jours proposés dans le Planning.'],
  ['dernier_jour', '2027-05-30', 'Dernier jour du festival (AAAA-MM-JJ).'],
  ['candidatures_ouvertes', 'OUI', 'OUI ou NON. NON affiche « fermé » à la place du formulaire de candidature.'],
  ['formulaire_final_ouvert', 'OUI', 'OUI ou NON, pour le formulaire final.'],
  ['benevoles_ouverts', 'OUI', 'OUI ou NON, pour le formulaire bénévoles.'],
  ['mode_envoi', 'TEST', 'TEST : tous les emails vont à email_test. REEL : envoi aux participants.'],
  ['email_test', '', 'Adresse qui reçoit les emails en mode TEST. Vide : le compte propriétaire du script.'],
  ['mot_de_passe_equipe', '', "Mot de passe de l'espace équipe. Vide : l'espace est fermé. Le changer déconnecte tout le monde."],
  ['logo_portail', '', "Logo du Portail Festival : nom d'un fichier du dépôt (ex. logo.png) ou adresse https complète."],
  ['image_accueil', '', "Grande image de l'accueil du Portail Festival : nom d'un fichier du dépôt (ex. accueil.jpg) ou adresse https complète."],
  ['lien_portail', 'https://holly-change.github.io/FORMULAIRE-MANTRA-JOIE-MAI-2027/equipe.html', "Adresse du Portail Festival, mise dans l'email récap de 8h."],
  ['recap_actif', 'OUI', "OUI ou NON. Email récap du matin pour chaque référente : rien n'est envoyé s'il n'y a pas de nouvelle candidature dans son pôle."],
  ['email_benevoles', '', "Facultatif : adresse qui reçoit les réponses des bénévoles (réponse à un email bénévole)."],
  ['code_partage_actif', 'OUI', "OUI : le code partagé du dossier final reste accepté, en plus du lien personnel. NON : seul le lien personnel reçu par email ouvre le dossier final."],
  ['contrat_obligatoire', 'OUI', "OUI : chaque personne doit déposer son contrat signé dans le formulaire final. NON : le dépôt devient facultatif."],
  ['nom_expediteur', 'Festival Mantra Joie', 'Nom affiché comme expéditeur.'],
  ['edition', 'Festival Mantra Joie 2027', 'Nom de l\'édition, utilisé dans les emails.'],
  ['lien_formulaire_final', '', 'Adresse de la page du formulaire final.'],
  ['lien_faq', '', 'Page FAQ.'],
  ['lien_infos_pratiques', '', 'Page Infos pratiques.'],
  ['emails_de_test', '', 'Adresses que tu peux utiliser autant de fois que tu veux pour tes essais, sans avertissement de doublon ni limite (une par ligne ou séparées par des virgules). Ton adresse de test, celles des référentes et des comptes sont déjà libres.'],
  ['iban_obligatoire', 'OUI', 'OUI : l\'IBAN est obligatoire pour les artistes et les Workshops (le versement se fait par virement). NON : il redevient facultatif.'],
  ['lien_whatsapp_benevoles', '', 'Facultatif : le groupe WhatsApp des bénévoles. La ligne apparaît dans l\'email de bienvenue des bénévoles, et disparaît si elle est vide.'],
  ['lien_whatsapp', '', 'Facultatif : la ligne est retirée de l\'email si vide (chaque pôle peut avoir son propre lien).'],
  ['modification_invite_limite_artiste', '', 'Date limite propre aux artistes (jj/mm/aaaa). Vide = la date générale.'],
  ['modification_invite_limite_atelier', '', 'Date limite propre aux workshops (jj/mm/aaaa). Vide = la date générale.'],
  ['modification_invite_limite', '21/05/2027', 'Date limite (jj/mm/aaaa) pour que les artistes et ateliers modifient leur accueil et leur invité depuis leur lien. Vide = sans limite.'],
  ['contact_fab', '', 'Responsable technique (artistes et ateliers), montré seulement dans le dossier final.'],
  ['date_reponses', '', 'Exemple : 10 janvier.'],
  ['date_limite_dossier', '', 'Date indicative.'],
  ['texte_donnees', '', "Texte affiché en entier avant la case d'acceptation sur l'utilisation des données personnelles."],
  ['message_ferme_candidatures', '', 'Message montré au public quand les candidatures sont fermées. Vide : message habituel.'],
  ['message_ferme_formulaire_final', '', 'Message montré au public quand le dossier final est fermé. Vide : message habituel.'],
  ['message_ferme_benevoles', '', 'Message montré au public quand les bénévoles sont fermés. Vide : message habituel.'],
  ['liste_doree', '', 'Liste dorée des bénévoles : un email, un téléphone ou un nom (prénom et nom) par ligne. Une étoile apparaît à côté de leur nom.'],
  ['liste_noire', '', 'Liste noire des bénévoles : un email, un téléphone ou un nom (prénom et nom) par ligne. Un carré noir apparaît à côté de leur nom.'],
  ['lien_dossier_images', '', "Adresse (https) du dossier Drive des visuels du festival : un bouton « Dossier images » apparaît dans le menu du Portail."],
  ['hebergement_artistes', HEBERGEMENT_ARTISTES_DEFAUT, "Hébergement des artistes dans le dossier final (étape « Tes documents », rubrique Hébergement) : un choix par ligne, réponse facultative. Vide = la question n'apparaît pas."]
];

// Messages montrés au public quand quelque chose est fermé (clairs, pour éviter les questions).
const MESSAGES_FERME_DEFAUT = {
  candidatures: 'Les candidatures sont fermées pour cette édition. Merci pour ton intérêt !',
  formulaire_final: 'Le dossier final est fermé pour le moment.',
  benevoles: 'Les candidatures de bénévoles sont fermées pour cette édition. Merci pour ton élan !'
};
const MESSAGE_POLE_FERME_DEFAUT = 'Les candidatures pour le pôle {pole} sont fermées pour cette édition. Merci pour ton intérêt !';
// Ligne courte sous chaque pôle sur la première page du formulaire (modifiable dans les Réglages du Portail).
const POLE_DESCRIPTION_DEFAUT = {
  'Artiste': 'Musique, chant, spectacle, DJ',
  'Atelier': 'Un atelier à animer',
  'Bien-être': 'Soins, massages, pratiques de bien-être',
  'Artisan': 'Créations à vendre sur un stand',
  "L'Antre deux mondes": '',
  'Stand / Miam Miam': 'Nourriture et boissons, food truck ou stand',
  'Autre': 'Ton projet ne rentre dans aucune case'
};
function messageFerme_(cle, reglages) {
  const r = reglages || lireReglages_();
  const perso = String(r['message_ferme_' + cle] || '').trim();
  const f = fenetreFermee_(r[cle + '_debut'], r[cle + '_fin']);
  if (String(r[cle + (cle === 'benevoles' ? '_ouverts' : (cle === 'candidatures' ? '_ouvertes' : '_ouvert'))] || 'OUI').trim().toUpperCase() !== 'NON') {
    if (f === 'pas_encore') return (cle === 'benevoles' ? 'Les candidatures bénévoles ouvrent le ' : (cle === 'formulaire_final' ? 'Le dossier final ouvre le ' : 'Les candidatures ouvrent le ')) + dateFr_(dateIso_(r[cle + '_debut'])) + '.';
    if (f === 'termine') return cle === 'formulaire_final' ? 'Le dossier final est terminé.' : 'Les candidatures sont terminées.';
  }
  return perso || MESSAGES_FERME_DEFAUT[cle];
}
function messagePoleFerme_(nom, p) {
  const raison = raisonFermeturePole_(p || {});
  if (raison === 'pas_encore') return 'Les candidatures du pôle ' + nomAffiche_(nom) + ' ouvrent le ' + dateFr_(dateIso_(p.ouverture)) + '.';
  if (raison === 'termine') return 'Les candidatures du pôle ' + nomAffiche_(nom) + ' sont terminées.';
  const perso = String((p && p.message_ferme) || '').trim();
  return (perso || MESSAGE_POLE_FERME_DEFAUT).replace(/\{pole\}/g, nomAffiche_(nom));
}
function descriptionPole_(nom, p) {
  const perso = String((p && p.description) || '').trim();
  return perso || POLE_DESCRIPTION_DEFAUT[nom] || '';
}

const TEXTES_DEFAUT = [
  ['recue', '{edition} • Nous avons bien reçu ta candidature 💌',
    "Bonjour {prenom},\n\n**Nous avons bien reçu ta candidature !** 💌\nMerci pour ta proposition « {projet} » dans le pôle {pole}.\n\nL'équipe va l'étudier. Les réponses sont prévues à partir du **{date_reponses}**.\nCet accusé de réception ne confirme pas encore ta participation.\n\nConditions et réponses aux questions fréquentes : [Ouvrir la FAQ]({lien_faq})\n\nÀ bientôt, 💛\n\nL'équipe {edition}\nUne question ? Contacte {contact_referent}."],
  ['acceptee', '{edition} • Ta candidature est retenue ! 🎉',
    "Bonjour {prenom},\n\n§candidate **Ta candidature est retenue !** 🎉\n§candidate Ta proposition « {projet} » est acceptée dans le pôle {pole}.\n§invitee **Ta place est confirmée !** 🎉\n§invitee Nous sommes heureux de t'accueillir dans le pôle {pole}.\n§facultatif **Intervention(s) retenue(s) :** {interventions_retenues}\n\n**En {nb_etapes} étapes :**\n§payant 1. Prépare tes documents (la liste est juste en dessous).\n§payant 2. Règle ta participation.\n§payant 3. Ouvre ton dossier et remplis-le avant le {date_limite}.\n§gratuit 1. Prépare tes documents (la liste est juste en dessous).\n§gratuit 2. Ouvre ton dossier et remplis-le avant le {date_limite}.\n\n**📋 À PRÉPARER AVANT D'OUVRIR TON DOSSIER**\n{a_preparer}\n§contrat Ton contrat personnel est joint à cet email : lis-le, puis signe-le en le faisant précéder de la mention « Lu et approuvé ».\n§contrat §autres Dépose-le ensuite signé dans ton dossier.\n§contrat §artiste Tu peux aussi le renvoyer signé par email à {contact_referent}.\n\n§payant **💳 RÈGLE TA PARTICIPATION : {montant}**\n§payant [Payer mon forfait]({lien_hello_asso})\n§payant Garde ta confirmation de paiement (capture d'écran ou PDF) : elle te sera demandée dans ton dossier.\n\n**📝 OUVRE TON DOSSIER**\n[Ouvrir mon dossier]({lien_final})\n⏰ Date limite de réception de ton dossier complet : **{date_limite}**. Besoin de plus de temps ? Contacte {contact_referent}.\n\nLes conditions : [Relire les conditions]({lien_faq})\n§payant Ta participation sera confirmée après vérification de ton dossier, de ton contrat signé et de ton paiement.\n§gratuit Ta participation sera confirmée après vérification de ton dossier et de ton contrat signé.\n\nÀ bientôt, 💛\n\nL'équipe {edition}"],
  ['attente', '{edition} • Ta candidature est en liste d\'attente ⏳',
    "Bonjour {prenom},\n\n**Ta candidature est en liste d'attente.** ⏳\nMerci pour ta proposition « {projet} ». Nous la plaçons pour le moment en liste d'attente pour le pôle {pole}.\n\nTa participation n'est pas encore confirmée.\nTu n'as rien à payer ni à compléter à ce stade.\nNous te contacterons si une place se libère.\n\nMerci pour ta patience 🌿\n\nL'équipe {edition}\nUne question ? Contacte {contact_referent}."],
  ['refusee', '{edition} • Réponse à ta candidature',
    "Bonjour {prenom},\n\nMerci d'avoir proposé « {projet} » pour le pôle {pole} et d'avoir pris le temps de préparer ta candidature.\n\n**Nous ne retenons pas ta proposition pour cette édition.**\n\nMerci pour ton intérêt pour le festival 💛\n\nL'équipe {edition}\nUne question ? Contacte {contact_referent}."],
  ['final_recu', '{edition} • Ton dossier final est bien reçu ✅',
    "Bonjour {prenom},\n\n**Nous avons bien reçu ton dossier final !** ✅\nMerci, c'est reçu pour « {projet} ».\n\n§payant L'équipe va vérifier ton dossier, ton contrat signé et ton paiement.\n§gratuit L'équipe va vérifier ton dossier et ton contrat signé.\nTu recevras ensuite un email de confirmation.\n\nCet email confirme la réception du formulaire, pas encore la validation définitive de ta participation.\n\n§facultatif ✏️ Un changement pour ton arrivée ou ton invité ? Tu peux modifier tes informations avec ton lien personnel : [Modifier mon arrivée ou mon invité]({lien_modif_invite})\n\nÀ bientôt, 💛\n\nL'équipe {edition}\nUne question ? Contacte {contact_referent}."],
  ['confirmee', '{edition} • Ta participation est confirmée ! 🌈',
    "Bonjour {prenom},\n\n**Ta participation est confirmée !** 🌈\nTout est validé pour « {projet} » dans le pôle {pole}.\n\n**📍 TOUTES LES INFOS PRATIQUES**\nAdresse et accès, arrivée et installation, véhicules et stationnement, matériel, électricité, camping, démontage et contacts :\n[Voir les infos pratiques]({lien_infos_pratiques})\n\n§facultatif Groupe WhatsApp (facultatif) : [Rejoindre le groupe]({lien_whatsapp})\n\nAu plaisir de te retrouver au festival, 💛\n\nL'équipe {edition}\nUne question ? Contacte {contact_referent}."],
  ['benevole_recue', '{edition} • Merci pour ta candidature de bénévole 💛',
    "Bonjour {prenom},\n\n**Merci pour ta candidature de bénévole !** 💛\nNous l'avons bien reçue.\n\nL'équipe va la lire avec attention et te répondra bientôt.\nCet accusé de réception ne confirme pas encore ta place dans l'équipe.\n\nÀ très vite !\nL'équipe du {edition} 🌈"],
  ['benevole_acceptee', '{edition} • Bienvenue dans l\'équipe des bénévoles ! 🎉',
    "Bonjour {prenom},\n\n**Bienvenue dans l'équipe des bénévoles !** 🎉\nNous sommes ravis de t'accueillir parmi nous.\n\nTu recevras bientôt les informations pratiques pour ton arrivée et ton pôle.\n§facultatif Groupe WhatsApp des bénévoles : [Rejoindre le groupe]({lien_whatsapp})\nMerci pour ton énergie 💛\n\nL'équipe du {edition} 🌈"],
  ['benevole_attente', '{edition} • Ta candidature de bénévole est en liste d\'attente ⏳',
    "Bonjour {prenom},\n\n**Ta candidature de bénévole est en liste d'attente.** ⏳\nMerci pour ton envie de donner un coup de main. Pour le moment, nous n'avons pas de place à te proposer, mais nous gardons ta candidature précieusement.\n\nSi une place se libère, nous te contactons.\n\nL'équipe du {edition} 🌈"],
  ['benevole_refusee', '{edition} • Réponse à ta candidature de bénévole',
    "Bonjour {prenom},\n\nMerci d'avoir proposé ton aide pour le festival.\n\n**Nous ne pouvons pas te proposer de place dans l'équipe pour cette édition.**\n\nMerci pour ton élan et ta générosité 💛\n\nL'équipe du {edition} 🌈"],
  ['invitation_nouvelle_edition', '{edition} • Tu es invité·e à candidater à nouveau 💛',
    "Bonjour {prenom},\n\n**Tu es invité·e à candidater à nouveau !** 💛\nMerci d'avoir fait partie d'une édition précédente. Nous préparons {edition} et nous serions heureux de te retrouver.\n\n**Comment faire ?**\n1. Ouvre ta candidature : [Ouvrir ma candidature]({lien_invitation})\n2. Tes informations sont déjà remplies : vérifie-les.\n3. Complète le reste, puis envoie.\n\nTu reçois ce message parce que tu as accepté d'être recontacté·e pour les prochaines éditions. Pour ne plus en recevoir, réponds simplement à cet email avec le mot STOP.\n\nL'équipe du {edition} 🌈"],
  ['benevole_contrat', '{edition} • Ton contrat de bénévolat ✍️',
    "Bonjour {prenom},\n\nVoici ton contrat de bénévolat, en pièce jointe. Lis-le, puis signe-le en le faisant précéder de la mention « Lu et approuvé ».\n\nQuand c'est signé, envoie-le ici (une photo ou un PDF suffit) :\n[Envoyer mon contrat signé]({lien_contrat_benevole})\n\nMerci pour ton énergie 💛\n\nL'équipe du {edition} 🌈"],
['benevole_planning', '{edition} • Ton planning de bénévole 📅',
    "Bonjour {prenom},\n\n§facultatif 📞 **Une question, un empêchement ? Écris à : {contact_benevoles}**\n\n**Voici ton planning de bénévole** 📅\n\n{planning}\n\nRendez-vous 15 minutes avant chaque créneau.\n\n📎 Le fichier joint ajoute tous tes créneaux à ton agenda (téléphone ou ordinateur), avec un rappel une heure avant.\n§facultatif Groupe WhatsApp des bénévoles : [Rejoindre le groupe]({lien_whatsapp})\n\nMerci pour ton énergie 💛\n\nL'équipe du {edition} 🌈"],
  ['completer_pole', '{edition} • Il nous manque quelques informations pour ton dossier',
    "Bonjour {prenom},\n\nTon dossier « {projet} » est maintenant dans le pôle {pole}, et ce pôle demande quelques informations en plus.\n\n**Il manque :**\n{liste_manquant}\n\nC'est rapide : ton lien personnel ouvre ton dossier et te montre seulement les questions qui manquent.\n\n[Compléter mon dossier]({lien_final})\n\nMerci 💛\nL'équipe du festival"],
  ['benevole_contrat_relance', '{edition} • Il manque ton contrat signé ✍️',
    "Bonjour {prenom},\n\nMerci encore de rejoindre l'équipe des bénévoles 💛\nIl nous manque ton contrat de bénévolat signé.\n\n[Envoyer mon contrat signé]({lien_contrat_benevole})\n\nC'est simple : une photo ou un PDF suffit.\n\nL'équipe du {edition} 🌈"],
];

// =====================================================================
// 02. INSTALLATION (à exécuter une fois)
// =====================================================================
function installerPortail() {
  reinitialiserMemosExecution_();
  const classeur = classeur_();
  creerOnglet_(classeur, P_TABS.REGLAGES, ['Clé', 'Valeur', 'Explication'], REGLAGES_DEFAUT);
  creerOnglet_(classeur, P_TABS.POLES, POLES_HEADERS, lignesPolesDefaut_());
  preparerOuvertPoles_(classeur.getSheetByName(P_TABS.POLES));
  const suivi = creerOnglet_(classeur, P_TABS.SUIVI, SUIVI_HEADERS, []);
  creerOnglet_(classeur, P_TABS.TEXTES, ['Clé', 'Objet', 'Corps'], TEXTES_DEFAUT);
  completerTextes_(classeur.getSheetByName(P_TABS.TEXTES));
  nettoyerTextesContrainte_(classeur.getSheetByName(P_TABS.TEXTES));
  ajouterContratAuxTextes_(classeur.getSheetByName(P_TABS.TEXTES));
  migrerAccepteeCourte_(classeur.getSheetByName(P_TABS.TEXTES));
  creerOnglet_(classeur, P_TABS.JOURNAL, JOURNAL_HEADERS, []);
  creerOnglet_(classeur, P_TABS.CANDIDATURES, CANDIDATURES_HEADERS, []);
  completerReglages_(classeur.getSheetByName(P_TABS.REGLAGES));
  try { remplirDossiersMedias(); } catch (errMedias) { Logger.log('Dossier Médias : ' + errMedias.message); }   // v3.95
  try {
    installerDeclencheurRecap_();
  } catch (errDeclencheur) {
    // Le reste de l'installation continue : on le dit clairement plutôt que de s'arrêter.
    Logger.log("Récap de 8h : déclencheur non créé. " + errDeclencheur.message);
    try { SpreadsheetApp.getActive().toast("Le récap de 8h n'a pas pu être programmé : " + errDeclencheur.message, 'Portail', 30); } catch (errToast) { /* facultatif */ }
  }
  suivi.getRange(2, 1, 998, SUIVI_HEADERS.length).clearDataValidations();
  Object.keys(SUIVI_LISTES).forEach(function (nom) {
    const colonne = SUIVI_HEADERS.indexOf(nom) + 1;
    const regle = SpreadsheetApp.newDataValidation().requireValueInList(SUIVI_LISTES[nom], true).setAllowInvalid(false).build();
    suivi.getRange(2, colonne, 998, 1).setDataValidation(regle);
  });
  const colonneEnvoyer = SUIVI_HEADERS.indexOf(COL_ENVOYER) + 1;
  suivi.getRange(2, colonneEnvoyer, 998, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
  if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'surSuiviModifie'; })) {
    ScriptApp.newTrigger('surSuiviModifie').forSpreadsheet(classeur).onEdit().create();
  }
  try { if (!eqChauffeActive_()) eqChauffeRegler_(true); } catch (errChauffe) { Logger.log('Chauffe : ' + errChauffe.message); }   // v3.109
  // Sauvegarde automatique chaque nuit (une seule fois : si le déclencheur existe, on n'y touche pas).
  try { if (!eqSauvegardeAutoActive_()) eqSauvegardeAutoRegler_(true); } catch (errSauv) { Logger.log('Sauvegarde automatique : ' + errSauv.message); }
  // Textes, tarifs, liens et référentes validés : appliqués une seule fois par version, sans clic (le bouton de Réglages reste pour plus tard).
  try {
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty(cleProp_('valeurs_validees')) !== ENGAGEMENTS_VERSION) {
      memoVider_();
      const r = eqValeursValideesAppliquer_();
      if (r.ok) props.setProperty(cleProp_('valeurs_validees'), ENGAGEMENTS_VERSION);
    }
  } catch (errVal) { Logger.log('Valeurs validées : ' + errVal.message); }
  try {
    archiverConditions_();
    const r = lireReglages_();
    const lien = String(r.lien_formulaire_final || '').trim();
    if (!lien || /script\.google\.com/.test(lien)) eqEcrireReglage_('lien_formulaire_final', 'https://holly-change.github.io/FORMULAIRE-MANTRA-JOIE-MAI-2027/');   // l'adresse du script n'ouvre aucune page
    const limite = String(r.date_limite_dossier || '').trim();
    if (!limite || /décembre/i.test(limite)) eqEcrireReglage_('date_limite_dossier', '31 janvier 2027');   // les contrats disent 31 janvier 2027
  } catch (errLiens) { Logger.log('Liens et dates : ' + errLiens.message); }
  try {
    const props2 = PropertiesService.getScriptProperties();
    corrigerConditionsPoles_();
    semerTextesAtelier_();
    corrigerTextesEmails_();
    if (props2.getProperty(cleProp_('code_partage_coupe')) !== '1') {
      if (String(lireReglages_().code_partage_actif || 'OUI').trim().toUpperCase() !== 'NON') eqEcrireReglage_('code_partage_actif', 'NON');
      props2.setProperty(cleProp_('code_partage_coupe'), '1');
    }
  } catch (errCode) { Logger.log('Code partagé : ' + errCode.message); }
  SpreadsheetApp.flush();
}

const TEXTES_ATELIER_DEFAUT = [
  ["recue", "{edition} • Nous avons bien reçu ta candidature 💌", "Bonjour {prenom},\n\n**Nous avons bien reçu ta candidature !** 💌\nMerci pour ta proposition « {projet} » dans le pôle {pole}.\n\nL'équipe va l'étudier. Les réponses sont prévues à partir du **{date_reponses}**.\nChaque personne recevra une réponse, quelle qu'elle soit.\nCet accusé de réception ne confirme pas encore ta participation.\n\nConditions et réponses aux questions fréquentes : [Ouvrir la FAQ]({lien_faq})\n\nÀ bientôt, 💛\n\nAwa, référente Workshops\nUne question ? Contacte {contact_referent}."],
  ["acceptee", "{edition} • Ta candidature est retenue ! 🎉", "Bonjour {prenom},\n\n§candidate **Ta candidature est retenue !** 🎉\n§candidate Ta proposition « {projet} » est acceptée dans le pôle {pole}.\n§invitee **Ta place est confirmée !** 🎉\n§invitee Nous sommes heureux de t'accueillir dans le pôle {pole}.\n§facultatif **Intervention(s) retenue(s) :** {interventions_retenues}\n\n**En {nb_etapes} étapes :**\n1. Prépare tes documents (la liste est juste en dessous).\n2. Ouvre ton dossier et remplis-le avant le {date_limite}.\n\n**📋 À PRÉPARER AVANT D'OUVRIR TON DOSSIER**\n{a_preparer}\n§contrat Ton contrat personnel est joint à cet email : lis-le, puis signe-le en le faisant précéder de la mention « Lu et approuvé ».\n§contrat Dépose-le ensuite signé dans ton dossier.\n\n**🧭 TON ARRIVÉE**\nSi tu viens seulement pour ton workshop, sans profiter de tout le festival, merci d'arriver au plus tard la veille, avant midi. Ce temps te permet de repérer ton espace, de rencontrer la régie et ta référente, et de sentir l'ambiance du festival.\n\n**📝 OUVRE TON DOSSIER**\n[Ouvrir mon dossier]({lien_final})\n⏰ Date limite de réception de ton dossier complet : **{date_limite}**.\n\nLes conditions : [Relire les conditions]({lien_faq})\nTa participation sera confirmée après vérification de ton dossier et de ton contrat signé.\n\nÀ bientôt, 💛\n\nAwa, référente Workshops"],
  ["attente", "{edition} • Ta candidature est en liste d'attente ⏳", "Bonjour {prenom},\n\nMerci pour ta proposition « {projet} ». Elle nous a touchés et nous la gardons précieusement en liste d'attente pour le pôle {pole}.\n\nLes places se confirment d'ici le 31 janvier 2027. Si une place se libère, à ce moment-là ou plus tard en cas d'annulation, nous reviendrons vers toi en priorité.\n\nMerci pour ta patience et ta confiance.\n\nÀ bientôt peut-être,\nAwa, référente Workshops"],
  ["refusee", "{edition} • Réponse à ta candidature", "Bonjour {prenom},\n\nMerci d'avoir proposé « {projet} » au Mantra Joie et d'avoir pris le temps de nous partager ta pratique.\n\nNous avons reçu de très belles propositions pour peu de places. Nos choix se font aussi selon l'équilibre du programme, les espaces et les horaires. Ta proposition n'est pas retenue pour l'édition 2027.\n\nCe choix ne dit rien de la valeur de ton travail. Nous serions heureux de te croiser au festival, ou de recevoir une nouvelle proposition de ta part pour une prochaine édition.\n\nAvec toute notre gratitude,\nAwa, référente Workshops"],
  ["final_recu", "{edition} • Ton dossier final est bien reçu ✅", "Bonjour {prenom},\n\n**Nous avons bien reçu ton dossier final !** ✅\nMerci, c'est reçu pour « {projet} ».\n\nL'équipe va vérifier ton dossier et ton contrat signé.\nTu recevras ta confirmation dans le mois qui suit.\n\nCet email confirme la réception du formulaire, pas encore la validation définitive de ta participation.\n\n§facultatif ✏️ Un changement pour ton arrivée ou ton invité ? Tu peux modifier tes informations avec ton lien personnel : [Modifier mon arrivée ou mon invité]({lien_modif_invite})\n\nÀ bientôt, 💛\n\nAwa, référente Workshops\nUne question ? Contacte {contact_referent}."],
  ["confirmee", "{edition} • Ta participation est confirmée ! 🌈", "Bonjour {prenom},\n\n**Ta participation est confirmée !** 🌈\nTout est validé pour « {projet} » dans le pôle {pole}.\n\n**📍 TOUTES LES INFOS PRATIQUES**\nAdresse et accès, arrivée et installation, véhicules et stationnement, matériel, électricité, camping, démontage et contacts :\n[Voir les infos pratiques]({lien_infos_pratiques})\n\n§facultatif Groupe WhatsApp (facultatif) : [Rejoindre le groupe]({lien_whatsapp})\n\nAu plaisir de te retrouver au festival, 💛\n\nAwa, référente Workshops\nUne question ? Contacte {contact_referent}."]
];
// Les emails du pôle Workshops (retouches d'Awa) : un texte propre au pôle, écrit UNE fois, seulement quand le pôle n'en a pas encore. Ensuite c'est le texte du Sheet (onglet « Textes par pôle ») qui compte : il se modifie dans les Réglages.
function semerTextesAtelier_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(cleProp_('textes_atelier_v354')) === '1') return;
  const feuille = creerOnglet_(classeur_(), P_TABS.TEXTES_POLE, ['Pôle', 'Clé', 'Objet', 'Texte'], []);
  const existant = {};
  if (feuille.getLastRow() >= 2) feuille.getRange(2, 1, feuille.getLastRow() - 1, 2).getValues().forEach(function (l) { existant[String(l[0]).trim() + '|' + String(l[1]).trim()] = true; });
  TEXTES_ATELIER_DEFAUT.forEach(function (t) {
    if (existant['Atelier|' + t[0]]) return;
    feuille.getRange(feuille.getLastRow() + 1, 1, 1, 4).setNumberFormat('@').setValues([['Atelier', t[0], t[1], t[2]]]);
  });
  props.setProperty(cleProp_('textes_atelier_v354'), '1'); memoVider_();
}
// « En 3 étapes » devient « En {nb_etapes} étapes » dans les textes d'acceptation déjà enregistrés (commun et par pôle), une seule fois.
function corrigerTextesEmails_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(cleProp_('textes_v354')) === '1') return;
  [[P_TABS.TEXTES, 0, 2], [P_TABS.TEXTES_POLE, 1, 3]].forEach(function (cfg) {
    const f = classeur_().getSheetByName(cfg[0]);
    if (!f || f.getLastRow() < 2) return;
    const lignes = f.getRange(2, 1, f.getLastRow() - 1, 4).getValues();
    lignes.forEach(function (l, i) {
      if (String(l[cfg[1]]).trim() !== 'acceptee' || String(l[cfg[2]]).indexOf('**En 3 étapes :**') < 0) return;
      f.getRange(i + 2, cfg[2] + 1).setNumberFormat('@').setValue(String(l[cfg[2]]).replace('**En 3 étapes :**', '**En {nb_etapes} étapes :**'));
    });
  });
  props.setProperty(cleProp_('textes_v354'), '1'); memoVider_();
}
// Les textes de conditions DÉJÀ dans le Sheet (appliqués avant) reçoivent les mêmes corrections que les textes validés, une seule fois.
// Chaque correction est une phrase précise : un texte écrit à la main ailleurs n'est pas touché. L'ancien texte est gardé dans l'onglet « Anciens textes de conditions ».
const ONGLET_ANCIENS_CONDITIONS = 'Anciens textes de conditions';
const PHRASE_NUITS_ARTISTES = '4 nuits sont prises en charge, les nuits des 26, 27, 28 et 29 mai 2027. La nuit du dimanche 30 mai est exclue.';
const PHRASE_REMUNERATION_ARTISTES = 'La rémunération est définie dans ton contrat et versée par virement entre le 2 et le 8 juin 2027.';
const PHRASE_ARRIVEE_ATELIER = "Si tu viens seulement pour ton workshop, sans profiter de tout le festival, merci d’arriver au plus tard la veille, avant midi. Ce temps te permet de repérer ton espace, de rencontrer la régie et ta référente, et de sentir l’ambiance du festival.";
const PHRASE_FIN_FESTIVAL = 'Le festival se termine le dimanche 30 mai à minuit.';
const PHRASES_WORKSHOPS_AWA = 'Les voyages sonores ne sont pas retenus : Mantra Joie est un festival de chant.\nChaque atelier doit se suffire à lui-même, sans suite en plusieurs parties. Si l’organisation souhaite doubler un atelier, elle en parle avec la personne au moment de la programmation.';
const PHRASE_REPAS_FOODTRUCK = 'Chaque food truck sélectionné proposant des repas s’engage à fournir une formule repas végétarien à 5 € à l’équipe du festival mentionnée ci-dessus.';
function corrigerTexteConditions_(nom, texte) {
  let t = String(texte || '');
  // La phrase « Le festival se termine le dimanche 30 mai à minuit. » ne doit apparaître qu'UNE fois (avec ou sans « 2027 ») : les répétitions sont retirées, la première reste.
  { let vue = false; t = t.replace(/\n?[ \t]*Le festival se termine le dimanche 30 mai(?: 2027)? à minuit\.[ \t]*/g, function (m) { if (!vue) { vue = true; return m; } return ''; }); }
  t = t.replace(/\\n/g, '\n');   // des « \n » visibles deviennent de vrais sauts de ligne
  t = t.replace(/(organisé par l[’']association Lyam en Marche),\s*2 rue de la Barrière,\s*34800 Clermont-l[’']Hérault\./g, '$1.');
  t = t.replace(/jusqu[’']à la clôture du festival,?\s*le 30 mai 2027 à 2[01]\s?h/g, 'jusqu’au 30 mai 2027 à 20 h');
  if (nom === "L'Antre deux mondes") t = t.replace(/(Forfait solo : 210 €)(?:, camping compris|, 5 nuits de camping incluses pour une personne)?\./, '$1, camping de 5 nuits compris pour une personne.');
  if (nom === 'Stand / Miam Miam') {
    t = t.replace(/\s*Les bénéficiaires n[’']ont pas à payer ces 5 ?€\.?/g, '');
    t = t.replace(/(Food trucks? repas : 550 € pour deux personnes)(?!, 5 nuits)\./, '$1, 5 nuits de camping incluses.');
    t = t.replace(/(Food trucks? desserts et glaces : 450 € pour deux personnes)(?!, 5 nuits)\./, '$1, 5 nuits de camping incluses.');
    if (t.indexOf(PHRASE_REPAS_FOODTRUCK) >= 0) { /* déjà corrigé */ }
    else if (/Chaque food truck[^.\n]*repas[^.\n]*\./.test(t)) t = t.replace(/Chaque food truck[^.\n]*repas[^.\n]*\./, PHRASE_REPAS_FOODTRUCK);
    else if (t.indexOf('formule repas végétarien à 5') < 0) t = t.replace(/\s+$/, '') + '\n\n' + 'REPAS POUR L’ÉQUIPE DU FESTIVAL\n' + PHRASE_REPAS_FOODTRUCK;
  }
  // Fin du festival : une phrase, juste après les dates, dans les textes des 6 pôles (pas les bénévoles, dont la page porte déjà ses conditions).
  if (['Artisan', 'Bien-être', "L'Antre deux mondes", 'Atelier', 'Stand / Miam Miam', 'Artiste'].indexOf(nom) >= 0 && t.indexOf(PHRASE_FIN_FESTIVAL) < 0 && /du 26 au 30 mai 2027[^.\n]*\./.test(t)) t = t.replace(/(du 26 au 30 mai 2027[^.\n]*\.)/, '$1\n' + PHRASE_FIN_FESTIVAL);
  // Workshops : les deux précisions d'Awa, après la ligne sur les interventions (si le texte a été réécrit sans cette ligne, on n'y touche pas).
  if (nom === 'Atelier' && t.indexOf('voyages sonores') < 0) {
    const ligneDuree = /^.*ne peut pas être choisie librement\.$/m.exec(t) || /^Chaque intervention workshop dure deux heures[^\n]*$/m.exec(t);
    if (ligneDuree) t = t.slice(0, ligneDuree.index + ligneDuree[0].length) + '\n' + PHRASES_WORKSHOPS_AWA + t.slice(ligneDuree.index + ligneDuree[0].length);
  }
  if (nom === 'Atelier') {
    if (t.indexOf('responsabilité civile') < 0 && t.indexOf('• fournir les documents complémentaires demandés ;') >= 0) t = t.replace('• fournir les documents complémentaires demandés ;', '• fournir ton attestation d’assurance responsabilité civile ;\n• fournir les documents complémentaires demandés ;');
    if (t.indexOf(PHRASE_ARRIVEE_ATELIER) < 0 && /\n• un pass invité[^\n]*/.test(t)) t = t.replace(/(\n• un pass invité[^\n]*)/, '$1\n' + PHRASE_ARRIVEE_ATELIER);
  }
  if (nom === 'Artiste') {
    if (t.indexOf(PHRASE_NUITS_ARTISTES) >= 0) { /* déjà corrigé : on ne touche plus */ }
    else if (/[^.\n]*(?:quatre|4)\s+nuits?[^.\n]*\./i.test(t)) t = t.replace(/[^.\n]*(?:quatre|4)\s+nuits?[^.\n]*\./i, PHRASE_NUITS_ARTISTES);
    else if (t.indexOf(PHRASE_NUITS_ARTISTES) < 0) t = t.replace(/\s+$/, '') + '\n\nHÉBERGEMENT\n' + PHRASE_NUITS_ARTISTES;
    if (t.indexOf(PHRASE_REMUNERATION_ARTISTES) >= 0) { /* déjà corrigé */ }
    else if (/[^.\n]*[Rr]émunération[^.\n]*\./.test(t)) t = t.replace(/[^.\n]*[Rr]émunération[^.\n]*\./, PHRASE_REMUNERATION_ARTISTES);
    else if (t.indexOf(PHRASE_REMUNERATION_ARTISTES) < 0) t = t.replace(/\s+$/, '') + '\n\nRÉMUNÉRATION\n' + PHRASE_REMUNERATION_ARTISTES;
  }
  return t;
}
function corrigerConditionsPoles_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(cleProp_('conditions_v355')) === '1') return;
  const tous = lirePolesTous_(), classeur = classeur_();
  CATEGORIES.forEach(function (nom) {
    const p = tous[normaliserNom_(nom)];
    if (!p) return;
    const avant = String(p.conditions || '');
    if (!avant.trim()) return;
    const apres = corrigerTexteConditions_(nom, avant);
    if (apres === avant) return;
    let sauve = classeur.getSheetByName(ONGLET_ANCIENS_CONDITIONS);
    if (!sauve) { sauve = classeur.insertSheet(ONGLET_ANCIENS_CONDITIONS); sauve.appendRow(['Date', 'Pôle', 'Ancien texte']); }
    sauve.appendRow([Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), nom, avant.slice(0, 45000)]);
    try { eqEcrirePole_(nom, { conditions: apres }); } catch (err) { Logger.log('Conditions ' + nom + ' : ' + err.message); }
  });
  props.setProperty(cleProp_('conditions_v355'), '1');
}

// Remet les colonnes d'un onglet existant dans l'ordre attendu, sans perdre les valeurs.
// Si un titre de colonne est inconnu, l'onglet n'est pas touché.
function aligner_(feuille, entetes) {
  if (feuille.getLastRow() < 1) return;
  const largeur = Math.max(feuille.getLastColumn(), entetes.length);
  const donnees = feuille.getRange(1, 1, feuille.getLastRow(), largeur).getValues();
  const anciens = donnees[0].map(function (v) { return String(v).trim(); });
  const connus = anciens.filter(function (v) { return v !== ''; });
  if (!connus.length || !connus.every(function (v) { return entetes.indexOf(v) >= 0; })) return;
  if (entetes.every(function (v, i) { return anciens[i] === v; })) return;
  const neuf = donnees.map(function (ligne, r) {
    return entetes.map(function (titre) {
      if (r === 0) return titre;
      const k = anciens.indexOf(titre);
      return k >= 0 ? ligne[k] : '';
    });
  });
  feuille.getRange(1, 1, neuf.length, entetes.length).setValues(neuf);
}

function creerOnglet_(classeur, nom, entetes, lignes) {
  let feuille = classeur.getSheetByName(nom);
  if (!feuille) feuille = classeur.insertSheet(nom);
  if (feuille.getLastRow() < 1) {
    feuille.getRange(1, 1, 1, entetes.length).setValues([entetes]);
    if (lignes.length) feuille.getRange(2, 1, lignes.length, entetes.length).setValues(lignes);
  }
  aligner_(feuille, entetes);
  feuille.getRange(1, 1, 1, entetes.length).setFontWeight('bold').setBackground('#5044d0').setFontColor('#ffffff');
  feuille.setFrozenRows(1);
  if (nom === P_TABS.TEXTES) feuille.getRange(2, 3, 20, 1).setWrap(true);
  return feuille;
}

// Ajoute à l'onglet Réglages les lignes qui manquent (sans toucher aux valeurs existantes).
function completerReglages_(feuille) {
  if (!feuille) return;
  const existantes = feuille.getLastRow() >= 2 ? feuille.getRange(2, 1, feuille.getLastRow() - 1, 1).getValues().map(function (l) { return String(l[0]).trim(); }) : [];
  REGLAGES_DEFAUT.forEach(function (ligne) {
    if (existantes.indexOf(ligne[0]) < 0) feuille.appendRow(ligne);
  });
}

// =====================================================================
// 03. LECTURE DES RÉGLAGES
// =====================================================================
// Lit TOUS les pôles en une seule lecture du Sheet (rapide). lirePole_ reste pour un pôle isolé.
function lirePolesTous_() { return memoLire_('poles', lirePolesTousBrut_); }
function lirePolesTousBrut_() {
  const sortie = {};
  try {
    const feuille = classeur_().getSheetByName(P_TABS.POLES);
    if (!feuille || feuille.getLastRow() < 2) return sortie;
    const donnees = feuille.getRange(1, 1, feuille.getLastRow(), Math.max(feuille.getLastColumn(), POLES_HEADERS.length)).getValues();
    const rang = {};
    donnees[0].forEach(function (titre, i) { rang[String(titre).trim()] = i; });
    const lire = function (ligne, titre) { return rang[titre] === undefined ? '' : ligne[rang[titre]]; };
    for (let i = 1; i < donnees.length; i++) {
      const l = donnees[i];
      sortie[normaliserNom_(l[0])] = { trouve: true, ouvert: lire(l, 'Ouvert'), payant: lire(l, 'Payant'), montant: lire(l, 'Montant'), montant_duo: lire(l, 'Montant duo'),
        lien: lire(l, 'Lien HelloAsso'), referent: lire(l, 'Référent'), email_referent: lire(l, 'Email référent'), conditions: lire(l, 'Conditions (texte complet)'),
        description: lire(l, 'Description courte'), message_ferme: lire(l, 'Message si fermé'), a_preparer: lire(l, 'À préparer'), montant2: lire(l, 'Montant (option 2)'), lien2: lire(l, 'Lien HelloAsso (option 2)'), ouverture: lire(l, 'Ouverture'), fermeture: lire(l, 'Fermeture'), afficher_contact: lire(l, 'Afficher le contact'), whatsapp: lire(l, 'Lien WhatsApp') };
    }
  } catch (err) { /* onglet absent */ }
  return sortie;
}
// Les adresses qu'on peut réutiliser sans fin pour tester : l'adresse de test, celles des référentes, des comptes, des bénévoles, et la liste « emails_de_test ».
function emailsLibres_() {
  const r = lireReglages_(), poles = lirePolesTous_(), libres = {};
  const ajouter = function (v) { String(v || '').split(/[,;\s]+/).forEach(function (x) { x = x.trim().toLowerCase(); if (/^\S+@\S+\.\S+$/.test(x)) libres[x] = true; }); };
  ajouter(r.email_test); ajouter(r.emails_de_test); ajouter(r.email_benevoles);
  Object.keys(poles).forEach(function (k) { ajouter(poles[k].email_referent); });
  try { eqComptesLire_().forEach(function (cp) { ajouter(cp.email); }); } catch (err) { /* pas de comptes */ }
  return libres;
}
function lireReglages_() { return memoLire_('reg', lireReglagesBrut_); }
function lireReglagesBrut_() {
  const reglages = {};
  try {
    const feuille = classeur_().getSheetByName(P_TABS.REGLAGES);
    if (!feuille || feuille.getLastRow() < 2) return reglages;
    feuille.getRange(2, 1, feuille.getLastRow() - 1, 2).getValues().forEach(function (l) { if (l[0]) reglages[String(l[0]).trim()] = l[1]; });
  } catch (err) { /* réglages absents : valeurs par défaut */ }
  return reglages;
}

function normaliserNom_(s) {
  return String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

function formaterMontant_(m) {
  const s = String(m == null ? '' : m).trim();
  return /^[0-9][0-9\s.,]*$/.test(s) ? s + ' €' : s;
}

function lirePole_(nom) {
  const vide = { trouve: false, ouvert: 'OUI', payant: '', montant: '', lien: '', referent: '', conditions: '', montant_duo: '', description: '', message_ferme: '', a_preparer: '', montant2: '', lien2: '', ouverture: '', fermeture: '', afficher_contact: '', whatsapp: '' };
  try {
    const feuille = classeur_().getSheetByName(P_TABS.POLES);
    if (!feuille || feuille.getLastRow() < 2) return vide;
    const donnees = feuille.getRange(1, 1, feuille.getLastRow(), Math.max(feuille.getLastColumn(), POLES_HEADERS.length)).getValues();
    const rang = {};
    donnees[0].forEach(function (titre, i) { rang[String(titre).trim()] = i; });
    const lire = function (ligne, titre) { return rang[titre] === undefined ? '' : ligne[rang[titre]]; };
    for (let i = 1; i < donnees.length; i++) {
      if (normaliserNom_(donnees[i][0]) === normaliserNom_(nom)) {
        const l = donnees[i];
        return { trouve: true, ouvert: lire(l, 'Ouvert'), payant: lire(l, 'Payant'), montant: lire(l, 'Montant'), montant_duo: lire(l, 'Montant duo'),
          lien: lire(l, 'Lien HelloAsso'), referent: lire(l, 'Référent'),
          email_referent: lire(l, 'Email référent'), conditions: lire(l, 'Conditions (texte complet)'),
          description: lire(l, 'Description courte'), message_ferme: lire(l, 'Message si fermé'), a_preparer: lire(l, 'À préparer'), montant2: lire(l, 'Montant (option 2)'), lien2: lire(l, 'Lien HelloAsso (option 2)'), ouverture: lire(l, 'Ouverture'), fermeture: lire(l, 'Fermeture'), afficher_contact: lire(l, 'Afficher le contact'), whatsapp: lire(l, 'Lien WhatsApp') };
      }
    }
  } catch (err) { /* pôle absent */ }
  return vide;
}

// Un pôle est ouvert sauf si la colonne Ouvert contient NON (vide = ouvert).
// Ouverture d'un pôle : l'interrupteur à la main ET, si elles sont renseignées, les dates (jour d'ouverture et jour de fermeture inclus, heure de Paris).
function jourParis_() { return Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd'); }
function dateIso_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd');
  const s = String(v == null ? '' : v).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}
function dateFr_(iso) {
  const mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const j = Number(iso.slice(8, 10));
  return j + (j === 1 ? 'er' : '') + ' ' + mois[Number(iso.slice(5, 7)) - 1] + ' ' + iso.slice(0, 4);
}
function fenetreFermee_(debutBrut, finBrut) {
  const auj = jourParis_(), debut = dateIso_(debutBrut), fin = dateIso_(finBrut);
  if (debut && auj < debut) return 'pas_encore';
  if (fin && auj > fin) return 'termine';
  return '';
}
function raisonFermeturePole_(p) {
  if (String(p.ouvert == null ? '' : p.ouvert).trim().toUpperCase() === 'NON') return 'manuel';
  return fenetreFermee_(p.ouverture, p.fermeture);
}
function poleOuvert_(p) { return raisonFermeturePole_(p) === ''; }
const CLES_FENETRE = { candidatures_ouvertes: 'candidatures', formulaire_final_ouvert: 'formulaire_final', benevoles_ouverts: 'benevoles' };
function ouvertGlobal_(cle, r) {
  if (String(r[cle] || 'OUI').trim().toUpperCase() === 'NON') return false;
  const pre = CLES_FENETRE[cle];
  return !pre || fenetreFermee_(r[pre + '_debut'], r[pre + '_fin']) === '';
}

// Remplit les cases vides de la colonne Ouvert avec OUI et ajoute la liste déroulante OUI/NON.
function preparerOuvertPoles_(feuille) {
  if (!feuille || feuille.getLastRow() < 2) return;
  const col = feuille.getRange(1, 1, 1, feuille.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); }).indexOf('Ouvert') + 1;
  if (col < 1) return;
  const zone = feuille.getRange(2, col, feuille.getLastRow() - 1, 1);
  zone.setValues(zone.getValues().map(function (l) { return [String(l[0]).trim() === '' ? 'OUI' : l[0]]; }));
  try { zone.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['OUI', 'NON'], true).setAllowInvalid(false).build()); } catch (err) { /* liste non posée */ }
}

// Ajoute les modèles manquants sans toucher à ceux que l'équipe a déjà modifiés.
function completerTextes_(feuille) {
  if (!feuille) return;
  const existantes = feuille.getLastRow() >= 2 ? feuille.getRange(2, 1, feuille.getLastRow() - 1, 1).getValues().map(function (l) { return String(l[0]).trim(); }) : [];
  TEXTES_DEFAUT.forEach(function (ligne) {
    if (existantes.indexOf(ligne[0]) < 0) feuille.appendRow(ligne);
  });
}
// Textes propres à un pôle (onglet « Textes par pôle »). Un texte absent d'ici utilise le texte commun de l'onglet « Textes emails ».
function lireTextesPole_() { return memoLire_('txp', lireTextesPoleBrut_); }
function lireTextesPoleBrut_() {
  const sortie = {};
  try {
    const f = classeur_().getSheetByName(P_TABS.TEXTES_POLE);
    if (!f || f.getLastRow() < 2) return sortie;
    f.getRange(2, 1, f.getLastRow() - 1, 4).getValues().forEach(function (l) {
      const pole = String(l[0]).trim(), cle = String(l[1]).trim();
      if (pole && cle && String(l[2]).trim() && String(l[3]).trim()) sortie[pole + '|' + cle] = { objet: String(l[2]), corps: String(l[3]) };
    });
  } catch (err) { /* onglet absent */ }
  return sortie;
}

function lireTextes_() { return memoLire_('txt', lireTextesBrut_); }
function lireTextesBrut_() {
  const textes = {};
  const feuille = classeur_().getSheetByName(P_TABS.TEXTES);
  if (!feuille || feuille.getLastRow() < 2) return textes;
  feuille.getRange(2, 1, feuille.getLastRow() - 1, 3).getValues().forEach(function (l) { if (l[0]) textes[String(l[0]).trim()] = { objet: l[1], corps: l[2] }; });
  return textes;
}

// =====================================================================
// 04. OUVERTURE ET FERMETURE DES FORMULAIRES
// =====================================================================
function estOuvert_(cle) {
  return ouvertGlobal_(cle, lireReglages_());
}

function etatOuverture_() {
  return {
    candidatures: estOuvert_('candidatures_ouvertes'),
    formulaire_final: estOuvert_('formulaire_final_ouvert'),
    benevoles: estOuvert_('benevoles_ouverts')
  };
}

// kind : 'volunteer', 'application' (candidature) ou autre (formulaire final)
function verifierOuverture_(kind) {
  const cle = kind === 'volunteer' ? 'benevoles_ouverts' : (kind === 'application' ? 'candidatures_ouvertes' : 'formulaire_final_ouvert');
  if (!estOuvert_(cle)) throw new Error(messageFerme_(kind === 'volunteer' ? 'benevoles' : (kind === 'application' ? 'candidatures' : 'formulaire_final')));
}

// =====================================================================
// 05. TEXTES : remplissage des {champs}
// Lignes commençant par §payant : gardées seulement pour un pôle payant. §gratuit : seulement pour un pôle non payant.
// Lignes commençant par §facultatif : retirées si un champ est vide.
// =====================================================================
function remplirTexte_(texte, vars, payant, artiste) {
  const manquants = [], optionnels = [];
  const sortie = [];
  String(texte || '').split('\n').forEach(function (ligne) {
    let garder = true, encore = true;
    while (encore) {
      encore = false;
      if (ligne.indexOf('§payant ') === 0) { if (!payant) garder = false; ligne = ligne.substring(8); encore = true; }
      else if (ligne.indexOf('§gratuit ') === 0) { if (payant) garder = false; ligne = ligne.substring(9); encore = true; }
      else if (ligne.indexOf('§artiste ') === 0) { if (!artiste) garder = false; ligne = ligne.substring(9); encore = true; }
      else if (ligne.indexOf('§autres ') === 0) { if (artiste) garder = false; ligne = ligne.substring(8); encore = true; }
      else if (ligne.indexOf('§contrat ') === 0) { if (!vars.__contrat) garder = false; ligne = ligne.substring(9); encore = true; }
      else if (ligne.indexOf('§invitee ') === 0) { if (!vars.__invitee) garder = false; ligne = ligne.substring(9); encore = true; }
      else if (ligne.indexOf('§candidate ') === 0) { if (vars.__invitee) garder = false; ligne = ligne.substring(11); encore = true; }
    }
    if (!garder) return;
    const facultatif = ligne.indexOf('§facultatif ') === 0;
    if (facultatif) ligne = ligne.substring(12);
    let vide = false, videOptionnel = false;
    const rempli = ligne.replace(/\{([a-z_]+)\}/g, function (m, cle) {
      const v = vars[cle];
      if (v === undefined || v === null || String(v).trim() === '') {
        vide = true;
        if (LIENS_FACULTATIFS[cle]) { videOptionnel = true; if (optionnels.indexOf(cle) < 0) optionnels.push(cle); }
        else if (!facultatif && manquants.indexOf(cle) < 0) manquants.push(cle);
        return m;
      }
      return String(v);
    });
    if ((facultatif && vide) || videOptionnel) return;
    sortie.push(rempli);
  });
  return { texte: sortie.join('\n').replace(/\n{3,}/g, '\n\n').trim(), manquants: manquants, optionnels: optionnels };
}

// =====================================================================
// 06. SUIVI : lecture, ajout, changement de statut
// =====================================================================
function entetesSuiviOk_(feuille) {
  const actuels = feuille.getRange(1, 1, 1, SUIVI_HEADERS.length).getValues()[0];
  return SUIVI_HEADERS.every(function (h, i) { return actuels[i] === h; });
}

// Chaque ligne doit avoir un id unique : sinon l'email part pour la mauvaise personne.
function reparerIds_(feuille) {
  const n = feuille.getLastRow() - 1;
  if (n < 1) return;
  const lignes = feuille.getRange(2, 1, n, SUIVI_HEADERS.length).getValues();
  const iPole = SUIVI_HEADERS.indexOf('Pôle'), iProjet = SUIVI_HEADERS.indexOf('Projet'), iEmail = SUIVI_HEADERS.indexOf('Email');
  const vus = {};
  lignes.forEach(function (l, i) {
    if (!String(l[iPole]).trim() && !String(l[iProjet]).trim() && !String(l[iEmail]).trim()) return;
    let id = String(l[0]).trim();
    if (!id || vus[id]) {
      const doublon = !!id;
      id = 'p' + Utilities.getUuid().replace(/-/g, '').substring(0, 8);
      feuille.getRange(i + 2, 1).setValue(id);
      if (doublon) majAlerte_(feuille, i + 2, "Cet identifiant était déjà utilisé par une autre ligne : un nouvel identifiant a été créé.");
    }
    vus[id] = true;
  });
}

// Message qui reste affiché dans la colonne Alerte jusqu'à la prochaine action réussie.
function majAlerte_(feuille, numeroLigne, message) {
  const cellule = feuille.getRange(numeroLigne, SUIVI_HEADERS.indexOf('Alerte') + 1);
  cellule.setValue(message || '');
  cellule.setFontColor(message ? '#C43D2B' : '#000000');
}

function feuilleSuivi_() {
  const feuille = classeur_().getSheetByName(P_TABS.SUIVI);
  if (!feuille) throw new Error('Onglet Suivi absent : exécuter installerPortail().');
  // Un onglet d'une version précédente (il lui manque seulement des colonnes récentes, comme « Origine ») est complété tout seul, sans rien perdre.
  if (MEMO_EXEC.suiviVerifie) return feuille;   // déjà vérifié dans cette exécution
  if (!entetesSuiviOk_(feuille)) {
    try { aligner_(feuille, SUIVI_HEADERS); } catch (errAligner) { Logger.log('Suivi : ' + errAligner.message); }
    if (!entetesSuiviOk_(feuille)) throw new Error("Les colonnes de l'onglet Suivi ne sont pas les bonnes : supprimer l'onglet Suivi puis relancer installerPortail.");
  }
  MEMO_EXEC.suiviVerifie = true;
  return feuille;
}

function lireLigneSuivi_(feuille, numero) {
  const valeurs = feuille.getRange(numero, 1, 1, SUIVI_HEADERS.length).getValues()[0];
  const ligne = { _row: numero };
  SUIVI_HEADERS.forEach(function (h, i) { ligne[h] = valeurs[i]; });
  return ligne;
}

// Première ligne dont la colonne id est vide (sous les titres).
function premiereLigneLibreSuivi_(feuille) {
  const total = feuille.getMaxRows();
  const ids = feuille.getRange(1, 1, total, 1).getValues();
  for (let i = 1; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === '') return i + 1;
  }
  feuille.insertRowsAfter(total, 50);
  return total + 1;
}

// Appelée par la réception des candidatures
function ajouterSuivi_(p, envoyerAccuse) {
  const feuille = feuilleSuivi_();
  const pole = lirePole_(p.pole);
  const benevole = p.pole === POLE_BENEVOLE;
  const payant = !benevole && String(pole.payant || '').toUpperCase() === 'OUI';
  const valeurs = { 'id': p.id, 'Pôle': p.pole, 'Projet': p.projet, 'Formule': p.formule || 'Individuel', 'Prénom': p.prenom, 'Nom': p.nom, 'Email': p.email,
    'Notes': p.notes || '', 'Origine': p.origine || '', 'Sélection': 'À étudier', 'Dossier final': benevole ? '' : 'Non reçu', 'Paiement': benevole ? '' : (payant ? 'À vérifier' : 'Non concerné'), 'Confirmation': benevole ? '' : 'En attente' };
  const ligne = SUIVI_HEADERS.map(function (nom) { return nom === COL_ENVOYER ? false : (valeurs[nom] === undefined ? '' : valeurs[nom]); });
  // Pas d'appendRow : les 998 lignes prévues (listes, cases) feraient atterrir la ligne tout en bas.
  const numero = premiereLigneLibreSuivi_(feuille);
  feuille.getRange(numero, 1, 1, ligne.length).setValues([ligne]);
  if (envoyerAccuse) {
    // L'accusé de réception est automatique : il part sans validation humaine.
    const prepare = preparerEmail_(benevole ? 'benevole_recue' : 'recue', lireLigneSuivi_(feuille, numero), false);
    if (prepare.ligneJournal && prepare.statut === 'À envoyer') envoyerLigneJournal_(prepare.ligneJournal);
    // v3.107 : liste noire globale. Le formulaire passe, l'accusé part, puis la personne passe sur « Refusé » (l'email de refus est PRÉPARÉ, jamais envoyé tout seul).
    try {
      if (eqListesBenevoles_().noire.length && eqMarqueBenevole_(p.email, [], eqListesBenevoles_().noire, { tel: p.tel, prenom: p.prenom, nom: p.nom, nomComplet: p.projet }) === 'noire') {
        const note = 'Liste noire : refusé automatiquement.';
        const courant = String(feuille.getRange(numero, SUIVI_HEADERS.indexOf('Notes') + 1).getValue() || '');
        feuille.getRange(numero, SUIVI_HEADERS.indexOf('Notes') + 1).setValue(courant ? courant + '\n' + note : note);
        changerStatut_(feuille, numero, 'Sélection', 'Refusé');
      }
    } catch (errNoire) { Logger.log('Liste noire : ' + errNoire.message); }
  }
}

function controleConfirmation_(ligne) {
  const payant = String(lirePole_(ligne['Pôle']).payant || '').toUpperCase() === 'OUI';
  // v3.82 : chaque refus dit OÙ agir (Suivi de dossier, quel champ, quelle valeur). Le Portail y ajoute un bouton « Aller au champ ».
  if (ligne['Sélection'] !== 'Accepté') return 'Dans Suivi de dossier, mets le champ « Sélection » sur « Accepté ».';
  if (ligne['Dossier final'] !== 'Validé') return 'Dans Suivi de dossier, mets le champ « Dossier final » sur « Validé » (après avoir vérifié le dossier).';
  if (payant && ligne['Paiement'] !== 'Vérifié') return 'Dans Suivi de dossier, mets le champ « Paiement » sur « Vérifié » (après avoir vérifié la preuve de paiement).';
  return '';
}

// Point d'entrée commun : la liste déroulante du Sheet et la future interface passent par ici.
// Retourne { ok, message }.
function changerStatut_(feuille, numero, piste, valeur) {
  const colonne = SUIVI_HEADERS.indexOf(piste) + 1;
  if (!colonne) return { ok: false, message: 'Statut inconnu : ' + piste };
  const ancienne = feuille.getRange(numero, colonne).getValue();
  if (piste === 'Confirmation' && valeur === 'Confirmé') {
    const ligne = lireLigneSuivi_(feuille, numero);
    const refus = controleConfirmation_(ligne);
    if (refus) {
      feuille.getRange(numero, colonne).setValue(ancienne || 'En attente');
      majAlerte_(feuille, numero, 'Confirmation refusée. ' + refus);
      return { ok: false, message: 'Confirmation refusée. ' + refus };
    }
  }
  feuille.getRange(numero, colonne).setValue(valeur);
  const cle = cleEmailPour_(lireLigneSuivi_(feuille, numero), piste, valeur);
  let resultat = { ok: true, message: 'Statut enregistré.' };
  if (cle) {
    const prepare = preparerEmail_(cle, lireLigneSuivi_(feuille, numero), false);
    resultat = { ok: prepare.statut !== 'Erreur', message: messagePrepare_(cle, prepare) };
  }
  if (piste === 'Sélection') etiquetterAvecAlerte_(feuille, numero, lireLigneSuivi_(feuille, numero), valeur);
  return resultat;
}

function messagePrepare_(cle, prepare) {
  if (prepare.statut === 'Erreur') return 'Email ' + cle + ' impossible : ' + prepare.detail;
  return 'Email ' + cle + ' prêt. Coche la case « Envoyer l\'email » sur la ligne pour l\'envoyer.';
}

// Déclencheur installable : changement d'une cellule dans l'onglet Suivi
function surSuiviModifie(e) {
  // Le Sheet modifié dit de quelle édition il s'agit (sans cela, une modification dans l'édition 2 serait lue dans l'édition 1).
  EDITION_COURANTE = null; memoDebut_();
  try { const ed = editionsLire_().filter(function (x) { return x.sheetId === e.source.getId(); })[0]; if (ed) choisirEdition_(ed.id); } catch (errEd) { Logger.log('Édition du Sheet : ' + errEd.message); }
  try { cacheViderTout_(); } catch (errCache) { /* le cache expire seul */ }   // v3.113 : une modification à la main vide le cache partagé
  const plage = e.range;
  const feuille = plage.getSheet();
  if (feuille.getName() !== P_TABS.SUIVI || plage.getRow() < 2) return;
  if (!entetesSuiviOk_(feuille)) { e.source.toast("Les colonnes de Suivi ne sont pas les bonnes : supprimer l'onglet Suivi puis relancer installerPortail.", 'Portail', 15); return; }
  reparerIds_(feuille);
  if (plage.getNumRows() > 1 || plage.getNumColumns() > 1) return;
  const numero = plage.getRow();
  const piste = feuille.getRange(1, plage.getColumn()).getValue();
  if (piste === COL_ENVOYER) {
    if (String(e.value).toUpperCase() !== 'TRUE') return;
    const resultat = envoyerPourLigne_(lireLigneSuivi_(feuille, numero));
    plage.setValue(false);
    if (!resultat) majAlerte_(feuille, numero, "Aucun email prêt pour cette ligne. Change d'abord un statut.");
    e.source.toast(resultat ? 'Email : ' + resultat.statut + (resultat.detail ? ' (' + resultat.detail + ')' : '') : "Aucun email prêt pour cette ligne.", 'Portail', 10);
    return;
  }
  if (!SUIVI_LISTES[piste] || !e.value) return;
  const ligne = lireLigneSuivi_(feuille, numero);
  if (piste === 'Confirmation' && e.value === 'Confirmé') {
    const refus = controleConfirmation_(ligne);
    if (refus) {
      plage.setValue(e.oldValue || 'En attente');
      majAlerte_(feuille, numero, 'Confirmation refusée. ' + refus);
      e.source.toast('Confirmation refusée. ' + refus, 'Portail', 10);
      return;
    }
  }
  const cle = cleEmailPour_(ligne, piste, e.value);
  if (cle) {
    const prepare = preparerEmail_(cle, ligne, false);
    e.source.toast(messagePrepare_(cle, prepare), 'Portail', 10);
  }
  if (piste === 'Sélection') etiquetterAvecAlerte_(feuille, numero, ligne, e.value);
}

// Où se trouve chaque champ manquant (pour des messages d'erreur lisibles)
const EMPLACEMENT_CHAMP = {
  prenom: 'la fiche (Prénom)', email: 'la fiche (Email)', projet: 'la fiche (Projet)', pole: 'la fiche (Pôle)',
  montant: 'Réglages, le pôle, onglet Infos : Montant', lien_hello_asso: 'Réglages, le pôle, onglet Infos : Lien de paiement',
  conditions_pole: 'Réglages, le pôle, onglet Infos : Conditions de participation', contact_referent: 'Réglages, le pôle, onglet Infos : Nom et Email de la référente',
  edition: 'Réglages, Administration : Nom de l’édition', lien_final: 'Réglages, Général, Dates et liens : Lien du formulaire du dossier final',
  date_limite: 'Réglages, Général, Dates et liens : Date limite du dossier final', date_reponses: 'Réglages, Général, Dates et liens : Date des réponses',
  lien_faq: 'Réglages, Général, Dates et liens : Lien de la FAQ', lien_infos_pratiques: 'Réglages, Général, Dates et liens : Lien des infos pratiques',
  lien_whatsapp: 'Réglages, le pôle, onglet Infos : Lien du groupe WhatsApp', a_preparer: 'Réglages, le pôle, onglet À fournir'
};
// Liens facultatifs : s'ils manquent, la ligne disparaît de l'email et le Portail le signale par une simple note (jamais un blocage).
const LIENS_FACULTATIFS = { lien_faq: 'Lien de la FAQ', lien_infos_pratiques: 'Lien des infos pratiques', lien_whatsapp: 'Lien du groupe WhatsApp' };

// =====================================================================
// 07. EMAILS : préparer, confirmer, envoyer
// Statuts du Journal : À envoyer, Envoyé, Erreur, En attente (limite Google), Ignoré, Annulé
// =====================================================================
// Liste « à préparer » de l'email d'acceptation : celle de la référente (Réglages > Pôles) ou, à défaut, une liste de départ adaptée au pôle.
function listeAPreparerDefaut_(pole, payant) {
  // v3.90 : la liste suit exactement ce que le formulaire final demande à chaque pôle (index.html : afficherDocuments, lireTechnique, accueil).
  const l = ['• Ton contrat signé (PDF ou photo)'];
  if (payant) l.push("• Ta preuve de paiement HelloAsso (PDF ou capture d'écran)");
  if (pole !== 'Artiste') l.push("• Ton attestation d'assurance responsabilité civile (PDF ou photo), ou une phrase qui explique pourquoi tu n'en as pas");
  if (pole === 'Stand / Miam Miam') l.push("• Ton justificatif d'hygiène alimentaire (PDF ou photo), ou une phrase qui explique pourquoi tu en es exempté·e");
  if (IBAN_POLES.indexOf(pole) >= 0) l.push('• Ton IBAN (le paiement se fait uniquement par virement bancaire)');
  l.push("• Ta photo principale, et jusqu'à 6 photos en plus");
  l.push('• Ton titre, ta phrase courte, ton texte de présentation et ta bio');
  l.push('• Tes liens : site, réseaux, vidéo');
  if (pole === 'Artiste' || pole === 'Atelier') {
    l.push('• Ton accueil : date et heure d’arrivée, transport, date et heure de départ, repas');
    l.push('• Ton invité si tu viens avec quelqu’un : nom, prénom, téléphone, dates d’arrivée et de départ');
    l.push('• Tes besoins techniques : durée, nombre de personnes, son, et ta fiche technique en PDF si tu en as une');
  } else {
    l.push('• Ton espace : largeur et profondeur souhaitées, électricité dont tu as besoin');
  }
  return l.join('\n');
}
function texteAPreparer_(pole, info, payant) {
  const perso = String((info && info.a_preparer) || '').trim();
  return perso || listeAPreparerDefaut_(pole, payant);
}

// Contrat personnel de chaque personne : un fichier privé par candidature, rangé dans le Drive, listé dans l'onglet « Contrats à envoyer ».
function contratObligatoire_() {
  return String(lireReglages_().contrat_obligatoire || 'OUI').trim().toUpperCase() !== 'NON';
}
function lireContratPersonne_(id) {
  const f = classeur_().getSheetByName(P_TABS.CONTRATS);
  if (!f || f.getLastRow() < 2) return null;
  const l = f.getRange(2, 1, f.getLastRow() - 1, 5).getValues();
  for (let i = 0; i < l.length; i++) if (String(l[i][0]) === String(id)) return { id: String(id), nom: String(l[i][2]), fichierId: String(l[i][3]), date: String(l[i][4]), ligne: i + 2 };
  return null;
}
// Pour l'email d'acceptation : joint le contrat de la personne, ou retourne la phrase qui explique ce qui manque (l'envoi est alors bloqué).
function preparerContratJoint_(cle, ligne, email) {
  if (cle !== 'acceptee' && cle !== 'benevole_acceptee') return '';   // l'email d'acceptation des bénévoles a sa propre clé
  if (/@example\.org$/i.test(String(ligne['Email'] || ''))) return '';
  const c = lireContratPersonne_(ligne['id']);
  if (!c) return (cle === 'acceptee' && contratObligatoire_()) ? "Le contrat de cette personne n'est pas encore ajouté. Ajoute-le sur sa fiche (carte « Contrat à envoyer »), puis envoie l'email." : '';
  try { email.options.attachments = [DriveApp.getFileById(c.fichierId).getBlob()]; }
  catch (err) { return 'Le contrat de cette personne est introuvable dans le Drive. Ajoute-le à nouveau sur sa fiche.'; }
  return '';
}

// =====================================================================
// LIEN PERSONNEL DU DOSSIER FINAL
// Chaque candidature acceptée reçoit un lien personnel (jeton aléatoire de 40 caractères). Le dossier final s'ouvre déjà rempli et
// se rattache tout seul à la bonne candidature. Les jetons sont dans l'onglet « Liens dossier final ».
// =====================================================================
// =====================================================================
// IBAN (artistes et Workshops) : demandé dans le dossier final, rangé à part (onglet « Coordonnées bancaires »),
// jamais dans les fiches, les emails, les documents ni les onglets de participants. Consultable seulement avec le mot de passe administrateur.
// =====================================================================
const IBAN_POLES = ['Artiste', 'Atelier'];
const IBAN_OBLIGATOIRE = ['Artiste', 'Atelier'];
function ibanObligatoire_(pole) { return IBAN_OBLIGATOIRE.indexOf(pole) >= 0 && String(lireReglages_().iban_obligatoire || 'OUI').trim().toUpperCase() !== 'NON'; }   // le versement se fait par virement : l'IBAN est demandé et obligatoire pour ces deux pôles
function ibanNormaliser_(s) { return String(s || '').replace(/[\s.-]+/g, '').toUpperCase(); }
// Contrôle de forme : pays + clé (modulo 97), comme le font les banques. Ne prouve pas que le compte existe.
function ibanValide_(iban) {
  const s = ibanNormaliser_(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const reordonne = s.slice(4) + s.slice(0, 4);
  let reste = 0;
  for (let i = 0; i < reordonne.length; i++) {
    const c = reordonne.charAt(i);
    const valeur = /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c;
    for (let j = 0; j < valeur.length; j++) reste = (reste * 10 + Number(valeur.charAt(j))) % 97;
  }
  return reste === 1;
}
function ibanFormater_(iban) { return ibanNormaliser_(iban).replace(/(.{4})/g, '$1 ').trim(); }
// Accueil et invité (artistes et ateliers), demandés dans le dossier final. Même règles que le formulaire ; le résultat est un texte lisible, rangé dans une seule colonne.
function verifierAccueil_(category, a) {
  a = (a && typeof a === 'object' && !Array.isArray(a)) ? a : {};
  const s = function (k) { return clean_(a[k]).slice(0, 600); };
  const dateOk = function (v) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); if (!m) return false; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]; };
  const heureOk = function (v) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(v); };
  const err = function (msg) { return { erreur: msg }; };
  const artiste = category === 'Artiste';
  const lignes = [];
  if (artiste) {
    if (!dateOk(s('arrival_date'))) return err('Indique le jour de ton arrivée.');
    if (['Voiture', 'Train', 'Avion', 'Autre'].indexOf(s('transport')) < 0) return err('Indique comment tu viens.');
    const voyage = ['Train', 'Avion'].indexOf(s('transport')) >= 0;
    if (voyage && !s('transport_details')) return err('Indique le numéro de ton vol ou de ton train.');
    if (['Oui', 'Non'].indexOf(s('transfer')) < 0) return err('Indique si tu arrives directement au festival ou s’il faut venir te chercher.');
    const aRecuperer = s('transfer') === 'Oui';
    if (aRecuperer && !s('transfer_details')) return err('Indique la gare ou l’aéroport où venir te chercher.');
    if (!heureOk(s('arrival_time'))) return err(aRecuperer ? 'Indique l’heure à laquelle tu arrives à la gare ou à l’aéroport.' : 'Indique l’heure à laquelle tu arrives au festival.');
    if (!dateOk(s('departure_date'))) return err('Indique le jour de ton départ.');
    if (s('departure_date') < s('arrival_date')) return err('Le jour de départ doit être après le jour d’arrivée.');
    if (!heureOk(s('departure_time'))) return err('Indique l’heure à laquelle tu quittes le festival.');
    if (s('departure_station') && !heureOk(s('departure_station_time'))) return err('Indique l’heure à laquelle tu dois être à la gare ou à l’aéroport de départ.');
    if (s('departure_station_time') && !heureOk(s('departure_station_time'))) return err('L’heure à la gare ou à l’aéroport ne semble pas valide.');
    if (!s('food_needs')) return err('Indique ton régime alimentaire et tes besoins en repas (écris « aucun » s’il n’y en a pas).');
    lignes.push('Arrivée : ' + dateFr_(s('arrival_date')) + ' à ' + s('arrival_time') + (aRecuperer ? ', à récupérer : ' + s('transfer_details') : ', directement au festival'));
    lignes.push('Transport : ' + s('transport') + (voyage ? ' (' + s('transport_details') + ')' : ''));
    lignes.push('Départ : ' + dateFr_(s('departure_date')) + ' à ' + s('departure_time') + (s('departure_station') ? ', à la gare ou à l’aéroport : ' + s('departure_station') + ' pour ' + s('departure_station_time') : ''));
    lignes.push('Repas : ' + s('food_needs'));
    if (s('allergies')) lignes.push('Allergies : ' + s('allergies'));
  } else {
    if (!dateOk(s('arrival_date'))) return err('Indique ta date d’arrivée.');
    if (!dateOk(s('departure_date'))) return err('Indique ta date de départ.');
    if (s('departure_date') < s('arrival_date')) return err('La date de départ doit être après la date d’arrivée.');
    lignes.push('Arrivée : ' + dateFr_(s('arrival_date')));
    lignes.push('Départ : ' + dateFr_(s('departure_date')));
    if (s('allergies')) lignes.push('Allergies : ' + s('allergies'));
  }
  if (['Oui', 'Non'].indexOf(s('invite')) < 0) return err('Indique si tu viens avec un invité.');
  if (s('invite') === 'Oui') {
    if (!s('guest_last') || !s('guest_first')) return err('Indique le nom et le prénom de ton invité.');
    if ((s('guest_last').match(/\p{L}/gu) || []).length < 2 || (s('guest_first').match(/\p{L}/gu) || []).length < 2) return err('Indique le vrai nom et prénom de ton invité (pas un tiret ou un point).');
    if (s('guest_email') && !/^\S+@\S+\.\S+$/.test(s('guest_email'))) return err('L’adresse email de ton invité ne semble pas valide.');
    if (!s('guest_phone')) return err('Indique le téléphone de ton invité.');
    if (s('guest_phone').replace(/\D/g, '').length < 6) return err('Le téléphone de ton invité ne semble pas valide (au moins 6 chiffres).');
    lignes.push('Invité : ' + s('guest_first') + ' ' + s('guest_last') + (s('guest_email') ? ', ' + s('guest_email') : '') + ', ' + s('guest_phone'));
    // Les dates précises de l'invité sont toujours demandées. Une page restée ouverte avec l'ancien « en même temps que moi » reste comprise.
    const sameA = !dateOk(s('guest_arrival_date')) && s('guest_same_arrival') === 'Oui', sameD = !dateOk(s('guest_departure_date')) && s('guest_same_departure') === 'Oui';
    if (!sameA) {
      if (!dateOk(s('guest_arrival_date'))) return err('Indique le jour d’arrivée de ton invité.');
      if (artiste && !heureOk(s('guest_arrival_time'))) return err('Indique l’heure d’arrivée de ton invité.');
    }
    if (!sameD) {
      if (!dateOk(s('guest_departure_date'))) return err('Indique le jour de départ de ton invité.');
      if (artiste && !heureOk(s('guest_departure_time'))) return err('Indique l’heure de départ de ton invité.');
    }
    const gArr = sameA ? s('arrival_date') : s('guest_arrival_date'), gDep = sameD ? s('departure_date') : s('guest_departure_date');
    if (gDep < gArr) return err('Le départ de ton invité doit être après son arrivée.');
    lignes.push('Invité, arrivée : ' + dateFr_(gArr) + (artiste ? ' à ' + (sameA ? s('arrival_time') : s('guest_arrival_time')) : ''));
    lignes.push('Invité, départ : ' + dateFr_(gDep) + (artiste ? ' à ' + (sameD ? s('departure_time') : s('guest_departure_time')) : ''));
  } else lignes.push('Invité : aucun');
  return { texte: lignes.join('\n') };
}
function ongletIban_() {
  return creerOnglet_(classeur_(), P_TABS.IBAN, ['id', 'Pôle', 'Projet', 'IBAN', 'Mis à jour le'], []);
}
function enregistrerIban_(id, pole, projet, iban) {
  const f = ongletIban_();
  const maintenant = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const ligne = [String(id), String(pole), String(projet || ''), ibanNormaliser_(iban), maintenant];
  let rang = 0;
  if (f.getLastRow() >= 2) {
    const l = f.getRange(2, 1, f.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < l.length; i++) if (String(l[i][0]) === String(id)) { rang = i + 2; break; }
  }
  if (!rang) rang = f.getLastRow() + 1;
  f.getRange(rang, 1, 1, 5).setNumberFormat('@').setValues([ligne]);
}
function lireIban_(id) {
  const f = classeur_().getSheetByName(P_TABS.IBAN);
  if (!f || f.getLastRow() < 2) return null;
  const l = f.getRange(2, 1, f.getLastRow() - 1, 5).getValues();
  for (let i = 0; i < l.length; i++) if (String(l[i][0]) === String(id) && String(l[i][3])) return { iban: String(l[i][3]), maj: String(l[i][4]) };
  return null;
}

function ongletLiens_() {
  return creerOnglet_(classeur_(), P_TABS.LIENS, ['jeton', 'id', 'Créé le', 'Premier usage'], []);
}
function jetonDossier_(id) {
  const f = ongletLiens_();
  if (f.getLastRow() >= 2) {
    const l = f.getRange(2, 1, f.getLastRow() - 1, 2).getValues();
    for (let i = 0; i < l.length; i++) if (String(l[i][1]) === String(id)) return String(l[i][0]);
  }
  const jeton = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40);
  f.getRange(f.getLastRow() + 1, 1, 1, 4).setNumberFormat('@').setValues([[jeton, String(id), Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), '']]);
  return jeton;
}
function lienFinalPour_(id, base) {
  const b = String(base || '').trim();
  if (!b) return '';
  return b + (b.indexOf('?') >= 0 ? '&' : '?') + 'd=' + jetonDossier_(id) + (paramEdition_() ? '&' + paramEdition_() : '');   // le lien dit de quelle édition il vient (l'édition 1 garde ses liens d'avant)
}
function codePartageActif_() {
  return String(lireReglages_().code_partage_actif || 'OUI').trim().toUpperCase() !== 'NON';
}
// Retrouve la candidature d'un jeton. Retourne null si le jeton n'est pas valide ou si la candidature n'est plus « Accepté ».
// v3.117 : « Confirmé » vient après « Accepté » : la personne garde son lien personnel et tout ce qui va avec.
function selectionAcceptee_(s) { return ['Accepté', 'Confirmé'].indexOf(String(s || '')) >= 0; }
function dossierPourJeton_(jeton) {
  const j = String(jeton || '').trim();
  if (!/^[a-f0-9]{40}$/.test(j)) return null;
  const f = classeur_().getSheetByName(P_TABS.LIENS);
  if (!f || f.getLastRow() < 2) return null;
  const l = f.getRange(2, 1, f.getLastRow() - 1, 4).getValues();
  let id = '', rang = 0;
  for (let i = 0; i < l.length; i++) if (String(l[i][0]) === j) { id = String(l[i][1]); rang = i + 2; break; }
  if (!id) return null;
  const ligne = trouverSuivi_(id);
  if (!ligne || ligne['Pôle'] === POLE_BENEVOLE || !selectionAcceptee_(ligne['Sélection']) || CATEGORIES.indexOf(ligne['Pôle']) < 0) return null;
  return { id: id, pole: ligne['Pôle'], projet: ligne['Projet'], prenom: ligne['Prénom'], nom: ligne['Nom'], email: ligne['Email'], formule: ligne['Formule'], rang: rang };
}
function telephoneCandidature_(id) {
  try {
    const f = classeur_().getSheetByName(P_TABS.CANDIDATURES);
    if (!f || f.getLastRow() < 2) return '';
    const l = f.getRange(2, 1, f.getLastRow() - 1, CANDIDATURES_HEADERS.length).getValues();
    const iId = CANDIDATURES_HEADERS.indexOf('id'), iTel = CANDIDATURES_HEADERS.indexOf('Téléphone');
    for (let i = 0; i < l.length; i++) if (String(l[i][iId]) === String(id)) return telFr_(l[i][iTel]);
  } catch (err) { /* pas de téléphone : le champ restera à remplir */ }
  return '';
}
// Appelée par le formulaire : renvoie de quoi pré-remplir le dossier. Message identique pour tout lien refusé.
// ---- Workshops : une ou deux interventions (forfait de 135 € ou de 185 €), avec une décision pour chacune.
// Les réponses viennent du formulaire de candidature ; les décisions sont gardées dans l'onglet « Interventions » (id, numéro, décision).
// La candidature est acceptée dès qu'une intervention l'est, et refusée seulement quand les deux le sont.
const ONGLET_INTERVENTIONS = 'Interventions';
const LIB_INTERVENTIONS = 'Combien d’interventions proposes-tu ?';
const LIB_MEME_ATELIER = 'La deuxième intervention est-elle la même que la première ?';
const LIB_DEUXIEME = 'Deuxième intervention : ';
const LIB_TITRE_ATELIER = 'Intitulé de l’atelier';
const DECISIONS_INTERVENTION = ['À étudier', 'Accepté', 'Refusé'];
function interventionsDecisions_(id) {
  const f = classeur_().getSheetByName(ONGLET_INTERVENTIONS), d = { 1: 'À étudier', 2: 'À étudier' };
  if (!f || f.getLastRow() < 2) return d;
  f.getRange(2, 1, f.getLastRow() - 1, 3).getValues().forEach(function (l) { if (String(l[0]) === String(id) && DECISIONS_INTERVENTION.indexOf(String(l[2])) >= 0 && (+l[1] === 1 || +l[1] === 2)) d[+l[1]] = String(l[2]); });
  return d;
}
function interventionsDe_(id, cand) {
  const c = cand || eqCandidature_(id);
  if (!c || c.pole !== 'Atelier') return null;
  const val = function (lib) { const x = (c.champs || []).filter(function (h) { return h.label === lib; })[0]; return x ? String(x.value) : ''; };
  const nombre = /^2/.test(val(LIB_INTERVENTIONS)) ? 2 : 1;   // une candidature plus ancienne, sans la question, compte pour une intervention
  const meme = nombre === 2 && val(LIB_MEME_ATELIER) === 'Oui';
  const dec = interventionsDecisions_(id), t1 = val(LIB_TITRE_ATELIER), t2 = meme ? t1 : val(LIB_DEUXIEME + LIB_TITRE_ATELIER);
  const items = [{ num: 1, titre: t1, meme: false, decision: dec[1] }];
  if (nombre === 2) items.push({ num: 2, titre: t2, meme: meme, decision: dec[2] });
  return { nombre: nombre, meme: meme, forfait: nombre === 2 ? '185 €' : '135 €', items: items };
}
function interventionsRetenues_(ligne) {
  if (!ligne || ligne['Pôle'] !== 'Atelier') return '';
  const i = interventionsDe_(String(ligne['id'] || ''));
  if (!i || i.nombre < 2) return '';
  const nom = function (x) { return '« ' + (x.titre || 'intervention ' + x.num) + ' »'; };
  const oui = i.items.filter(function (x) { return x.decision === 'Accepté'; }), non = i.items.filter(function (x) { return x.decision === 'Refusé'; });
  if (!oui.length) return '';
  if (oui.length === 2) return i.meme ? nom(oui[0]) + ' (deux interventions)' : nom(oui[0]) + ' et ' + nom(oui[1]);
  return nom(oui[0]) + (non.length ? ' (l’autre intervention n’est pas retenue)' : '');
}
// Enregistre la décision d'une intervention puis, si besoin, met la candidature à jour : Accepté dès qu'une est acceptée, Refusé quand les deux le sont.
function eqInterventionDecider_(id, num, valeur) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  const n = +num;
  if (n !== 1 && n !== 2) return { ok: false, error: 'Intervention inconnue.' };
  if (DECISIONS_INTERVENTION.indexOf(valeur) < 0) return { ok: false, error: 'Décision inconnue.' };
  const info = interventionsDe_(id);
  if (!info) return { ok: false, error: 'Cette candidature n’est pas une candidature Workshops.' };
  if (n > info.nombre) return { ok: false, error: 'Cette candidature ne propose qu’une intervention.' };
  const classeur = classeur_();
  let f = classeur.getSheetByName(ONGLET_INTERVENTIONS);
  if (!f) { f = classeur.insertSheet(ONGLET_INTERVENTIONS); f.appendRow(['Id', 'Intervention', 'Décision', 'Mis à jour']); }
  const quand = Utilisateur_formatDate_();
  let rang = 0;
  if (f.getLastRow() >= 2) f.getRange(2, 1, f.getLastRow() - 1, 2).getValues().forEach(function (l, k) { if (String(l[0]) === String(id) && +l[1] === n) rang = k + 2; });
  if (rang) { f.getRange(rang, 3).setValue(valeur); f.getRange(rang, 4).setValue(quand); } else f.appendRow([String(id), n, valeur, quand]);
  const apres = interventionsDe_(id), decisions = apres.items.map(function (x) { return x.decision; });
  let cible = '';
  if (decisions.indexOf('Accepté') >= 0) cible = 'Accepté';
  else if (decisions.every(function (x) { return x === 'Refusé'; })) cible = 'Refusé';
  const ligne = trouverSuivi_(id);
  let statut = null;
  if (cible && ligne && ligne['Sélection'] !== cible) statut = eqStatut_(id, 'Sélection', cible);
  return { ok: !statut || statut.ok !== false, interventions: apres, statut_change: cible && statut ? cible : '', message: statut && statut.message, statuts: statut ? statut.statuts : eqStatuts_(trouverSuivi_(id)), email_pret: statut ? statut.email_pret : eqEmailPret_(id), emails: statut ? statut.emails : eqHistorique_(id) };
}
function Utilisateur_formatDate_() { return Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'); }
// ---- Inviter à nouveau (option premium) : des personnes ACCEPTÉES d'une autre édition, qui ont dit « oui » à être recontactées, reçoivent un lien personnel
// vers la candidature de l'édition en cours, déjà remplie. Les invitations sont gardées dans l'onglet « Invitations » de l'édition qui invite.
const ONGLET_INVITATIONS = 'Invitations';
const LIB_RECONTACT = 'Souhaites-tu être recontacté·e pour les prochaines éditions ?';
const INVITATIONS_ENTETES = ['Jeton', 'Édition d’origine', 'Id d’origine', 'Prénom', 'Nom', 'Email', 'Téléphone', 'Pôle', 'Projet', 'Envoyée le', 'Candidature reçue le', 'Statut'];
function feuilleInvitations_() {
  const classeur = classeur_();
  let f = classeur.getSheetByName(ONGLET_INVITATIONS);
  if (!f) { f = classeur.insertSheet(ONGLET_INVITATIONS); f.appendRow(INVITATIONS_ENTETES); }
  return f;
}
function invitationsLire_() {
  const f = classeur_().getSheetByName(ONGLET_INVITATIONS);
  if (!f || f.getLastRow() < 2) return [];
  return f.getRange(2, 1, f.getLastRow() - 1, INVITATIONS_ENTETES.length).getValues().map(function (l, i) {
    return { ligne: i + 2, jeton: String(l[0]), source: String(l[1]), idSource: String(l[2]), prenom: String(l[3]), nom: String(l[4]), email: String(l[5]), telephone: String(l[6]), pole: String(l[7]), projet: String(l[8]), statut: String(l[11]) };
  });
}
function invitationPourJeton_(jeton) {
  const j = String(jeton || '').trim();
  if (!/^[a-f0-9]{40}$/.test(j)) return null;
  return invitationsLire_().filter(function (x) { return x.jeton === j; })[0] || null;
}
function invitationLookup_(data) {
  const inv = invitationPourJeton_(clean_(data.token));
  if (!inv) throw new Error("Cette invitation n'est plus valide. Demande un nouveau lien à l'organisation.");
  return { ok: true, prenom: inv.prenom, nom: inv.nom, email: inv.email, telephone: inv.telephone, pole: inv.pole, projet: inv.projet, edition: String(lireReglages_().edition || edition_().nom), statut: inv.statut };
}
function invitationMarquerRecue_(inv) {
  const f = feuilleInvitations_();
  f.getRange(inv.ligne, 11).setValue(Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'));
  f.getRange(inv.ligne, 12).setValue('Candidature reçue');
}
// Qui peut être invité depuis l'édition « sourceId » vers l'édition en cours : acceptés, avec un email, qui ont dit oui, hors liste noire, pas déjà invités ni déjà candidats.
function personnesInvitables_(sourceId) {
  const cible = edition_();
  if (!sourceId || sourceId === cible.id) throw new Error('Choisis une autre édition comme point de départ.');
  if (!editionsLire_().some(function (x) { return x.id === sourceId; })) throw new Error('Édition inconnue.');
  const exclus = { sans_accord: 0, liste_noire: 0, deja_invites: 0, deja_candidats: 0, sans_email: 0 };
  const dejaInvites = {}; invitationsLire_().forEach(function (x) { dejaInvites[x.email.toLowerCase()] = true; });
  const dejaCandidats = {}; (eqListe_().items || []).forEach(function (i) { if (i.email) dejaCandidats[String(i.email).toLowerCase()] = true; });
  let acceptes = [], accord = {}, listes = { doree: [], noire: [] };
  choisirEdition_(sourceId);
  try {
    acceptes = (eqListe_().items || []).filter(function (i) { return i.selection === 'Accepté'; });
    const f = classeur_().getSheetByName(P_TABS.CANDIDATURES);
    if (f && f.getLastRow() >= 2) {
      const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0], col = entetes.indexOf(LIB_RECONTACT);
      if (col >= 0) f.getRange(2, 1, f.getLastRow() - 1, f.getLastColumn()).getValues().forEach(function (l) { accord[String(l[1])] = String(l[col]).trim() === 'Oui'; });
    }
    listes = eqListesBenevoles_();
  } finally { choisirEdition_(cible.id); }
  const items = [];
  acceptes.forEach(function (i) {
    const mail = String(i.email || '').trim().toLowerCase();
    if (!mail) { exclus.sans_email++; return; }
    if (!accord[String(i.id)]) { exclus.sans_accord++; return; }
    const persoListe = { tel: i.telephone, prenom: i.prenom, nom: i.nom };
    if (eqMarqueBenevole_(i.email, [], listes.noire, persoListe) === 'noire') { exclus.liste_noire++; return; }
    if (dejaInvites[mail]) { exclus.deja_invites++; return; }
    if (dejaCandidats[mail]) { exclus.deja_candidats++; return; }
    items.push({ id: String(i.id), prenom: i.prenom, nom: i.nom, email: i.email, telephone: i.telephone || '', pole: i.pole, projet: i.projet, doree: eqMarqueBenevole_(i.email, listes.doree, [], persoListe) === 'doree' });
  });
  return { items: items, exclus: exclus };
}
function invitationRendre_(modele, vars) {
  const remplir = function (t) { return String(t || '').replace(/\{prenom\}/g, vars.prenom).replace(/\{edition\}/g, vars.edition).replace(/\{lien_invitation\}/g, vars.lien); };
  const corps = remplir(modele.corps), objet = remplir(modele.objet);
  return { objet: enleverGras_(objet), texte: enleverGras_(corps), html: versHtml_(corps) };
}
function quotaEmails_() { try { return MailApp.getRemainingDailyQuota(); } catch (err) { return -1; } }
function invitationsLister_(sourceId) {
  if (!optionActive_('inviter')) return { ok: false, error: 'Cette fonction n’est pas activée pour ce Portail (option premium).' };
  const r = personnesInvitables_(sourceId);
  // Aperçu : l'email tel qu'il partira (même mise en page que les autres), avec la première personne de la liste.
  let apercu = null;
  try {
    const modele = lireTextes_()['invitation_nouvelle_edition'], reglages = lireReglages_(), base = String(reglages.lien_formulaire_final || '').trim() || 'https://exemple.fr/';
    if (modele) {
      const vu = invitationRendre_(modele, { prenom: r.items.length ? r.items[0].prenom : 'Prénom', edition: String(reglages.edition || edition_().nom), lien: base + (base.indexOf('?') >= 0 ? '&' : '?') + 'i=' + 'x'.repeat(8) });
      apercu = { objet: vu.objet, corps_html: vu.html };
    }
  } catch (errApercu) { apercu = null; }
  return { ok: true, items: r.items, exclus: r.exclus, quota: quotaEmails_(), cible: edition_().nom, apercu: apercu };
}
function invitationsEnvoyer_(sourceId, ids) {
  if (!optionActive_('inviter')) return { ok: false, error: 'Cette fonction n’est pas activée pour ce Portail (option premium).' };
  const demandes = (Array.isArray(ids) ? ids : []).map(String).slice(0, 300);
  if (!demandes.length) return { ok: false, error: 'Coche au moins une personne.' };
  const dispo = {}; personnesInvitables_(sourceId).items.forEach(function (i) { dispo[i.id] = i; });
  const choisies = demandes.filter(function (id) { return dispo[id]; }).map(function (id) { return dispo[id]; });
  if (!choisies.length) return { ok: false, error: 'Ces personnes ne peuvent pas (ou plus) être invitées.' };
  const restant = quotaEmails_();
  if (restant >= 0 && choisies.length > restant) return { ok: false, quota: restant, demande: choisies.length, error: 'Tu veux envoyer ' + choisies.length + ' emails, il en reste ' + restant + ' aujourd’hui (limite Google). Choisis moins de personnes, ou réessaie demain.' };
  const reglages = lireReglages_(), reel = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const modele = lireTextes_()['invitation_nouvelle_edition'];
  if (!modele) return { ok: false, error: 'Modèle introuvable : invitation_nouvelle_edition.' };
  const base = String(reglages.lien_formulaire_final || '').trim();
  if (!base) return { ok: false, error: 'Réglages, Général, Dates et liens : le lien du formulaire est vide.' };
  const f = feuilleInvitations_(), edNom = String(reglages.edition || edition_().nom), envoyes = [], erreurs = [];
  choisies.forEach(function (i) {
    const jeton = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40);
    const lien = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'i=' + jeton + (paramEdition_() ? '&' + paramEdition_() : '');
    const vu = invitationRendre_(modele, { prenom: i.prenom, edition: edNom, lien: lien });
    f.getRange(f.getLastRow() + 1, 1, 1, INVITATIONS_ENTETES.length).setNumberFormat('@').setValues([[jeton, edition_().id === sourceId ? '' : sourceId, i.id, i.prenom, i.nom, i.email, i.telephone, i.pole, i.projet, '', '', 'Préparée']]);
    const ligne = f.getLastRow();
    let statut = 'Envoyée', detail = '';
    try {
      if (/@example\.org$/i.test(i.email)) detail = 'Démonstration : email simulé.';
      else {
        const options = { to: reel ? i.email : String(reglages.email_test || Session.getEffectiveUser().getEmail()), subject: (reel ? '' : '[TEST pour ' + i.email + '] ') + vu.objet, body: vu.texte, htmlBody: vu.html, name: String(reglages.nom_expediteur || FESTIVAL) };
        const polePersonne = lirePole_(i.pole);
        if (polePersonne && polePersonne.email_referent) options.replyTo = polePersonne.email_referent;   // une réponse (STOP, une question) arrive chez la référente du pôle
        envoyerMail_(options);
        detail = reel ? '' : 'Mode TEST';
      }
    } catch (err) { statut = 'Erreur'; detail = String(err && err.message ? err.message : err); }
    f.getRange(ligne, 10).setValue(statut === 'Envoyée' ? Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm') : '');
    f.getRange(ligne, 12).setValue(statut);
    try { journal_({ id: i.id, 'Projet': i.projet, 'Email': i.email }, 'invitation_nouvelle_edition', statut === 'Envoyée' ? 'Envoyé' : 'Erreur', detail); } catch (errJ) { Logger.log('Journal invitation : ' + errJ.message); }
    (statut === 'Envoyée' ? envoyes : erreurs).push(i.email);
  });
  eqJournalReglage_(EQ_AUTEUR || 'Équipe', 'Invitations', edition_().nom, envoyes.length + ' envoyée(s), ' + erreurs.length + ' en erreur, depuis ' + sourceId);
  return { ok: erreurs.length === 0, envoyees: envoyes.length, erreurs: erreurs.length, mode: reel ? 'REEL' : 'TEST', quota: quotaEmails_(), error: erreurs.length ? erreurs.length + ' email(s) en erreur : regarde le Journal des emails.' : '' };
}
// ---- Contrat signé des bénévoles : un lien personnel (?c=…) dans l'email de bienvenue ouvre une page où l'on dépose une photo ou un PDF.
// Le fichier est rangé dans le dossier Drive du bénévole ; l'onglet « Contrats signés bénévoles » garde la date et le lien.
const ONGLET_CONTRATS_BENEVOLES = 'Contrats signés bénévoles';
function benevolePourJeton_(jeton) {
  const j = String(jeton || '').trim();
  if (!/^[a-f0-9]{40}$/.test(j)) return null;
  const f = classeur_().getSheetByName(P_TABS.LIENS);
  if (!f || f.getLastRow() < 2) return null;
  const l = f.getRange(2, 1, f.getLastRow() - 1, 2).getValues();
  let id = '';
  for (let i = 0; i < l.length; i++) if (String(l[i][0]) === j) { id = String(l[i][1]); break; }
  if (!id) return null;
  const ligne = trouverSuivi_(id);
  if (!ligne || ligne['Pôle'] !== POLE_BENEVOLE || !selectionAcceptee_(ligne['Sélection'])) return null;
  return { id: id, prenom: String(ligne['Prénom'] || ''), nom: String(ligne['Nom'] || ''), email: String(ligne['Email'] || '') };
}
function lienContratBenevole_(id, base) {
  const b = String(base || '').trim();
  if (!b) return '';
  return b + (b.indexOf('?') >= 0 ? '&' : '?') + 'c=' + jetonDossier_(id) + (paramEdition_() ? '&' + paramEdition_() : '');
}
function contratsBenevolesIndex_() {
  const f = classeur_().getSheetByName(ONGLET_CONTRATS_BENEVOLES), index = {};
  if (!f || f.getLastRow() < 2) return index;
  f.getRange(2, 1, f.getLastRow() - 1, 5).getValues().forEach(function (l, i) { index[String(l[0])] = { nom: String(l[1]), fichierId: String(l[2]), date: String(l[3]), url: String(l[4]), ligne: i + 2 }; });
  return index;
}
function contratBenevoleRecu_(id) { return contratsBenevolesIndex_()[String(id)] || null; }
function contratBenevoleDeposer_(data) {
  const b = benevolePourJeton_(clean_(data.token));
  if (!b) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  const contenu = String(data.contenu || '');
  const mime = /^data:(application\/pdf|image\/jpeg|image\/png);base64,/.exec(contenu);
  if (!mime) throw new Error('Envoie un PDF ou une photo (JPG ou PNG).');
  if (contenu.length > 14000000) throw new Error('Le fichier est trop lourd : 10 Mo au maximum.');
  const classeur = classeur_(), racine = racineEdition_();
  const existant = existingRow_(classeur, 'Bénévoles', b.id);
  const nomComplet = (b.prenom + ' ' + b.nom).trim() || 'benevole';
  const dossier = (existant && existant.drive_folder && folderFromUrl_(existant.drive_folder)) || subfolder_(categoryFolder_(racine, 'Bénévole'), folderName_('Bénévole', nomComplet));
  const ext = mime[1] === 'application/pdf' ? '.pdf' : (mime[1] === 'image/png' ? '.png' : '.jpg');
  const fichier = saveData_(dossier, contenu, 'contrat-signe-' + slug_(nomComplet) + ext, mime[1], false);
  const url = 'https://drive.google.com/file/d/' + fichier.id + '/view';
  let f = classeur.getSheetByName(ONGLET_CONTRATS_BENEVOLES);
  if (!f) { f = classeur.insertSheet(ONGLET_CONTRATS_BENEVOLES); f.appendRow(['Id', 'Fichier', 'Fichier Drive', 'Reçu le', 'Lien']); }
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const avant = contratBenevoleRecu_(b.id);
  if (avant) { try { DriveApp.getFileById(avant.fichierId).setTrashed(true); } catch (err) { /* déjà supprimé */ } f.deleteRow(avant.ligne); }   // un seul contrat par bénévole : le dernier envoi remplace l'autre
  f.appendRow([String(b.id), 'contrat-signe-' + slug_(nomComplet) + ext, fichier.id, quand, url]);
  return { ok: true, recu_le: quand };
}
// Relance : un email prêt à partir qui redonne le lien d'envoi. Rien n'est envoyé si le contrat est déjà reçu.
function benevoleContratRelancer_(id) {
  const ligne = trouverSuivi_(id);
  if (!ligne || ligne['Pôle'] !== POLE_BENEVOLE) return { ok: false, error: 'Bénévole introuvable.' };
  if (!selectionAcceptee_(ligne['Sélection'])) return { ok: false, error: "Ce bénévole n'est pas accepté : il n'y a rien à relancer." };
  if (contratBenevoleRecu_(id)) return { ok: false, error: 'Le contrat signé de ce bénévole est déjà reçu.' };
  const prepare = preparerEmail_('benevole_contrat_relance', ligne, false);
  if (!prepare.ligneJournal || prepare.statut !== 'À envoyer') return { ok: false, error: prepare.erreur || prepare.alerte || 'Email impossible à préparer pour le moment.' };
  envoyerLigneJournal_(prepare.ligneJournal);
  return { ok: true };
}
// ---- Brouillon du dossier final : les réponses écrites sont enregistrées sous le lien personnel, pour reprendre plus tard (les fichiers ne sont pas gardés).
const ONGLET_BROUILLONS = 'Brouillons dossier';
const BROUILLON_MAX = 45000;   // une cellule de Sheet garde 50 000 caractères
function brouillonFeuille_(creer) {
  const classeur = classeur_();
  let f = classeur.getSheetByName(ONGLET_BROUILLONS);
  if (!f && creer) { f = classeur.insertSheet(ONGLET_BROUILLONS); f.appendRow(['Id', 'Mis à jour', 'Brouillon']); }
  return f;
}
function brouillonRang_(f, id) {
  if (!f || f.getLastRow() < 2) return 0;
  const ids = f.getRange(2, 1, f.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return 0;
}
function brouillonLire_(id) {
  const f = brouillonFeuille_(false), rang = brouillonRang_(f, id);
  if (!rang) return null;
  const l = f.getRange(rang, 1, 1, 3).getValues()[0];
  try { return { date: String(l[1] || ''), donnees: JSON.parse(String(l[2] || '{}')) }; } catch (err) { return null; }
}
function brouillonEcrire_(id, donnees) {
  const texte = JSON.stringify(donnees || {});
  if (texte.length > BROUILLON_MAX) throw new Error('Le brouillon est trop long pour être enregistré. Raccourcis un texte ou envoie ton dossier.');
  const f = brouillonFeuille_(true), rang = brouillonRang_(f, id);
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  if (rang) { f.getRange(rang, 2).setValue(quand); f.getRange(rang, 3).setValue(texte); } else f.appendRow([String(id), quand, texte]);
  return quand;
}
function brouillonSupprimer_(id) {
  const f = brouillonFeuille_(false), rang = brouillonRang_(f, id);
  if (rang) f.deleteRow(rang);
}
function brouillonDossier_(data) {
  const d = dossierPourJeton_(clean_(data.token));
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  if (typeof data.brouillon !== 'object' || !data.brouillon || Array.isArray(data.brouillon)) throw new Error('Rien à enregistrer.');
  return { ok: true, enregistre_le: brouillonEcrire_(d.id, data.brouillon) };
}
function rechercherDossier_(data) {
  const r = rechercherDossierBase_(data);
  if (r && r.ok) { try { const d = dossierPourJeton_(data.token), b = d ? brouillonLire_(d.id) : null; if (b) { r.brouillon = b.donnees; r.brouillon_le = b.date; } if (d) { r.envois = envoisListe_(d.id); r.recu = dossierRecuResume_(d); } } catch (err) { Logger.log('Brouillon : ' + err.message); } }
  return r;
}
function rechercherDossierBase_(data) {
  const d = dossierPourJeton_(data.token);
  if (!d) return { ok: false, error: "Ce lien n'est pas valide. Demande un nouveau lien à ta référente." };
  return { ok: true, version: VERSION, ouvert: estOuvert_('formulaire_final_ouvert'), message_ferme: messageFerme_('formulaire_final'), pole: d.pole, projet: String(d.projet || ''), prenom: String(d.prenom || ''), nom: String(d.nom || ''), email: String(d.email || ''), telephone: telephoneCandidature_(d.id), contacts: { fab: String(lireReglages_().contact_fab || '') } };
}
// Note la date du premier dépôt dans l'onglet des liens (utile pour savoir qui a déjà rempli son dossier).
function marquerJetonUtilise_(rang) {
  const f = classeur_().getSheetByName(P_TABS.LIENS);
  if (!f || !rang) return;
  const cellule = f.getRange(rang, 4);
  if (!String(cellule.getValue() || '').trim()) cellule.setNumberFormat('@').setValue(Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'));
}
// Dossier final reçu pour une candidature déjà suivie : on met à jour SA ligne (pas de doublon) et l'accusé part comme d'habitude.
function marquerDossierFinalRecu_(ligne, dossierUrl, preparerEmailRecu, parEquipe) {
  const feuille = feuilleSuivi_();
  const colonne = function (nom) { return SUIVI_HEADERS.indexOf(nom) + 1; };
  const pole = lirePole_(ligne['Pôle']);
  const payant = String(pole.payant || '').toUpperCase() === 'OUI';
  if (['', 'Non reçu', 'À compléter'].indexOf(String(ligne['Dossier final'])) >= 0) feuille.getRange(ligne._row, colonne('Dossier final')).setValue('Reçu');
  if (payant && ['', 'Non concerné'].indexOf(String(ligne['Paiement'])) >= 0) feuille.getRange(ligne._row, colonne('Paiement')).setValue('À vérifier');
  const notes = String(ligne['Notes'] || '');
  if (dossierUrl && notes.indexOf(dossierUrl) < 0) feuille.getRange(ligne._row, colonne('Notes')).setValue((notes ? notes + '\n' : '') + 'Dossier final : ' + dossierUrl);
  if (preparerEmailRecu) {
    const prepare = preparerEmail_('final_recu', lireLigneSuivi_(feuille, ligne._row), false);
    if (prepare.ligneJournal && prepare.statut === 'À envoyer' && !parEquipe) envoyerLigneJournal_(prepare.ligneJournal);   // v3.82 : rempli par l'équipe : l'email attend son envoi manuel
  }
}

// Réponse d'une candidature à une question (par le texte de la question). Vide si introuvable.
function reponseCandidature_(id, label) {
  try {
    const f = classeur_().getSheetByName(P_TABS.CANDIDATURES);
    if (!f || f.getLastRow() < 2) return '';
    const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); });
    const iId = entetes.indexOf('id');
    // Plusieurs libellés possibles (ancien et nouveau) : on prend la première réponse non vide parmi leurs colonnes.
    const colonnes = (Array.isArray(label) ? label : [label]).map(function (lb) { return entetes.indexOf(lb); }).filter(function (k) { return k >= 0; });
    if (iId < 0 || !colonnes.length) return '';
    const l = f.getRange(2, 1, f.getLastRow() - 1, entetes.length).getValues();
    for (let i = 0; i < l.length; i++) {
      if (String(l[i][iId]) !== String(id)) continue;
      for (let k = 0; k < colonnes.length; k++) { const v = String(l[i][colonnes[k]] || '').trim(); if (v) return v; }
      return '';
    }
  } catch (err) { /* introuvable : l'offre 1 sert par défaut */ }
  return '';
}
function offrePole_(ligne, pole) {
  if (ligne['Pôle'] !== 'Stand / Miam Miam') return null;
  if (/dessert|glace/i.test(reponseCandidature_(ligne['id'], ['Catégorie de ton food truck', 'Catégorie de ton activité']))) return { montant: pole.montant2, lien: pole.lien2, nom: 'Food truck desserts et glaces' };
  return { montant: pole.montant, lien: pole.lien, nom: 'Food truck repas' };
}

function construireEmail_(cle, ligne) {
  const reglages = lireReglages_();
  const estBenevole = ligne['Pôle'] === POLE_BENEVOLE;
  let modele = (!estBenevole && lireTextesPole_()[ligne['Pôle'] + '|' + cle]) || lireTextes_()[cle];
  if (!modele && cle === 'completer_pole') { try { completerTextes_(classeur_().getSheetByName(P_TABS.TEXTES)); memoVider_(); modele = lireTextes_()[cle]; } catch (errSeme) { /* signalé ci-dessous */ } }   // v3.116 : le modèle est ajouté tout seul s'il manque
  if (!modele) return { erreur: 'Modèle introuvable : ' + cle };
  const pole = estBenevole
    ? { trouve: true, payant: '', montant: '', montant_duo: '', lien: '', referent: '', email_referent: String(reglages.email_benevoles || '').trim(), conditions: '' }
    : lirePole_(ligne['Pôle']);
  if (!pole.trouve) return { erreur: 'Pôle « ' + ligne['Pôle'] + ' » introuvable dans l\'onglet Pôles. Écrire le nom comme dans la colonne Pôle.' };
  // Food trucks : repas ou desserts et glaces, selon la réponse de la candidature (deux montants, deux liens).
  const offre = estBenevole ? null : offrePole_(ligne, pole);
  if (offre) { pole.montant = offre.montant; pole.lien = offre.lien; }
  const payant = String(pole.payant || '').toUpperCase() === 'OUI';
  const duo = String(ligne['Formule'] || '').trim() === 'Duo';
  // Email d'acceptation : lien personnel du dossier final (le code partagé n'est ajouté que s'il est encore accepté).
  const lienPerso = ((cle === 'acceptee' || cle === 'completer_pole') && !estBenevole && ligne['id']) ? lienFinalPour_(ligne['id'], reglages.lien_formulaire_final) : '';
  const codeAcces = (lienPerso && String(reglages.code_partage_actif || 'OUI').trim().toUpperCase() === 'NON') ? '' : ACCESS_CODE;
  const vars = {
    prenom: ligne['Prénom'], projet: ligne['Projet'], pole: nomAffiche_(ligne['Pôle']), email: ligne['Email'],
    montant: formaterMontant_(duo && String(pole.montant_duo || '').trim() ? pole.montant_duo : pole.montant),
    lien_hello_asso: pole.lien, conditions_pole: pole.conditions,
    contact_referent: pole.referent ? pole.referent + (pole.email_referent ? ' (' + pole.email_referent + ')' : '') : '',
    edition: reglages.edition || FESTIVAL, lien_final: lienPerso || reglages.lien_formulaire_final, code_acces: codeAcces,
    date_limite: reglages.date_limite_dossier, date_reponses: reglages.date_reponses,
    interventions_retenues: interventionsRetenues_(ligne),
    liste_manquant: cle === 'completer_pole' ? listeManquantTexte_(ligne) : '',
    lien_modif_invite: (cle === 'final_recu' && !estBenevole && ligne['id'] && ['Artiste', 'Atelier'].indexOf(String(ligne['Pôle'])) >= 0) ? lienFinalPour_(ligne['id'], reglages.lien_formulaire_final) : '',
    lien_contrat_benevole: estBenevole ? lienContratBenevole_(ligne['id'], reglages.lien_formulaire_final) : '',
    lien_faq: reglages.lien_faq, lien_infos_pratiques: reglages.lien_infos_pratiques, lien_whatsapp: estBenevole ? reglages.lien_whatsapp_benevoles : (pole.whatsapp || reglages.lien_whatsapp),
    a_preparer: estBenevole ? '' : texteAPreparer_(ligne['Pôle'], pole, payant),
    nb_etapes: payant ? '3' : '2',
    __contrat: (cle === 'acceptee' && !estBenevole && !!lireContratPersonne_(ligne['id'])),
    __invitee: String(ligne['Origine'] || '') === 'Invitée'
  };
  const artiste = ligne['Pôle'] === 'Artiste';
  const objet = remplirTexte_(modele.objet, vars, payant, artiste);
  const corps = remplirTexte_(modele.corps, vars, payant, artiste);
  const manquants = objet.manquants.concat(corps.manquants.filter(function (m) { return objet.manquants.indexOf(m) < 0; }));
  const optionnels = objet.optionnels.concat(corps.optionnels.filter(function (m) { return objet.optionnels.indexOf(m) < 0; }));
  if (manquants.length) {
    return { erreur: 'À compléter : ' + manquants.map(function (m) { return EMPLACEMENT_CHAMP[m] || m; }).join(' ; ') + ' (pôle : ' + ligne['Pôle'] + '). Remplis-le dans les Réglages du Portail.' + (offre && offre.nom === 'Food truck desserts et glaces' ? ' Pour les desserts et glaces, ce sont le deuxième montant et le deuxième lien du pôle.' : '') };
  }
  if (!ligne['Email']) return { erreur: 'Adresse email du participant absente.' };
  const reel = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const destinataire = reel ? ligne['Email'] : (reglages.email_test || Session.getEffectiveUser().getEmail());
  const options = { to: destinataire, subject: (reel ? '' : '[TEST pour ' + ligne['Email'] + '] ') + enleverGras_(vars.__invitee ? objet.texte.replace('Ta candidature est retenue', 'Ta place est confirmée') : objet.texte), body: enleverGras_(corps.texte), htmlBody: versHtml_(corps.texte), name: reglages.nom_expediteur || FESTIVAL };
  if (pole.email_referent) options.replyTo = pole.email_referent;
  return { options: options, reel: reel, optionnels: optionnels };
}

// ---------- Mise en forme : **gras** devient du gras dans l'email, les liens deviennent cliquables ----------
// Version texte : « : [bouton](adresse) » devient « : adresse », un bouton seul devient « bouton : adresse ».
function enleverGras_(t) { return String(t).replace(/!\[[^\]\n]*\]\(https:\/\/[^)\s]+\)\n*/g, '').replace(/\*\*/g, '').replace(/: \[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, ': $2').replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 : $2'); }

function versHtml_(texte, sansBandeau) {
  let html = String(texte).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  // ![texte](https://adresse) : une image (le logo), protégée des règles de liens qui suivent
  const images = [];
  html = html.replace(/!\[([^\]\n]*)\]\((https:\/\/[^)\s]+)\)\n*/g, function (m, alt, adresse) {
    images.push('<img src="' + adresse + '" alt="' + alt + '" width="110" style="display:block;border:0;margin:0 0 16px">');
    return '\u0003' + (images.length - 1) + '\u0004';
  });
  // [Texte](adresse) : un bouton lisible à la place d'un long lien
  const boutons = [];
  html = html.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, function (m, libelle, adresse) {
    boutons.push('<a href="' + adresse + '" style="display:inline-block;background:#8E3DA6;color:#ffffff;padding:9px 16px;border-radius:999px;text-decoration:none;font-weight:bold">' + libelle + '</a>');
    return '\u0001' + (boutons.length - 1) + '\u0002';
  });
  html = html.replace(/(https?:\/\/[^\s<]+)/g, function (m) {
    const fin = (m.match(/[.,;:!?)]+$/) || [''])[0];
    const url = m.substring(0, m.length - fin.length);
    return '<a href="' + url + '" style="color:#8E3DA6">' + url + '</a>' + fin;
  });
  html = html.replace(/\u0001(\d+)\u0002/g, function (m, k) { return boutons[Number(k)]; });
  html = html.replace(/\u0003(\d+)\u0004/g, function (m, k) { return images[Number(k)]; });
  // Mise en page : un titre en gras seul sur sa ligne devient un titre, « 1. » une étape numérotée, une ligne vide un espace (au lieu d'un mur de texte).
  const morceaux = [];
  html.split('\n').forEach(function (l) {
    const t = l.trim();
    if (!t) morceaux.push({ k: 'vide' });
    else if (/^<b>[^<]+<\/b>$/.test(t)) morceaux.push({ k: 'titre', h: t.replace(/^<b>|<\/b>$/g, '') });
    else if (/^\d\. /.test(t)) morceaux.push({ k: 'etape', n: t.charAt(0), h: t.slice(3) });
    else morceaux.push({ k: 'texte', h: l });
  });
  let rendu = '', avant = '';
  morceaux.forEach(function (m) {
    if (m.k === 'vide') { if (avant !== 'vide' && avant !== '') rendu += '<div style="height:10px"></div>'; avant = 'vide'; return; }
    if (m.k === 'titre') rendu += '<div style="font-size:16px;font-weight:bold;color:#6B2C91;margin:18px 0 8px;padding-left:10px;border-left:4px solid #D6248C">' + m.h + '</div>';
    else if (m.k === 'etape') rendu += '<div style="margin:6px 0"><span style="display:inline-block;width:24px;height:24px;line-height:24px;border-radius:12px;background:#8E3DA6;color:#ffffff;text-align:center;font-weight:bold;margin-right:10px">' + m.n + '</span>' + m.h + '</div>';
    else rendu += (avant === 'texte' ? '<br>' : '') + m.h;
    avant = m.k;
  });
  html = rendu;
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1C1B3A;max-width:560px">' +
    (sansBandeau ? '' : '<div style="height:6px;border-radius:3px;background:#8E3DA6;background-image:linear-gradient(90deg,#D6248C,#8E3DA6,#2BB8C4,#E0A93B,#F0663C);margin-bottom:18px"></div>') +
    html + '</div>';
}

function majDernierEmail_(suivi, numeroLigne, texte, date) {
  suivi.getRange(numeroLigne, SUIVI_HEADERS.indexOf('Dernier email') + 1).setValue(texte);
  suivi.getRange(numeroLigne, SUIVI_HEADERS.indexOf('Date du dernier email') + 1).setValue(date);
}

// Envoie l'email prêt de cette ligne (case « Envoyer l'email »). Retourne null s'il n'y en a pas.
// Un envoi « En cours » depuis plus de ce délai est signalé comme interrompu : on ne le renvoie JAMAIS tout seul.
const DELAI_ENVOI_INTERROMPU_MIN = 10;
function heureCourte_(d) { return Utilities.formatDate(d instanceof Date ? d : new Date(d), 'Europe/Paris', 'HH:mm:ss'); }
function etatEnvoiEnCours_(l) {
  const debut = l[0] instanceof Date ? l[0] : new Date(l[0]);
  const heure = isNaN(debut.getTime()) ? '' : heureCourte_(debut);
  const age = isNaN(debut.getTime()) ? 0 : (Date.now() - debut.getTime()) / 60000;
  if (age > DELAI_ENVOI_INTERROMPU_MIN) return { statut: 'Interrompu', interrompu: true, depuis: heure, detail: 'Envoi commencé à ' + heure + ' et jamais terminé. Vérifie la boîte d’envoi du compte du festival : si l’email n’est pas parti, prépare un renvoi. Rien n’est renvoyé automatiquement.' };
  return { statut: 'En cours', interrompu: false, depuis: heure, detail: 'Un envoi est déjà en cours pour cet email (commencé à ' + heure + '). Patiente un instant et ne le relance pas.' };
}
function envoiEnCoursPour_(id) {
  let trouve = null;
  journalValeurs_().forEach(function (l) { if (l[1] === id && l[6] === 'En cours') trouve = l; });
  return trouve ? etatEnvoiEnCours_(trouve) : null;
}
function envoyerPourLigne_(ligne, surcharge, verrou) {
  const prets = emailsEnAttente_().filter(function (e) { return e.id === ligne.id; });
  if (!prets.length) return envoiEnCoursPour_(ligne.id);
  return envoyerLigneJournal_(prets[prets.length - 1].numero, surcharge, verrou, ligne);
}

// Prépare l'email : rien ne part. Un email déjà prêt pour la même personne est remplacé.
function preparerEmail_(cle, ligne, renvoi) {
  const email = construireEmail_(cle, ligne);
  if (email.erreur) {
    if (ligne._row) majAlerte_(feuilleSuivi_(), ligne._row, "Email « " + cle + " » impossible : " + email.erreur);
    return journal_(ligne, cle, 'Erreur', email.erreur);
  }
  annulerPourId_(ligne.id, 'Remplacé par un autre email');
  if (ligne._row) majAlerte_(feuilleSuivi_(), ligne._row, '');
  return journal_(ligne, cle, 'À envoyer', renvoi ? 'Renvoi demandé' : '');
}

function annulerPourId_(id, raison) {
  const journal = classeur_().getSheetByName(P_TABS.JOURNAL);
  if (!journal || journal.getLastRow() < 2) return;
  journalValeurs_().forEach(function (l, i) {
    if (l[1] === id && estEnAttente_(l[6])) { journal.getRange(i + 2, 7, 1, 2).setValues([['Annulé', raison]]); l[6] = 'Annulé'; l[7] = raison; }
  });
}

// Quel email déclenche ce statut ? Les bénévoles ont leurs propres textes (benevole_...), et seulement pour la Sélection.
function cleEmailPour_(ligne, piste, valeur) {
  const cle = (EMAIL_PAR_STATUT[piste] || {})[valeur];
  if (!cle) return '';
  if (ligne['Pôle'] === POLE_BENEVOLE) return piste === 'Sélection' ? 'benevole_' + cle : '';
  return cle;
}

function estEnAttente_(statut) { return statut === 'À envoyer' || statut === 'En attente'; }

// Mémos valables pour UNE exécution (chaque appel du Portail en est une) : on ne relit pas dix fois les mêmes onglets.
let MEMO_EXEC = { suiviVerifie: false, journal: null };
function reinitialiserMemosExecution_() { MEMO_EXEC = { suiviVerifie: false, journal: null }; }
// Un Journal créé avant la v3.64 n'a que 8 colonnes : on ajoute « Objet » et « Texte » (une seule fois par exécution).
function journalAssurerColonnes_(j) {
  if (!j || MEMO_EXEC.journalColonnes) return;
  MEMO_EXEC.journalColonnes = true;
  const n = JOURNAL_HEADERS.length;
  if (j.getMaxColumns() < n) j.insertColumnsAfter(j.getMaxColumns(), n - j.getMaxColumns());
  if (j.getLastColumn() < n) j.getRange(1, 1, 1, n).setValues([JOURNAL_HEADERS]);   // en-têtes seulement si les colonnes manquaient
}
function journalValeurs_() {
  if (MEMO_EXEC.journal) return MEMO_EXEC.journal;
  const j = classeur_().getSheetByName(P_TABS.JOURNAL);
  journalAssurerColonnes_(j);
  MEMO_EXEC.journal = (!j || j.getLastRow() < 2) ? [] : j.getRange(2, 1, j.getLastRow() - 1, JOURNAL_HEADERS.length).getValues();
  return MEMO_EXEC.journal;
}
function journalInvalider_() { MEMO_EXEC.journal = null; MEMO_EXEC.journalLeger = null; }
// Après nos propres écritures on met le mémo à jour sur place (pas besoin de relire tout le Journal).
function journalMajMemo_(numero, col, valeurs) {
  const lg = MEMO_EXEC.journalLeger;   // la version légère (colonnes A à G) suit les mêmes changements
  if (lg && lg[numero - 2]) valeurs.forEach(function (v, i) { if (col - 1 + i < 7) lg[numero - 2][col - 1 + i] = v; });
  try { cacheViderTout_(); } catch (errCache) { /* le cache expire seul */ }   // v3.113 : un email préparé, envoyé ou annulé change la liste « à envoyer »
  const m = MEMO_EXEC.journal;
  if (!m || !m[numero - 2]) return;
  valeurs.forEach(function (v, i) { m[numero - 2][col - 1 + i] = v; });
}

function trouverSuivi_(id) {
  const feuille = feuilleSuivi_();
  if (feuille.getLastRow() < 2) return null;
  const ids = feuille.getRange(2, 1, feuille.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (ids[i][0] === id) return lireLigneSuivi_(feuille, i + 2);
  return null;
}

// Envoie réellement l'email d'une ligne du Journal et met la ligne à jour.
// surcharge (facultatif) : { objet, corps, base } = texte modifié à la main pour CET envoi seulement.
function envoyerLigneJournal_(numero, surcharge, verrou, ligneConnue) {
  const journal = classeur_().getSheetByName(P_TABS.JOURNAL);
  journalAssurerColonnes_(journal);
  const l = journal.getRange(numero, 1, 1, JOURNAL_HEADERS.length).getValues()[0];
  if (l[6] === 'En cours') return etatEnvoiEnCours_(l);   // jamais deux envois du même email
  const id = l[1], cle = l[4], renvoi = String(l[7]).indexOf('Renvoi') === 0;
  const ligne = (ligneConnue && ligneConnue.id === id) ? ligneConnue : trouverSuivi_(id);
  const reprendre = function () { if (verrou) verrou.reprendre(); };
  let statut = 'Envoyé', detail = '', mode = 'TEST', parti = null;   // parti : objet et texte réellement envoyés
  const t0 = Date.now();
  let tContrat = 0, tEnvoi = 0;
  if (!ligne) { statut = 'Erreur'; detail = 'Ligne introuvable dans Suivi.'; }
  else {
    // 1) On réserve : la ligne passe « En cours » (avec l'heure) AVANT la partie lente. Une 2e exécution (case cochée, menu, 2e clic) la voit et n'envoie rien.
    journal.getRange(numero, 1, 1, 1).setValue(new Date());
    const texteEnCours = 'Envoi commencé à ' + heureCourte_(new Date());
    journal.getRange(numero, 7, 1, 2).setValues([['En cours', texteEnCours]]);
    journalMajMemo_(numero, 1, [new Date()]); journalMajMemo_(numero, 7, ['En cours', texteEnCours]);
    if (verrou) verrou.liberer();   // 2) la partie lente (contrat sur Drive, envoi) ne bloque ni le Portail ni le formulaire public
    try {
      const email = construireEmail_(cle, ligne);
      if (email.erreur) { statut = 'Erreur'; detail = email.erreur; }
      else {
        mode = email.reel ? 'REEL' : 'TEST';
        const tC = Date.now();
        const manqueContrat = preparerContratJoint_(cle, ligne, email);
        tContrat = Date.now() - tC;
        if (manqueContrat) {
          // Rien ne part : la ligne retrouve exactement son état d'avant et pourra être envoyée dès que le contrat sera ajouté.
          journal.getRange(numero, 1, 1, 1).setValue(l[0]);
          journal.getRange(numero, 7, 1, 2).setValues([[l[6], l[7]]]);
          journalMajMemo_(numero, 1, [l[0]]); journalMajMemo_(numero, 7, [l[6], l[7]]);
          reprendre();
          if (ligne._row) majAlerte_(feuilleSuivi_(), ligne._row, 'Contrat à ajouter avant d\'envoyer l\'acceptation');
          return { statut: 'Bloqué', detail: manqueContrat };
        }
        else if (email.reel && !renvoi && dejaEnvoye_(id, cle)) { statut = 'Ignoré'; detail = 'Déjà envoyé. Utiliser Renvoyer pour forcer.'; }
        else if (/@example\.org$/i.test(String(ligne['Email'] || ''))) { statut = 'Envoyé'; detail = 'Démonstration : email simulé, rien n\'est parti.'; }
        else if (MailApp.getRemainingDailyQuota() < 1) { statut = 'En attente'; detail = 'Limite quotidienne Google atteinte. Renvoyer demain.'; }
        else {
          let modifie = false;
          if (surcharge) {
            if (surcharge.base !== email.options.body) { statut = 'Erreur'; detail = "L'email a changé depuis son affichage : rouvre la fiche et recommence."; }
            else {
              email.options.subject = (email.reel ? '' : '[TEST pour ' + ligne['Email'] + '] ') + surcharge.objet;
              email.options.body = surcharge.corps;
              email.options.htmlBody = versHtml_(surcharge.corps);
              modifie = true;
            }
          }
          if (statut !== 'Erreur') {
            const tE = Date.now();
            try { envoyerMail_(email.options); parti = { objet: email.options.subject, corps: email.options.body }; detail = (email.reel ? '' : 'Mode TEST') + (modifie ? (email.reel ? '' : ' - ') + 'Texte modifié avant envoi' : ''); }
            catch (err) { statut = 'Erreur'; detail = String(err && err.message ? err.message : err); }
            tEnvoi = Date.now() - tE;
          }
        }
      }
    } catch (errLent) { statut = 'Erreur'; detail = String(errLent && errLent.message ? errLent.message : errLent); }
  }
  reprendre();
  const total = Date.now() - t0;
  const sec = function (ms) { return (ms / 1000).toFixed(1).replace('.', ','); };
  if (total > 5000) detail += (detail ? ' · ' : '') + sec(total) + ' s au total (contrat ' + sec(tContrat) + ' s, envoi ' + sec(tEnvoi) + ' s)';   // la durée n'est écrite que quand c'était lent
  const maintenant = new Date();
  journal.getRange(numero, 1, 1, 1).setValue(maintenant);
  journal.getRange(numero, 6, 1, 3).setValues([[mode, statut, detail]]);
  journalMajMemo_(numero, 1, [maintenant]); journalMajMemo_(numero, 6, [mode, statut, detail]);
  if (parti) {
    journalAssurerColonnes_(journal);
    const o = objetJournal_(parti.objet), c = String(parti.corps || '').slice(0, 20000);
    journal.getRange(numero, 9, 1, 2).setValues([[o, c]]); journalMajMemo_(numero, 9, [o, c]);
  }
  if (ligne) {
    majDernierEmail_(feuilleSuivi_(), ligne._row, cle + ' : ' + statut, maintenant);
    majAlerte_(feuilleSuivi_(), ligne._row, statut === 'Envoyé' ? '' : "Email « " + cle + " » : " + statut + (detail ? ' (' + detail + ')' : ''));
  }
  return { statut: statut, detail: detail };
}

// Email libre, écrit à la main depuis le Portail : part tout de suite, sans modèle.
// En mode TEST il va à l'adresse de test, jamais à la personne. Les adresses @example.org (profils de démonstration) sont simulées.
// ---- Adresse d'envoi. Sans réglage, les emails partent comme avant (de l'adresse du compte Google du Portail, MailApp).
// Avec une adresse réglée (par exemple contact@ton-festival.fr) ET branchée dans ce Gmail (« Envoyer en tant que »), ils partent de cette adresse.
// Si l'adresse n'est pas reconnue ou si Gmail refuse, l'email part quand même comme avant : on ne perd jamais un email pour ça.
// La réponse (Reply-To) reste celle du pôle.
function adresseExpediteur_() { return String(PropertiesService.getScriptProperties().getProperty('adresse_expediteur') || '').trim().toLowerCase(); }
function aliasesGmail_() {
  try { return { liste: GmailApp.getAliases().map(function (a) { return String(a).toLowerCase(); }), erreur: '' }; }
  catch (err) { return { liste: [], erreur: String(err && err.message ? err.message : err) }; }
}
function envoyerMail_(o) {
  const exp = adresseExpediteur_();
  if (exp && aliasesGmail_().liste.indexOf(exp) >= 0) {
    try {
      const opt = { from: exp };
      ['htmlBody', 'name', 'replyTo', 'attachments', 'cc', 'bcc'].forEach(function (k) { if (o[k]) opt[k] = o[k]; });
      GmailApp.sendEmail(o.to, o.subject, o.body || '', opt);
      return 'adresse du festival';
    } catch (err) { Logger.log('Envoi depuis ' + exp + ' impossible, envoi normal : ' + err.message); }
  }
  MailApp.sendEmail(o);
  return 'compte du Portail';
}
// À lancer UNE fois dans l'éditeur Apps Script (menu Exécuter) pour donner à Google l'autorisation d'envoyer depuis une autre adresse.
function autoriserEnvoiGmail() { return aliasesGmail_(); }
function envoyerLibre_(ligne, objet, corps, pieceJointe, groupe) {
  const reglages = lireReglages_();
  const reel = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const adresse = String(ligne['Email'] || '').trim();
  let statut = 'Envoyé', detail = '';
  if (!adresse) { statut = 'Erreur'; detail = 'Adresse email absente.'; }
  else if (/@example\.org$/i.test(adresse)) { detail = "Démonstration : email simulé, rien n'est parti."; }
  else if (MailApp.getRemainingDailyQuota() < 1) { statut = 'Erreur'; detail = 'Limite quotidienne Google atteinte. Réessaie demain.'; }
  else {
    const pole = ligne['Pôle'] === POLE_BENEVOLE ? { trouve: true, email_referent: String(reglages.email_benevoles || '').trim() } : lirePole_(ligne['Pôle']);
    const options = {
      to: reel ? adresse : (reglages.email_test || Session.getEffectiveUser().getEmail()),
      subject: (reel ? '' : '[TEST pour ' + adresse + '] ') + enleverGras_(objet), body: enleverGras_(corps), htmlBody: versHtml_(corps),
      name: reglages.nom_expediteur || FESTIVAL
    };
    if (pole && pole.email_referent) options.replyTo = pole.email_referent;
    if (pieceJointe) options.attachments = [pieceJointe];
    const nature = groupe > 1 ? 'Email groupé (' + groupe + ' personnes)' : 'Email libre';
    try { envoyerMail_(options); detail = reel ? nature : 'Mode TEST - ' + nature; }
    catch (err) { statut = 'Erreur'; detail = String(err && err.message ? err.message : err); }
  }
  journal_(ligne, 'libre', statut, detail, objet, corps);
  if (ligne._row && statut !== 'Envoyé') majAlerte_(feuilleSuivi_(), ligne._row, 'Email libre : ' + statut + (detail ? ' (' + detail + ')' : ''));
  return { statut: statut, detail: detail };
}

function dejaEnvoye_(id, cle) {
  return journalValeurs_().some(function (l) {
    return l[1] === id && l[4] === cle && l[5] === 'REEL' && l[6] === 'Envoyé';
  });
}

function journal_(ligne, cle, statut, detail, objet, corps) {
  const reglages = lireReglages_();
  const mode = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST';
  const classeur = classeur_();
  const journal = classeur.getSheetByName(P_TABS.JOURNAL);
  const maintenant = new Date();
  let numero = 0;
  if (journal) { journalAssurerColonnes_(journal); journal.appendRow([maintenant, ligne.id, ligne['Projet'], ligne['Email'], cle, mode, statut, detail || '', objetJournal_(objet), String(corps || '').slice(0, 20000)]); numero = journal.getLastRow(); if (MEMO_EXEC.journal) MEMO_EXEC.journal.push([maintenant, ligne.id, ligne['Projet'], ligne['Email'], cle, mode, statut, detail || '']); }
  if (MEMO_EXEC.journalLeger) MEMO_EXEC.journalLeger.push([maintenant, ligne.id, ligne['Projet'], ligne['Email'], cle, mode, statut]);
  try { cacheViderTout_(); } catch (errCache) { /* le cache expire seul */ }   // v3.113
  const suivi = classeur.getSheetByName(P_TABS.SUIVI);
  if (suivi && ligne._row) {
    majDernierEmail_(suivi, ligne._row, cle + ' : ' + statut, maintenant);
  }
  return { statut: statut, detail: detail || '', ligneJournal: numero };
}

// L'objet tel qu'il est parti, sans le préfixe [TEST pour ...] des envois d'essai.
function objetJournal_(objet) { return String(objet || '').replace(/^\[TEST pour [^\]]*\]\s*/, '').slice(0, 300); }

// v3.113 : le Journal est lu sans le texte des emails (colonnes A à H, voir journalValeurs_), et la liste « en attente » est gardée 30 secondes dans le cache partagé,
// vidé à chaque écriture du Journal.
function emailsEnAttente_() {
  return cacheLire_('attente', 30, function () {
    let lignes = MEMO_EXEC.journal || MEMO_EXEC.journalLeger;
    if (!lignes) {
      const jr = classeur_().getSheetByName(P_TABS.JOURNAL);
      lignes = MEMO_EXEC.journalLeger = (!jr || jr.getLastRow() < 2) ? [] : jr.getRange(2, 1, jr.getLastRow() - 1, 7).getValues();   // colonnes A à G : sans le texte des emails
    }
    const liste = [];
    lignes.forEach(function (l, i) { if (estEnAttente_(l[6])) liste.push({ numero: i + 2, id: l[1], projet: l[2], email: l[3], cle: l[4] }); });
    return liste;
  });
}

// =====================================================================
// 08. MENU « PORTAIL » DANS LE SHEET
// =====================================================================
function messageEditionCopie() {
  SpreadsheetApp.getUi().alert("Ce Sheet est une édition créée par le Portail : il garde ses données. Tout se gère dans le Portail (page équipe) et dans le menu Portail du Sheet de la première édition.");
}
function onOpen() {
  // Une édition créée par le Portail est une COPIE du Sheet, et une copie emporte une copie du script : son menu ne doit pas agir sur la première édition.
  try { if (SpreadsheetApp.getActive().getId() !== SHEET_ID) { SpreadsheetApp.getUi().createMenu('Portail').addItem('À propos de cette édition', 'messageEditionCopie').addToUi(); return; } } catch (errCopie) { /* contexte sans classeur actif */ }
  SpreadsheetApp.getUi().createMenu('Portail')
    .addItem('Envoyer les emails prêts', 'envoyerEmailsPrets')
    .addItem('Annuler les emails prêts', 'annulerEmailsPrets')
    .addSeparator()
    .addItem('Préparer un renvoi pour la ligne sélectionnée', 'renvoyerEmailLigne')
    .addItem('Créer les lignes Suivi manquantes', 'reparerSuiviManquants')
    .addItem('Étiqueter les dossiers Drive selon la Sélection', 'etiquetterTousLesDossiers')
    .addItem('Régénérer les documents (nouvelle mise en page)', 'regenererDocuments')
    .addItem('Définir le mot de passe administrateur', 'definirMotDePasseAdmin')
    .addItem('Où en est la régénération des documents ?', 'afficherAvancementRegeneration')
    .addItem('Envoyer le récap des dernières 24 h', 'envoyerRecapDernieres24h')
    .addItem('Faire une sauvegarde maintenant', 'sauvegardeMaintenant')
    .addSeparator()
    .addItem('Créer les profils de démonstration', 'creerProfilsDemo')
    .addItem('Où en sont les profils de démonstration ?', 'afficherAvancementDemo')
    .addItem('Supprimer les profils de démonstration', 'supprimerProfilsDemo')
    .addSeparator()
    .addItem('Vérifier les réglages', 'verifierReglages')
    .addToUi();
}

function envoyerEmailsPrets() {
  const ui = SpreadsheetApp.getUi();
  const liste = emailsEnAttente_();
  if (!liste.length) { ui.alert('Aucun email prêt.'); return; }
  const r = lireReglages_();
  const reel = String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const mode = reel ? 'MODE REEL : les participants vont recevoir ces emails.' : 'Mode TEST : tout sera envoyé à ' + (r.email_test || Session.getEffectiveUser().getEmail()) + '.';
  const apercu = liste.slice(0, 15).map(function (e) { return '• ' + e.cle + ' : ' + e.projet + ' (' + e.email + ')'; }).join('\n') +
    (liste.length > 15 ? '\n… et ' + (liste.length - 15) + ' autres' : '');
  if (ui.alert('Envoyer ' + liste.length + ' email(s) ?', apercu + '\n\n' + mode, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  const bilan = { 'Envoyé': 0, 'Erreur': 0, 'Autre': 0 };
  liste.forEach(function (e) {
    const res = envoyerLigneJournal_(e.numero);
    bilan[res.statut === 'Envoyé' ? 'Envoyé' : (res.statut === 'Erreur' ? 'Erreur' : 'Autre')]++;
  });
  ui.alert('Terminé : ' + bilan['Envoyé'] + ' envoyé(s), ' + bilan['Erreur'] + ' erreur(s), ' + bilan['Autre'] + ' en attente, ignoré(s) ou bloqué(s) (contrat manquant).\nDétails dans l\'onglet Journal emails.');
}

function annulerEmailsPrets() {
  const ui = SpreadsheetApp.getUi();
  const liste = emailsEnAttente_();
  if (!liste.length) { ui.alert('Aucun email prêt.'); return; }
  if (ui.alert('Annuler ' + liste.length + ' email(s) prêt(s) ?', 'Les statuts restent inchangés, seuls les emails sont annulés.', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  const journal = classeur_().getSheetByName(P_TABS.JOURNAL);
  liste.forEach(function (e) { journal.getRange(e.numero, 7, 1, 2).setValues([['Annulé', 'Annulé depuis le menu']]); });
  journalInvalider_();
}

function renvoyerEmailLigne() {
  const ui = SpreadsheetApp.getUi();
  const feuille = SpreadsheetApp.getActiveSheet();
  if (feuille.getName() !== P_TABS.SUIVI || feuille.getActiveCell().getRow() < 2) { ui.alert('Sélectionner une ligne de l\'onglet Suivi.'); return; }
  const reponse = ui.prompt('Quel email renvoyer ?', 'Écrire : recue, acceptee, attente, refusee, final_recu ou confirmee', ui.ButtonSet.OK_CANCEL);
  if (reponse.getSelectedButton() !== ui.Button.OK) return;
  const cle = reponse.getResponseText().trim();
  const prepare = preparerEmail_(cle, lireLigneSuivi_(feuille, feuille.getActiveCell().getRow()), true);
  ui.alert(prepare.statut === 'Erreur' ? 'Impossible : ' + prepare.detail : 'Email ' + cle + ' prêt. Utiliser Portail > Envoyer les emails prêts pour confirmer.');
}

function verifierReglages() {
  const r = lireReglages_();
  const mode = String(r.mode_envoi || 'TEST').toUpperCase() === 'REEL' ? 'REEL (les participants reçoivent les emails)' : 'TEST (rien ne part chez les participants)';
  const vides = ['lien_formulaire_final', 'lien_faq', 'lien_infos_pratiques', 'date_reponses', 'date_limite_dossier'].filter(function (k) { return !String(r[k] || '').trim(); });
  SpreadsheetApp.getUi().alert('Mode d\'envoi : ' + mode + '\nEmails restants aujourd\'hui : ' + MailApp.getRemainingDailyQuota() +
    '\nRéglages encore vides : ' + (vides.length ? vides.join(', ') : 'aucun'));
}

// =====================================================================
// 09. CANDIDATURES : formulaire public, sans code d'accès
// =====================================================================
const CANDIDATURES_HEADERS = ['Date', 'id', 'Pôle', 'Projet', 'Formule', 'Prénom', 'Nom', 'Email', 'Téléphone', 'Déjà participé', 'Dossier Drive', 'Fiche', 'Réponses', 'Alerte'];

// Texte par défaut, utilisé tant que la cellule texte_donnees des Réglages est vide.
const DONNEES_DEFAUT = "Les informations que tu donnes dans ce formulaire (nom, email, téléphone, réponses et photos) sont utilisées uniquement par l'équipe d'organisation du festival, pour étudier ta candidature, te répondre et, si elle est retenue, organiser ta participation.\n\nElles sont consultées par les organisateurs concernés par ton pôle. Ton email et ton téléphone ne sont jamais publiés.\n\nSi ta candidature est retenue, les textes et photos que tu donneras à l'inscription finale pourront être publiés sur le site et les réseaux du festival. Cela te sera précisé à ce moment-là.\n\nPour les artistes et les facilitateurs : l’IBAN éventuel n’est vu que par les personnes qui gèrent les paiements et sert uniquement à te régler ; les allergies ou intolérances alimentaires, facultatives, servent uniquement à préparer tes repas ; les coordonnées d’un invité ne servent qu’à son accueil.\n\nTes données sont conservées le temps nécessaire à l'organisation de l'édition. Pour demander à les consulter, les corriger ou les supprimer, écris à l'équipe du festival.";

// Informations publiques lues par la page : ouverture, conditions et tarifs de chaque pôle.
// Page publique : 1 lecture des Réglages + 1 lecture des Pôles (avant : une douzaine de lectures du Sheet, donc plusieurs secondes).
// Le résultat reste 60 secondes en mémoire : les visiteurs suivants reçoivent la réponse tout de suite.
// Les refus côté serveur (pôle fermé, etc.) lisent toujours le Sheet en direct.
// =====================================================================
// CONDITIONS VALIDÉES (document « Conditions de participation et validation des inscriptions », 27 octobre 2026)
// - Les cases d'engagement : une case par engagement, toutes obligatoires, jamais cochées d'avance. Cocher ne vaut ni sélection, ni inscription, ni signature.
// - La preuve est gardée avec la candidature : version, date et texte exact de chaque case cochée.
// - Si un texte change, changer aussi ENGAGEMENTS_VERSION : les anciennes preuves restent lisibles dans les dossiers.
// =====================================================================
const ENGAGEMENTS_VERSION = '2026-11-17';
const ENG_DATES = "J’ai pris connaissance des dates du festival et de l’installation prévue le 25 mai 2027, entre 14 h et 20 h.";
const ENG_AUTONOME = "Je m’engage à être autonome pour la structure de mon stand et le matériel nécessaire à mon installation.";
const ENG_CLOTURE = "Je m’engage à maintenir mon espace en activité jusqu’au 30 mai 2027 à 20 h.";
const ENG_FINANCES = "J’ai pris connaissance des conditions financières et des démarches de confirmation applicables en cas de sélection.";
const ENGAGEMENTS = {
  'Artisan': [
    { id: 'artisan_01', texte: ENG_DATES },
    { id: 'artisan_02', texte: ENG_AUTONOME },
    { id: 'artisan_03', texte: "Je m’engage à présenter un stand soigné et esthétique." },
    { id: 'artisan_04', texte: "Je m’engage à ce que mon installation soit adaptée et respectueuse des autres artisans-créateurs." },
    { id: 'artisan_05', texte: "Je comprends que ma candidature sera étudiée par l’équipe organisatrice et qu’elle ne garantit pas ma participation." },
    { id: 'artisan_06', texte: "J’ai pris connaissance des conditions financières et des démarches nécessaires pour confirmer ma participation en cas de sélection." },
    { id: 'artisan_07', texte: ENG_CLOTURE }
  ],
  'Bien-être': [
    { id: 'bienetre_01', texte: ENG_DATES },
    { id: 'bienetre_02', texte: ENG_AUTONOME },
    { id: 'bienetre_03', texte: "Je m’engage à présenter un espace soigné et esthétique." },
    { id: 'bienetre_04', texte: "Je m’engage à ce que mon installation soit adaptée et respectueuse des autres thérapeutes." },
    { id: 'bienetre_05', texte: "Je comprends que ma candidature est soumise à sélection et ne constitue pas une inscription définitive." },
    { id: 'bienetre_06', texte: ENG_FINANCES },
    { id: 'bienetre_07', texte: ENG_CLOTURE }
  ],
  "L'Antre deux mondes": [
    { id: 'antre_01', texte: ENG_DATES },
    { id: 'antre_02', texte: ENG_AUTONOME },
    { id: 'antre_03', texte: "Je m’engage à présenter un espace soigné et esthétique." },
    { id: 'antre_04', texte: "Je m’engage à ce que mon installation soit adaptée et respectueuse des autres participant·es." },
    { id: 'antre_05', texte: "Je comprends que ma candidature sera étudiée par l’équipe organisatrice et ne garantit pas ma participation." },
    { id: 'antre_06', texte: ENG_FINANCES },
    { id: 'antre_07', texte: ENG_CLOTURE }
  ],
  'Atelier': [
    { id: 'atelier_01', texte: "Je comprends que ma candidature est soumise à sélection et ne constitue pas une inscription définitive." },
    { id: 'atelier_02', texte: "Je comprends que chaque intervention workshop a une durée fixe de deux heures, et que l’organisation confirme le nombre d’interventions retenues (une ou deux) sans garantir deux créneaux." },
    { id: 'atelier_03', texte: "Je m’engage à être présent·e au lieu, à la date et à l’heure communiqués par le régisseur technique et à réaliser l’atelier selon le programme prévu." },
    { id: 'atelier_04', texte: "Je m’engage à veiller à ce que mon installation et la sonorité de mon atelier soient adaptées et respectueuses des autres ateliers." },
    { id: 'atelier_05', texte: "Je comprends que mes besoins matériels et logistiques seront étudiés par l’organisation et ne constituent pas une garantie de fourniture de matériel." },
    { id: 'atelier_06', texte: "J’ai pris connaissance des conditions d’hospitalité du facilitateur et de l’invité." },
    { id: 'atelier_07', texte: "J’ai pris connaissance du forfait total versé par l’association : 135 € pour une intervention workshop ou 185 € pour deux interventions, par virement bancaire entre le 2 et le 8 juin 2027, sans rémunération ni prise en charge supplémentaire après signature." }
  ],
  'Stand / Miam Miam': [
    { id: 'foodtruck_01', texte: "J’ai pris connaissance de l’installation le 25 mai 2027, entre 10 h et 18 h, et je m’engage à être opérationnel·le le soir du 25 mai." },
    { id: 'foodtruck_02', texte: "Je confirme que ma proposition alimentaire est végétarienne." },
    { id: 'foodtruck_03', texte: "J’ai pris connaissance des justificatifs administratifs et d’hygiène demandés." },
    { id: 'foodtruck_04', texte: "J’ai pris connaissance du forfait correspondant à ma catégorie Food Truck." }
  ],
  'Bénévoles': [
    { id: 'benevole_01', texte: "Je confirme avoir au moins 18 ans." },
    { id: 'benevole_02', texte: "Je comprends que les conditions détaillées de mon engagement seront précisées dans le contrat bénévole transmis par l’organisation." },
    { id: 'benevole_03', texte: "Je m’engage à participer à une réunion de préparation en visioconférence avec le ou la référent·e de mon pôle. Si je ne peux vraiment pas y assister en direct, je regarderai obligatoirement l’enregistrement avant le festival." }
  ]
};
// Ce qui est gardé avec la candidature (ou le dossier bénévole) : lisible directement dans la fiche.
function preuveEngagements_(pole) {
  const liste = ENGAGEMENTS[pole] || [];
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  try { archiverConditions_(); } catch (err) { Logger.log('Archive des conditions : ' + err.message); }
  return 'Conditions acceptées, version ' + ENGAGEMENTS_VERSION + ', le ' + quand + ' : ' + liste.length + ' cases sur ' + liste.length + ' (textes de cette version dans l’onglet « Versions des conditions »).';
}
// Les textes exacts de chaque version sont gardés une fois dans un onglet : la fiche garde une note courte, l'onglet prouve ce que disait chaque case.
function archiverConditions_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(cleProp_('conditions_archivees')) === ENGAGEMENTS_VERSION) return;
  const f = creerOnglet_(classeur_(), 'Versions des conditions', ['Version', 'Pôle', 'Case', 'Texte'], []);
  const lignes = [];
  Object.keys(ENGAGEMENTS).forEach(function (pole) { ENGAGEMENTS[pole].forEach(function (x) { lignes.push([ENGAGEMENTS_VERSION, pole, x.id, x.texte]); }); });
  Object.keys(CONDITIONS_VALIDEES).forEach(function (pole) { lignes.push([ENGAGEMENTS_VERSION, pole, 'conditions', CONDITIONS_VALIDEES[pole]]); });
  f.getRange(f.getLastRow() + 1, 1, lignes.length, 4).setNumberFormat('@').setValues(lignes);
  props.setProperty(cleProp_('conditions_archivees'), ENGAGEMENTS_VERSION);
}
// Vérifie que toutes les cases du pôle ont été cochées. Retourne '' si oui, sinon le message d'erreur.
function verifierEngagements_(pole, recus) {
  const liste = ENGAGEMENTS[pole];
  if (!liste) return '';
  const ids = Array.isArray(recus) ? recus.map(String) : [];
  const manque = liste.some(function (e) { return ids.indexOf(e.id) < 0; });
  return manque ? "Coche toutes les cases d’engagement pour continuer." : '';
}
// Ce qui est montré au public pour un pôle (sans rien d'interne).
function engagementsPublics_(pole) { return (ENGAGEMENTS[pole] || []).map(function (e) { return { id: e.id, texte: e.texte }; }); }

// Textes de conditions validés, montrés avant l'envoi de la candidature. Le lien de paiement n'y figure pas : le paiement vient après la sélection.
const CONDITIONS_VALIDEES = {
  'Artisan': "INFORMATIONS À CONNAÎTRE\nLe Festival Mantra Joie est organisé par l’association Lyam en Marche.\nIl se déroule du 26 au 30 mai 2027, à Isis en Cévennes.\nLe festival se termine le dimanche 30 mai à minuit.\nL’installation des stands est prévue le 25 mai 2027, entre 14 h et 20 h. La présence est attendue jusqu’au 30 mai 2027 à 20 h.\nLes candidatures sont ouvertes jusqu’au 31 décembre 2026. Elles sont étudiées par l’équipe organisatrice à l’issue de cette période. Les résultats sont communiqués à partir du 15 janvier 2027.\nUne candidature ne constitue pas une inscription définitive.\n\nENGAGEMENTS DE L’ARTISAN·E\n• Être autonome pour la structure de son stand et le matériel nécessaire à son installation.\n• Présenter un stand soigné et esthétique.\n• Veiller à ce que son installation soit adaptée et respectueuse des autres artisans-créateurs.\n\nENGAGEMENTS DE L’ORGANISATEUR\nPar l’intermédiaire de Charlotte, référente des stands :\n• Assurer la fluidité de l’organisation.\n• Fournir les conditions nécessaires à une installation harmonieuse des stands.\n\nCONDITIONS FINANCIÈRES\n• Forfait solo : 210 €, camping compris.\n• Forfait duo : 280 €, camping de 5 nuits compris pour les deux personnes.\nLe paiement intervient lors de la confirmation après sélection.\n\nAPRÈS LA SÉLECTION\nTu reçois un email précisant les démarches. Pour valider définitivement ta participation :\n• le contrat de participation signé, précédé de la mention « Lu et approuvé » ;\n• les documents complémentaires demandés dans le formulaire de confirmation ;\n• le règlement forfaitaire.\nDate limite de réception du dossier complet et du règlement : 31 janvier 2027. Passé ce délai, si le dossier n’a pas été reçu dans son intégralité, l’organisation se réserve le droit d’annuler la préinscription et de proposer l’emplacement à un·e autre candidat·e.",
  'Bien-être': "INFORMATIONS À CONNAÎTRE\nLe Festival Mantra Joie est organisé par l’association Lyam en Marche.\nIl se déroule du 26 au 30 mai 2027, à Isis en Cévennes.\nLe festival se termine le dimanche 30 mai à minuit.\nL’installation est prévue le 25 mai 2027, entre 14 h et 20 h. La présence est attendue jusqu’au 30 mai 2027 à 20 h.\nLes candidatures sont ouvertes jusqu’au 31 décembre 2026. Elles sont étudiées par l’équipe organisatrice à l’issue de cette période. Les résultats sont communiqués à partir du 15 janvier 2027.\n\nENGAGEMENTS DU OU DE LA THÉRAPEUTE\n• Être autonome pour la structure de son stand et le matériel nécessaire à son installation.\n• Présenter un espace soigné et esthétique.\n• Veiller à ce que son installation soit adaptée et respectueuse des autres thérapeutes.\n\nENGAGEMENTS DE L’ORGANISATEUR\nPar l’intermédiaire de Solène, référente de l’espace Bien-être :\n• Assurer la fluidité de l’organisation.\n• Fournir les conditions nécessaires à une installation harmonieuse.\n\nCONDITIONS FINANCIÈRES\n• Forfait solo : 210 €.\n• Forfait duo : 280 €, camping de 5 nuits compris pour les deux personnes.\nLe paiement intervient après sélection.\n\nAPRÈS LA SÉLECTION\nTu reçois un email précisant les démarches. La participation est définitivement validée après réception :\n• du contrat signé, précédé de la mention « Lu et approuvé » ;\n• des documents complémentaires demandés via le formulaire de confirmation ;\n• du règlement forfaitaire.\nDate limite : 31 janvier 2027. Passé ce délai, si le dossier n’a pas été reçu dans son intégralité, l’organisation se réserve le droit d’annuler la préinscription et de proposer l’emplacement à un·e autre candidat·e.",
  "L'Antre deux mondes": "INFORMATIONS À CONNAÎTRE\nLe Festival Mantra Joie est organisé par l’association Lyam en Marche.\nIl se déroule du 26 au 30 mai 2027, à Isis en Cévennes.\nLe festival se termine le dimanche 30 mai à minuit.\nL’installation est prévue le 25 mai 2027, entre 14 h et 20 h. La présence est attendue jusqu’au 30 mai 2027 à 20 h.\nLes candidatures sont ouvertes jusqu’au 31 décembre 2026. Elles sont étudiées à l’issue de cette période. Les résultats sont communiqués à partir du 15 janvier 2027.\n\nCRITÈRE IMPORTANT\nL’activité principale doit être une prestation ou une expérience. La vente complémentaire est possible uniquement pour des créations artisanales ou produits faits maison, sans achat-revente.\n\nENGAGEMENTS DU CRÉATEUR OU DE LA CRÉATRICE\n• Être autonome pour la structure de son stand et le matériel nécessaire à son installation.\n• Présenter un espace soigné et esthétique.\n• Veiller à ce que son installation soit adaptée et respectueuse des autres participant·es.\n\nENGAGEMENTS DE L’ORGANISATEUR\nPar l’intermédiaire de Solène, référente de l’Antre Deux Mondes :\n• Assurer la fluidité de l’organisation.\n• Fournir les conditions nécessaires à une installation harmonieuse.\n\nCONDITIONS FINANCIÈRES\n• Forfait solo : 210 €, camping de 5 nuits compris pour une personne.\n• Forfait duo : 280 €, camping de 5 nuits compris pour les deux personnes.\nLe règlement intervient après sélection.\n\nAPRÈS LA SÉLECTION\nTu reçois un email précisant les démarches. La participation est définitivement validée après réception :\n• du contrat signé, précédé de la mention « Lu et approuvé » ;\n• des documents complémentaires demandés via le formulaire de confirmation ;\n• du règlement forfaitaire.\nDate limite : 31 janvier 2027. Passé ce délai, si le dossier n’a pas été reçu dans son intégralité, l’organisation se réserve le droit d’annuler la préinscription et de proposer l’emplacement à une autre personne.",
  'Atelier': "INFORMATIONS À CONNAÎTRE\nLe Festival Mantra Joie est organisé par l’association Lyam en Marche.\nIl se déroule du 26 au 30 mai 2027, à Isis en Cévennes.\nLe festival se termine le dimanche 30 mai à minuit.\nChaque intervention workshop dure deux heures. Tu peux proposer une ou deux interventions : l’organisation confirme le nombre d’interventions retenues et ne garantit pas automatiquement deux créneaux. La durée est fixée par l’organisation et ne peut pas être choisie librement.\nLes voyages sonores ne sont pas retenus : Mantra Joie est un festival de chant.\nChaque atelier doit se suffire à lui-même, sans suite en plusieurs parties. Si l’organisation souhaite doubler un atelier, elle en parle avec la personne au moment de la programmation.\nLes candidatures sont ouvertes jusqu’au 31 décembre 2026. Elles sont étudiées à l’issue de cette période. Les résultats sont communiqués à partir du 15 janvier 2027.\n\nENGAGEMENTS DU FACILITATEUR OU DE LA FACILITATRICE\n• Être présent·e au lieu, à la date et à l’heure communiqués par le régisseur technique.\n• Réaliser l’atelier selon le programme prévu.\n• Veiller à ce que l’installation et la sonorité soient adaptées et respectueuses des autres ateliers.\n\nBESOINS TECHNIQUES ET LOGISTIQUES\nTu renseignes tes besoins matériels et logistiques dans le formulaire. L’organisation les étudie et détermine les possibilités de mise à disposition du matériel. Aucun matériel particulier n’est garanti automatiquement au moment de la candidature. Les ateliers sont prévus sous des structures couvertes.\n\nENGAGEMENTS DE L’ORGANISATEUR\nPar l’intermédiaire d’Awa, référente Workshops :\n• Assurer la fluidité de l’organisation.\n• Fournir les conditions nécessaires à une installation harmonieuse, en tenant compte des besoins techniques, en lien avec le régisseur.\n\nHOSPITALITÉ DU FACILITATEUR OU DE LA FACILITATRICE\nLe Festival Mantra Joie offre :\n• un pass festival ;\n• trois repas le jour de la prestation, sous forme de tickets remis par Awa ;\n• quatre nuits d’hébergement payées par l’association ;\n• un pass invité, dont les coordonnées sont à communiquer dans le formulaire. L’invité règle son propre camping à son arrivée. Ses coordonnées peuvent être modifiées jusqu’au 21 mai 2027.\nSi tu viens seulement pour ton workshop, sans profiter de tout le festival, merci d’arriver au plus tard la veille, avant midi. Ce temps te permet de repérer ton espace, de rencontrer la régie et ta référente, et de sentir l’ambiance du festival.\n\nCONDITIONS FINANCIÈRES\nLe forfait total versé par l’association est de 135 € pour une intervention workshop ou de 185 € pour deux interventions. Le versement est effectué par virement bancaire entre le 2 et le 8 juin 2027. Aucune rémunération ni prise en charge supplémentaire ne pourra être demandée après signature.\n\nAPRÈS LA SÉLECTION\nTu reçois un email précisant les démarches. Pour confirmer ta participation :\n• signer le contrat, précédé de la mention « Lu et approuvé », et le transmettre via le formulaire de confirmation ;\n• fournir ton attestation d’assurance responsabilité civile ;\n• fournir les documents complémentaires demandés ;\n• communiquer les coordonnées de l’invité, le cas échéant ;\n• compléter les informations techniques et logistiques nécessaires ;\n• renseigner les coordonnées bancaires nécessaires au versement du forfait.\nDate limite de réception du dossier complet : 31 janvier 2027. Passé ce délai, si le dossier n’a pas été reçu dans son intégralité, l’organisation, par l’intermédiaire de la référente, se réserve le droit d’annuler la préinscription et de proposer le workshop à un·e autre candidat·e.",
  'Stand / Miam Miam': "INFORMATIONS CONFIRMÉES\nLe Festival Mantra Joie se déroule du 26 au 30 mai 2027, à Isis en Cévennes.\nLe festival se termine le dimanche 30 mai à minuit.\nInstallation le 25 mai 2027, entre 10 h et 18 h. Le food truck doit être opérationnel le soir du 25 mai, car des festivaliers sont déjà sur place.\n\nCRITÈRES DE SÉLECTION\n• La proposition alimentaire doit être végétarienne.\n• Une option sans gluten est appréciée.\n\nJUSTIFICATIFS DEMANDÉS\n• SIRET.\n• Attestation d’assurance.\n• Justificatif d’hygiène alimentaire (HACCP).\n\nCONDITIONS FINANCIÈRES\n• Food trucks repas : 550 € pour deux personnes, 5 nuits de camping incluses.\n• Food trucks desserts et glaces : 450 € pour deux personnes, 5 nuits de camping incluses.\nCes montants comprennent cinq jours de festival et cinq nuits de camping pour deux personnes.\n\nREPAS POUR L’ÉQUIPE DU FESTIVAL\nChaque food truck sélectionné proposant des repas s’engage à fournir une formule repas végétarien à 5 € à l’équipe du festival mentionnée ci-dessus.",
  'Bénévoles': "INFORMATIONS CONFIRMÉES\nLe Festival Mantra Joie se déroule du 26 au 30 mai 2027, à Isis en Cévennes.\nL’âge minimum requis pour les bénévoles est de 18 ans.\nLes engagements détaillés, les missions et les conditions de repas, d’hébergement et d’accès au festival sont précisés dans le contrat bénévole.",
  'Artiste': "INFORMATIONS CONFIRMÉES\nLe Festival Mantra Joie se déroule du 26 au 30 mai 2027, à Isis en Cévennes.\nLe festival se termine le dimanche 30 mai à minuit.\nLes durées de prestation ne sont pas choisies librement par les candidats : elles sont fixées par l’organisation.\n\nHÉBERGEMENT\n4 nuits sont prises en charge, les nuits des 26, 27, 28 et 29 mai 2027. La nuit du dimanche 30 mai est exclue.\n\nRÉMUNÉRATION\nLa rémunération est définie dans ton contrat et versée par virement entre le 2 et le 8 juin 2027."
};

// Tarifs, liens et référentes validés (27 octobre). Rien n'est écrit sans que la personne ait vu la liste (aperçu, puis confirmation).
const VALEURS_VALIDEES = {
  'Artisan':   { payant: 'OUI', montant: '210 €', montant_duo: '280 €', lien: 'https://tinyurl.com/Forfait-Artisan-e-Mantra-Joie', referent: 'Charlotte' },
  'Bien-être': { payant: 'OUI', montant: '210 €', montant_duo: '280 €', lien: 'https://tinyurl.com/Forfait-Bien-Etre-Mantra-Joie', referent: 'Solène' },
  "L'Antre deux mondes": { payant: 'OUI', montant: '210 €', montant_duo: '280 €', lien: 'https://tinyurl.com/Forfait-Antre-2-Mondes', referent: 'Solène' },
  'Atelier':   { payant: 'NON', montant: '', montant_duo: '', lien: '', referent: 'Awa' },
  'Stand / Miam Miam': { payant: 'OUI', montant: '550 €', montant2: '450 €', lien: 'https://tinyurl.com/FORFAIT-FOOD-TRUCK-REPAS', lien2: 'https://tinyurl.com/FOOD-TRUCK-GOURMANDISES', referent: 'Charlotte' }
};

// Noms montrés aux personnes. Les valeurs gardées dans le Sheet restent « Atelier » et « Artisan » : rien à migrer.
const POLE_AFFICHAGE = { 'Atelier': 'Workshops', 'Artisan': 'Artisanat' };
function nomAffiche_(nom) { return POLE_AFFICHAGE[nom] || nom; }

// Choix d'hébergement des artistes (réglage « hebergement_artistes », un choix par ligne). Réglage absent = choix de départ ; réglage vide = question cachée.
function hebergementArtistesChoix_() {
  const r = lireReglages_();
  const brut = r.hebergement_artistes === undefined ? HEBERGEMENT_ARTISTES_DEFAUT : String(r.hebergement_artistes);
  return brut.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
}

function configPublique_() {
  const cache = CacheService.getScriptCache();
  const memo = cache.get(cleProp_('cfg_public'));
  if (memo) { try { return JSON.parse(memo); } catch (err) { /* on recalcule */ } }
  const r = lireReglages_();
  const tous = lirePolesTous_();
  const ouvertDe = function (cle) { return ouvertGlobal_(cle, r); };
  const poles = [];
  CATEGORIES.forEach(function (nom) {
    const p = tous[normaliserNom_(nom)];
    if (!p) return;
    poles.push({ nom: nom, nom_affiche: nomAffiche_(nom), ouvert: poleOuvert_(p), payant: String(p.payant).trim().toUpperCase() === 'OUI', montant: String(p.montant), montant_duo: String(p.montant_duo), conditions: String(p.conditions),
      description: descriptionPole_(nom, p), message_ferme: poleOuvert_(p) ? '' : messagePoleFerme_(nom, p),
      engagements: engagementsPublics_(nom),
      offres: nom === 'Stand / Miam Miam' ? [{ nom: 'Food truck repas', montant: String(p.montant) }, { nom: 'Food truck desserts et glaces', montant: String(p.montant2) }] : [],
      contact: String(p.afficher_contact || '').trim().toUpperCase() === 'OUI' && p.referent ? { nom: String(p.referent), email: String(p.email_referent || '') } : null });
  });
  const config = { ok: true, version: VERSION, festival: FESTIVAL,
    ouvert: { candidatures: ouvertDe('candidatures_ouvertes'), formulaire_final: ouvertDe('formulaire_final_ouvert'), benevoles: ouvertDe('benevoles_ouverts') },
    messages_fermes: { candidatures: messageFerme_('candidatures', r), formulaire_final: messageFerme_('formulaire_final', r), benevoles: messageFerme_('benevoles', r) },
    contrat_obligatoire: String(r.contrat_obligatoire || 'OUI').trim().toUpperCase() !== 'NON',
    hebergement_artistes: hebergementArtistesChoix_(),
    iban_obligatoire: String(r.iban_obligatoire || 'OUI').trim().toUpperCase() !== 'NON',
    code_partage_actif: String(r.code_partage_actif || 'OUI').trim().toUpperCase() !== 'NON',
    engagements_version: ENGAGEMENTS_VERSION, engagements_benevoles: engagementsPublics_('Bénévoles'),
    date_reponses: String(r.date_reponses || ''), texte_donnees: String(r.texte_donnees || '').trim() || DONNEES_DEFAUT, poles: poles,
    options: { bilingue: optionActive_('bilingue') }, edition: { id: edition_().id, nom: String(r.edition || edition_().nom) } };
  const json = JSON.stringify(config);
  if (json.length < 90000) cache.put(cleProp_('cfg_public'), json, 60);
  return config;
}

function recevoirCandidature_(data) {
  verifierOuverture_('application');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) throw new Error('Un autre envoi est en cours. Réessaie dans un instant.');
  try {
    if (!/^[a-zA-Z0-9-]{8,100}$/.test(data.submission_id || '')) throw new Error('Identifiant de soumission manquant.');
    const pole = clean_(data.pole);
    const infoPole = lirePole_(pole);
    if (CATEGORIES.indexOf(pole) < 0 || !infoPole.trouve) throw new Error('Pôle inconnu.');
    if (!poleOuvert_(infoPole)) throw new Error(messagePoleFerme_(pole, infoPole));
    const projet = clean_(data.name), prenom = clean_(data.first_name), nom = clean_(data.last_name);
    const email = clean_(data.email), telephone = clean_(data.phone);
    if (!projet || !prenom || !nom || !telephone) throw new Error('Nom du projet, prénom, nom et téléphone requis.');
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Adresse email invalide.');
    const erreurEng = verifierEngagements_(pole, data.engagements);
    if (erreurEng) throw new Error(erreurEng);
    if ((!ENGAGEMENTS[pole] && !data.consent_terms) || !data.consent_data) throw new Error("Les cases d'acceptation sont obligatoires.");
    const photos = data.photos || [];
    if (!photos.length || photos.length > 6) throw new Error('Ajoute entre 1 et 6 photos.');
    // Longueurs limitées : une cellule Google Sheets accepte 50 000 caractères au maximum.
    const reponses = (Array.isArray(data.answers) ? data.answers : []).slice(0, 80).map(function (a) {
      return { k: clean_(a.k).slice(0, 60), label: clean_(a.label).replace(/^[=+\-@\s]+/, '').slice(0, 200), value: clean_(a.value).slice(0, 2000) };
    });
    // Preuve des engagements acceptés : version, date et texte exact de chaque case, gardés avec la candidature. Celle du navigateur est écartée : seule celle du serveur compte.
    for (let i = reponses.length - 1; i >= 0; i--) if (reponses[i].k === 'conditions_acceptees' || reponses[i].label === 'Conditions acceptées') reponses.splice(i, 1);
    if (ENGAGEMENTS[pole]) reponses.push({ k: 'conditions_acceptees', label: 'Conditions acceptées', value: preuveEngagements_(pole) });
    // SIRET : obligatoire pour tous les pôles sauf Artiste (vérifié ici, avant de créer le moindre dossier Drive).
    const dispenseSiret = reponses.filter(function (a) { return a.k === 'siret_dispense'; })[0];
    const sansSiret = !!dispenseSiret && dispenseSiret.value.trim().length >= 10;   // « Je n'ai pas de SIRET » + l'explication de la personne
    if (pole !== 'Artiste' && !sansSiret) {
      const ligneSiret = reponses.filter(function (a) { return a.k === 'siret'; })[0];
      const chiffres = ligneSiret ? ligneSiret.value.replace(/\s+/g, '') : '';
      if (!chiffres) throw new Error('Le numéro de SIRET est obligatoire pour ce pôle.');
      if (!/^\d{14}$/.test(chiffres)) throw new Error('Le numéro de SIRET doit avoir 14 chiffres.');
      ligneSiret.value = chiffres;
    }
    const formule = clean_(data.formule) === 'Duo' ? 'Duo' : 'Individuel';

    const classeur = classeur_();
    const onglet = creerOnglet_(classeur, P_TABS.CANDIDATURES, CANDIDATURES_HEADERS, []);
    if (onglet.getLastRow() >= 2 && onglet.getRange(2, 2, onglet.getLastRow() - 1, 1).getValues().some(function (l) { return l[0] === data.submission_id; })) {
      return { ok: true, version: VERSION, doublon: true };
    }

    const racine = racineEdition_();
    const parent = subfolder_(subfolder_(racine, 'Candidatures'), pole.replace(/[\\\/:*?"<>|]/g, '-'));
    const dossier = parent.createFolder(folderName_(pole, projet));
    const idsPhotos = photos.map(function (photo, i) { return saveData_(dossier, photo, 'photo-' + (i + 1) + '.jpg', 'image/jpeg', false).id; });
    const texte = reponses.map(function (a) { return a.label + ' : ' + a.value; }).join('\n').slice(0, 45000);
    const recu = timestamp_();
    const urlFiche = creerFicheCandidature_(dossier, { pole: pole, formule: formule, projet: projet, prenom: prenom, nom: nom, email: email, telephone: telephone,
      passe: clean_(data.past) + (clean_(data.past_years) ? ' (' + clean_(data.past_years) + ')' : ''), reponses: reponses, recu: recu }, idsPhotos);
    onglet.appendRow([recu, data.submission_id, pole, safeCell_(projet), formule, safeCell_(prenom), safeCell_(nom), safeCell_(email), safeCell_(telephone),
      safeCell_(clean_(data.past) + (clean_(data.past_years) ? ' (' + clean_(data.past_years) + ')' : '')), dossier.getUrl(), urlFiche, safeCell_(texte), '']);
    onglet.getRange(onglet.getLastRow(), CANDIDATURES_HEADERS.indexOf('Téléphone') + 1).setNumberFormat('@').setValue(String(safeCell_(telephone)));   // le téléphone reste du texte : le 0 du début ne disparaît plus
    ecrireColonnesReponses_(onglet, reponses);
    const ligneCandidature = onglet.getLastRow();

    let avertissement = '';
    try {
      const invitation = clean_(data.invitation_token) ? invitationPourJeton_(clean_(data.invitation_token)) : null;
      ajouterSuivi_({ id: data.submission_id, pole: pole, projet: projet, formule: formule, prenom: prenom, nom: nom, email: email, tel: telephone, notes: dossier.getUrl(), origine: invitation ? 'Réinvité' : '' }, true);
      if (invitation) { try { invitationMarquerRecue_(invitation); } catch (errInv) { Logger.log('Invitation : ' + errInv.message); } }
    } catch (err) {
      avertissement = String(err && err.message ? err.message : err);
      console.log('Candidature enregistrée, suivi ou accusé en erreur : ' + avertissement);
      onglet.getRange(ligneCandidature, CANDIDATURES_HEADERS.indexOf('Alerte') + 1).setValue('Suivi ou email 1 en erreur : ' + avertissement).setFontColor('#C43D2B');
    }
    return { ok: true, version: VERSION, id: data.submission_id, avertissement: avertissement + (urlFiche ? '' : ' Fiche non créée : ' + LAST_DOC_ERROR) };
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

// ---------- Fiche de candidature (document Google dans le dossier Drive) ----------
const CHAMPS_COMMUNS_FICHE = ['name', 'first_name', 'last_name', 'email', 'phone', 'past', 'past_years', 'presentation', 'links'];

function creerFicheCandidature_(dossier, c, idsPhotos) {
  try {
    const titre = 'Candidature - ' + c.pole + ' - ' + c.projet;
    const doc = DocumentApp.create(titre + ' - ' + FESTIVAL);
    const id = doc.getId();
    const body = doc.getBody();
    docSetup_(body);
    docHero_(body, FESTIVAL.toUpperCase() + '  ·  CANDIDATURE  ·  ' + String(c.pole).toUpperCase(), c.projet, 'Reçue le ' + c.recu);
    // Photos tout en haut : première photo en grand, les autres en grille.
    if (idsPhotos && idsPhotos.length) {
      docFeatured_(body, idsPhotos[0]);
      if (idsPhotos.length > 1) docGallery_(body, idsPhotos.slice(1));
    }
    docSpacer_(body, 8);
    docInfo_(body, [['Pôle', c.pole], ['Formule', c.formule], ['Prénom et nom', c.prenom + ' ' + c.nom], ['Email', c.email],
      ['Téléphone', c.telephone], ['A déjà participé', c.passe], ['Reçue le', c.recu]]);
    const val = function (k) { const a = c.reponses.filter(function (x) { return x.k === k; })[0]; return a ? clean_(a.value) : ''; };
    if (val('presentation')) { docSection_(body, 'Activité en une phrase'); docBodyText_(body, val('presentation')); }
    if (val('links')) { docSection_(body, 'Liens'); docBodyText_(body, val('links')); }
    const details = c.reponses.filter(function (x) { return CHAMPS_COMMUNS_FICHE.indexOf(x.k) < 0; }).map(function (x) { return [clean_(x.label), clean_(x.value)]; });
    if (details.length) { docSection_(body, 'Détails de la proposition'); docInfo_(body, details); }
    docSpacer_(body, 8);
    docLinkLine_(body, 'Ouvrir le dossier Drive', dossier.getUrl());
    doc.saveAndClose();
    DriveApp.getFileById(id).moveTo(dossier);
    exporterFichePdf_(id, dossier);   // copie PDF à côté du Doc
    return doc.getUrl();
  } catch (err) {
    LAST_DOC_ERROR = String(err && err.message ? err.message : err);
    console.log('Fiche de candidature non créée : ' + LAST_DOC_ERROR);
    return '';
  }
}

// ---------- PDF des conditions, généré depuis le texte du Sheet ----------
function hashTexte_(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h);
}

function pdfConditions_(nomPole) {
  const pole = CATEGORIES.filter(function (c) { return normaliserNom_(c) === normaliserNom_(nomPole); })[0];
  if (!pole) throw new Error('Pôle inconnu.');
  const p = lirePole_(pole);
  const texte = String(p.conditions || '').trim();
  if (!p.trouve || !texte) throw new Error("Les conditions de ce pôle ne sont pas encore publiées.");
  const r = lireReglages_();
  const infos = [];
  if (String(p.payant).trim().toUpperCase() === 'OUI' && String(p.montant).trim() !== '') {
    infos.push(['Participation financière', formaterMontant_(p.montant) + (String(p.montant_duo).trim() ? ' en individuel  ·  ' + formaterMontant_(p.montant_duo) + ' en duo' : '')]);
  } else if (String(p.payant).trim().toUpperCase() === 'NON') {
    infos.push(['Participation financière', 'Gratuite']);
  }
  if (String(r.date_reponses || '').trim()) infos.push(['Réponses aux candidatures', String(r.date_reponses)]);
  const cle = 'pdf:' + pole + ':' + hashTexte_(texte + JSON.stringify(infos) + String(r.edition || ''));
  const cache = CacheService.getScriptCache();
  const garde = cache.get(cle);
  if (garde) return { ok: true, filename: 'Conditions-' + slug_(pole) + '.pdf', data: garde };

  const doc = DocumentApp.create('Conditions - ' + pole);
  const id = doc.getId();
  try {
    const body = doc.getBody();
    docSetup_(body);
    docHero_(body, FESTIVAL.toUpperCase() + '  ·  CONDITIONS DE PARTICIPATION', pole, String(r.edition || ''));
    docSpacer_(body, 8);
    docInfo_(body, infos);
    docSection_(body, 'Conditions et critères de sélection');
    texte.split(/\n{2,}/).forEach(function (bloc) { if (bloc.trim()) docBodyText_(body, bloc.trim()); });
    docSpacer_(body, 10);
    docBodyText_(body, 'Document généré à partir des conditions en vigueur au ' + timestamp_().substring(0, 10) + '.');
    doc.saveAndClose();
    const octets = DriveApp.getFileById(id).getAs('application/pdf').getBytes();
    const data = Utilities.base64Encode(octets);
    try { if (data.length < 90000) cache.put(cle, data, 600); } catch (e2) { /* cache plein */ }
    return { ok: true, filename: 'Conditions-' + slug_(pole) + '.pdf', data: data };
  } finally {
    try { DriveApp.getFileById(id).setTrashed(true); } catch (e3) { /* déjà supprimé */ }
  }
}

// Menu Portail : crée dans Suivi les candidatures reçues qui n'y figurent pas (sans envoyer d'email).
function reparerSuiviManquants() {
  const ui = SpreadsheetApp.getUi();
  const classeur = classeur_();
  const cand = classeur.getSheetByName(P_TABS.CANDIDATURES);
  const suivi = feuilleSuivi_();
  const presents = {};
  if (suivi.getLastRow() >= 2) suivi.getRange(2, 1, suivi.getLastRow() - 1, 1).getValues().forEach(function (l) { presents[String(l[0])] = true; });
  let crees = 0;
  if (cand && cand.getLastRow() >= 2) {
    const entetes = cand.getRange(1, 1, 1, cand.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); });
    const col = function (nom) { return entetes.indexOf(nom); };
    cand.getRange(2, 1, cand.getLastRow() - 1, cand.getLastColumn()).getValues().forEach(function (l) {
      const id = String(l[col('id')]);
      if (!id || presents[id]) return;
      ajouterSuivi_({ id: id, pole: l[col('Pôle')], projet: l[col('Projet')], formule: l[col('Formule')], prenom: l[col('Prénom')], nom: l[col('Nom')], email: l[col('Email')], notes: l[col('Dossier Drive')] }, false);
      presents[id] = true;
      crees++;
    });
  }
  eqLireOnglet_('Bénévoles').forEach(function (b) {
    const id = String(b.submission_id || '');
    if (!id || presents[id]) return;
    ajouterSuivi_({ id: id, pole: POLE_BENEVOLE, projet: b.name, formule: 'Individuel', prenom: b.first_name, nom: b.last_name, email: b.email, notes: b.drive_folder }, false);
    presents[id] = true;
    crees++;
  });
  Object.keys(TABS).forEach(function (categorie) {
    if (categorie === 'Bénévole') return;
    eqLireOnglet_(TABS[categorie]).forEach(function (o) {
      const id = String(o.submission_id || '');
      if (!id || presents[id]) return;
      ajouterSuiviParticipant_({ id: id, categorie: String(o.category || categorie), projet: o.name, prenom: o.first_name, nom: o.last_name, email: o.email, dossier: o.drive_folder }, false);
      presents[id] = true;
      crees++;
    });
  });
  ui.alert(crees ? crees + ' ligne(s) créée(s) dans Suivi. Aucun email envoyé.' : 'Rien à réparer : toutes les candidatures, tous les participants et tous les bénévoles sont dans Suivi.');
}


// =====================================================================
// 10. ÉTIQUETTE DE STATUT SUR LE DOSSIER DRIVE
// Accepté, Liste d'attente, Refusé : le nom du dossier devient
// « [Accepté] Artisan - Studio Lune - 09-10-2026 ». À étudier : pas d'étiquette.
// =====================================================================
const ETIQUETTES_SELECTION = ['Accepté', "Liste d'attente", 'Refusé'];
const RE_ETIQUETTE = /^\[(Accepté|Liste d'attente|Refusé)\]\s*/;

// Le dossier de la candidature : lien dans l'onglet Candidatures (par id), sinon dans Notes.
function dossierCandidature_(ligne) {
  let url = '';
  const cand = classeur_().getSheetByName(P_TABS.CANDIDATURES);
  if (cand && cand.getLastRow() > 1) {
    const ci = CANDIDATURES_HEADERS.indexOf('id');
    const di = CANDIDATURES_HEADERS.indexOf('Dossier Drive');
    const valeurs = cand.getRange(2, 1, cand.getLastRow() - 1, CANDIDATURES_HEADERS.length).getValues();
    for (let i = 0; i < valeurs.length; i++) {
      if (valeurs[i][ci] === ligne.id) { url = String(valeurs[i][di] || ''); break; }
    }
  }
  if (!url) url = String(ligne['Notes'] || '');
  const m = url.match(/folders\/([-\w]{20,})/);
  return m ? DriveApp.getFolderById(m[1]) : null;
}

// Renvoie '' si tout va bien, sinon le message d'erreur.
function etiquetterDossier_(ligne, statut) {
  const dossier = dossierCandidature_(ligne);
  if (!dossier) return 'Dossier Drive introuvable pour cette ligne (colonne Dossier Drive de Candidatures).';
  const actuel = dossier.getName();
  const base = actuel.replace(RE_ETIQUETTE, '');
  const nom = ETIQUETTES_SELECTION.indexOf(statut) >= 0 ? '[' + statut + '] ' + base : base;
  if (nom !== actuel) dossier.setName(nom);
  return '';
}

function etiquetterAvecAlerte_(feuille, numero, ligne, statut) {
  if (ligne['Pôle'] === POLE_BENEVOLE) return;   // pas d'étiquette sur les dossiers bénévoles
  try {
    const erreur = etiquetterDossier_(ligne, statut);
    if (erreur) majAlerte_(feuille, numero, 'Étiquette du dossier impossible : ' + erreur);
  } catch (err) {
    majAlerte_(feuille, numero, 'Étiquette du dossier impossible : ' + err.message);
  }
}

// Menu : remet les étiquettes de tous les dossiers selon la colonne Sélection.
function etiquetterTousLesDossiers() {
  const feuille = feuilleSuivi_();
  const dernier = feuille.getLastRow();
  let faits = 0, erreurs = 0;
  for (let n = 2; n <= dernier; n++) {
    const ligne = lireLigneSuivi_(feuille, n);
    if (!ligne.id) continue;
    try {
      if (etiquetterDossier_(ligne, ligne['Sélection'])) erreurs++; else faits++;
    } catch (err) { erreurs++; }
  }
  SpreadsheetApp.getActive().toast(faits + ' dossier(s) à jour, ' + erreurs + ' introuvable(s).', 'Portail', 10);
}


// =====================================================================
// 11. DOSSIER FINAL : un participant a sa propre ligne dans Suivi
// Plus aucun lien avec la candidature : même email ou même nom de projet ne sont pas exigés.
// La ligne porte la référence d'inscription du dossier final ; l'accusé « dossier final reçu » part automatiquement.
// =====================================================================
function ajouterSuiviParticipant_(p, preparerEmailRecu) {
  const id = String(p.id || '');
  const existant = id ? trouverSuivi_(id) : null;
  if (!id) return;
  if (existant) { if (p.lie) marquerDossierFinalRecu_(existant, p.dossier, preparerEmailRecu, p.parEquipe); return; }   // déjà là : renvoi après une coupure, ou dossier relié à sa candidature : on ne double rien
  const feuille = feuilleSuivi_();
  const pole = lirePole_(p.categorie);
  const payant = String(pole.payant || '').toUpperCase() === 'OUI';
  const valeurs = { 'id': id, 'Pôle': p.categorie, 'Projet': p.projet, 'Formule': 'Individuel', 'Prénom': p.prenom, 'Nom': p.nom, 'Email': p.email,
    'Notes': 'Dossier final : ' + (p.dossier || ''), 'Sélection': 'Accepté', 'Dossier final': 'Reçu', 'Paiement': payant ? 'À vérifier' : 'Non concerné', 'Confirmation': 'En attente' };
  const ligne = SUIVI_HEADERS.map(function (nom) { return nom === COL_ENVOYER ? false : (valeurs[nom] === undefined ? '' : valeurs[nom]); });
  const numero = premiereLigneLibreSuivi_(feuille);
  feuille.getRange(numero, 1, 1, ligne.length).setValues([ligne]);
  if (preparerEmailRecu) {
    // « Nous avons bien reçu ton dossier final » est automatique, comme l'accusé de réception d'une candidature : il part sans validation.
    const prepare = preparerEmail_('final_recu', lireLigneSuivi_(feuille, numero), false);
    if (prepare.ligneJournal && prepare.statut === 'À envoyer' && !p.parEquipe) envoyerLigneJournal_(prepare.ligneJournal);   // rempli par l'équipe : l'email reste « à envoyer », c'est elle qui décide
  }
}

// =====================================================================
// 12. UNE COLONNE PAR QUESTION dans l'onglet Candidatures
// Après les colonnes fixes, chaque question du formulaire a sa propre colonne
// (créée automatiquement, avec la question comme titre). On peut donc filtrer
// et trier. La colonne « Réponses » reste comme version texte de secours.
// Limite : 120 colonnes de questions, pour qu'un envoi anormal ne fasse pas exploser le Sheet.
// =====================================================================
const MAX_COLONNES_REPONSES = 120;
// Ces réponses ont déjà leur colonne fixe (Projet, Prénom, Nom, Email, Téléphone, Déjà participé).
const CLES_DEJA_EN_COLONNE = ['name', 'first_name', 'last_name', 'email', 'phone', 'past', 'past_years'];

function ecrireColonnesReponses_(onglet, reponses) {
  const base = CANDIDATURES_HEADERS.length;
  const ligne = onglet.getLastRow();
  const largeur = Math.max(onglet.getLastColumn(), base);
  const extra = onglet.getRange(1, 1, 1, largeur).getValues()[0].slice(base).map(String);
  let nouveaux = false;
  reponses.forEach(function (a) {
    if (!a.label || CLES_DEJA_EN_COLONNE.indexOf(a.k) >= 0 || extra.indexOf(a.label) >= 0 || extra.length >= MAX_COLONNES_REPONSES) return;
    extra.push(a.label);
    nouveaux = true;
  });
  if (!extra.length) return;
  if (nouveaux) {
    const entetes = onglet.getRange(1, base + 1, 1, extra.length);
    entetes.setValues([extra]);
    try { onglet.getRange(1, base).copyTo(entetes, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false); } catch (err) { entetes.setFontWeight('bold'); }
    try { entetes.setWrap(true); } catch (err2) { /* mise en forme facultative */ }
  }
  const valeurs = extra.map(function (libelle) {
    const a = reponses.filter(function (x) { return x.label === libelle; })[0];
    return a ? safeCell_(a.value) : '';
  });
  onglet.getRange(ligne, base + 1, 1, extra.length).setValues([valeurs]);
}


// =====================================================================
// 13. BÉNÉVOLES : une ligne dans Suivi et l'email « merci pour ta candidature » dès l'envoi
// =====================================================================
function ajouterSuiviBenevole_(ligne, urlDossier) {
  const id = String(ligne.submission_id || '');
  if (!id || trouverSuivi_(id)) return;   // déjà là : renvoi après une coupure, on ne double rien
  ajouterSuivi_({ id: id, pole: POLE_BENEVOLE, projet: ligne.name, formule: 'Individuel', prenom: ligne.first_name, nom: ligne.last_name, email: ligne.email, tel: ligne.phone, notes: urlDossier || '' }, true);
}


// =====================================================================
// 14. RÉCAP DU MATIN pour chaque référente
// Un seul email par jour et par pôle, seulement s'il y a des candidatures nouvelles.
// En mode TEST il part vers email_test, jamais vers les référentes.
// =====================================================================
function dateCellule_(v) {
  if (!v) return null;
  if (typeof v.getTime === 'function') return v;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) : null;
}

function installerDeclencheurRecap_() {
  const existe = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'envoyerRecapReferentes'; });
  if (existe) return;
  // Ordre et orthographe de l'API Google : atHour, puis everyDays, puis inTimezone (z minuscule).
  ScriptApp.newTrigger('envoyerRecapReferentes').timeBased().atHour(8).everyDays(1).inTimezone('Europe/Paris').create();
}

function envoyerRecapReferentes() {
  // Une seule alarme pour toutes les éditions ouvertes : chacune a ses référentes et son Sheet.
  const faits = [];
  editionsLire_().filter(function (x) { return x.statut === 'ouverte'; }).forEach(function (ed) {
    choisirEdition_(ed.id);
    try { faits.push(recapReferentes_(false)); } catch (err) { Logger.log('Récap ' + ed.id + ' : ' + err.message); }
  });
  return faits[0] || { envoyes: 0 };
}

function envoyerRecapDernieres24h() {
  const r = recapReferentes_(true);
  SpreadsheetApp.getUi().alert(r.envoyes ? r.envoyes + ' email(s) récap envoyé(s) (mode ' + r.mode + ').' : 'Aucun récap à envoyer : ' + (r.raison || 'pas de nouvelle candidature') + '.');
}

function recapReferentes_(manuel) {
  if (!optionActive_('recap')) return { envoyes: 0, raison: 'le récap quotidien n’est pas activé pour ce Portail (option premium)' };
  const reglages = lireReglages_();
  const mode = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST';
  if (!manuel && String(reglages.recap_actif || 'OUI').trim().toUpperCase() === 'NON') return { envoyes: 0, mode: mode, raison: 'récap désactivé' };
  const props = PropertiesService.getScriptProperties();
  const maintenant = new Date();
  const dernier = props.getProperty(cleProp_('recap_dernier'));
  const depuis = (!manuel && dernier) ? new Date(Number(dernier)) : new Date(maintenant.getTime() - 24 * 3600 * 1000);
  const cand = classeur_().getSheetByName(P_TABS.CANDIDATURES);
  const parPole = {};
  if (cand && cand.getLastRow() >= 2) {
    const H = CANDIDATURES_HEADERS;
    cand.getRange(2, 1, cand.getLastRow() - 1, H.length).getValues().forEach(function (v) {
      const quand = dateCellule_(v[H.indexOf('Date')]);
      if (!quand || quand <= depuis || quand > maintenant || !v[H.indexOf('id')]) return;
      const pole = String(v[H.indexOf('Pôle')]);
      (parPole[pole] = parPole[pole] || []).push({ projet: v[H.indexOf('Projet')], formule: v[H.indexOf('Formule')], prenom: v[H.indexOf('Prénom')], nom: v[H.indexOf('Nom')] });
    });
  }
  const poles = lirePolesTous_();
  let envoyes = 0;
  Object.keys(parPole).forEach(function (nomPole) {
    const p = poles[normaliserNom_(nomPole)] || {};
    const destinataires = String(p.email_referent || '').split(/[,;]/).map(function (s) { return s.trim(); }).filter(Boolean);
    const fiche = { id: '', 'Projet': 'Récap ' + nomPole, 'Email': destinataires.join(', ') };
    if (!destinataires.length) { journal_(fiche, 'recap', 'Ignoré', "Aucune adresse dans « Email référent » du pôle " + nomPole + '.'); return; }
    const email = construireRecap_(nomPole, parPole[nomPole], p.referent, reglages, manuel);
    const vers = mode === 'REEL' ? destinataires.join(',') : (reglages.email_test || Session.getEffectiveUser().getEmail());
    if (MailApp.getRemainingDailyQuota() < destinataires.length) { journal_(fiche, 'recap', 'Erreur', 'Limite quotidienne Google atteinte.'); return; }
    try {
      envoyerMail_({ to: vers, subject: (mode === 'REEL' ? '' : '[TEST pour ' + destinataires.join(', ') + '] ') + email.objet, body: email.texte, htmlBody: email.html, name: reglages.nom_expediteur || FESTIVAL });
      journal_(fiche, 'recap', 'Envoyé', mode === 'REEL' ? '' : 'Mode TEST');
      envoyes++;
    } catch (err) { journal_(fiche, 'recap', 'Erreur', String(err && err.message ? err.message : err)); }
  });
  if (!manuel) props.setProperty(cleProp_('recap_dernier'), String(maintenant.getTime()));
  return { envoyes: envoyes, mode: mode, raison: Object.keys(parPole).length ? '' : 'pas de nouvelle candidature' };
}

function construireRecap_(pole, liste, referent, reglages, manuel) {
  const prenom = String(referent || '').trim().split(/\s+/)[0];
  const n = liste.length;
  const lignes = liste.map(function (c) {
    return '✨ ' + c.projet + (c.formule === 'Duo' ? ' (duo)' : '') + ' · ' + c.prenom + ' ' + c.nom;
  }).join('\n');
  const lien = String(reglages.lien_portail || '').trim();
  const texte = 'Bonjour' + (prenom ? ' ' + prenom : '') + ' ☀️\n\n' +
    'Voici ' + (n > 1 ? 'les nouvelles candidatures reçues' : 'la nouvelle candidature reçue') + (manuel ? ' ces dernières 24 heures' : ' depuis hier matin') + ' pour le pôle ' + pole + ' :\n\n' +
    lignes + '\n\n' +
    '📋 ' + (n > 1 ? 'Elles t\'attendent' : 'Elle t\'attend') + ' dans le Portail Festival : tu peux ' + (n > 1 ? 'les lire' : 'la lire') + ', changer son statut et répondre en un clic.\n\n' +
    (lien ? '👉 Ouvrir le Portail Festival : ' + lien + '\n\n' : '') +
    'Belle journée 🌸\nL\'équipe du ' + (reglages.edition || FESTIVAL) + ' 🌈\n\n' +
    'Tu reçois ce message seulement quand il y a du nouveau.';
  let html = versHtml_(texte, true);
  if (lien && /^https:\/\//.test(lien)) {
    // Dans l'email HTML, le lien devient un bouton (style en ligne : les messageries ignorent les feuilles de style).
    const bouton = '<a href="' + lien.replace(/"/g, '%22') + '" style="display:inline-block;padding:13px 28px;border-radius:999px;background:#B5207F;color:#ffffff;font-weight:700;text-decoration:none;font-size:16px">Ouvrir le Portail Festival</a>';
    html = html.replace(/👉 Ouvrir le Portail Festival : <a [^>]*>[^<]*<\/a>/, bouton);
  }
  return { objet: '✨ ' + n + ' nouvelle' + (n > 1 ? 's' : '') + ' candidature' + (n > 1 ? 's' : '') + ' pour le pôle ' + pole, texte: texte, html: html };
}


// Enlève des textes déjà présents dans l'onglet « Textes emails » les anciennes lignes
// « saisis exactement le même email et le même nom de projet », sans toucher au reste des modifications de l'équipe.
function nettoyerTextesContrainte_(feuille) {
  if (!feuille || feuille.getLastRow() < 2) return 0;
  const motif = /\n?Pour que nous retrouvions ta candidature, saisis exactement :\nEmail : \*\*\{email\}\*\*\nNom du projet : \*\*\{projet\}\*\*/;
  let modifies = 0;
  const valeurs = feuille.getRange(2, 1, feuille.getLastRow() - 1, 3).getValues();
  valeurs.forEach(function (l, i) {
    const corps = String(l[2] || '');
    if (motif.test(corps)) { feuille.getRange(i + 2, 3).setValue(corps.replace(motif, '')); modifies++; }
  });
  return modifies;
}


// =====================================================================
// 15. PROFILS DE DÉMONSTRATION
// Des profils fictifs, propres et COMPLETS dans chaque catégorie, pour montrer et tester le Portail.
// Tout est marqué « demo- » : le menu « Supprimer les profils de démonstration » retire tout, d'un clic.
// Les adresses finissent par @example.org (adresse réservée aux exemples) : aucun email ne part vers elles.
// La création se fait par séries : Google coupe un script après 6 minutes, donc on s'arrête avant, puis la suite reprend toute seule.
// =====================================================================
const DEMO_PREFIXE = 'demo-';
const DEMO_BUDGET_MS = 230000;
const DEMO_IMAGES = {"artiste": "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", "atelier": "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", "bienetre": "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", "artisan": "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", "antre": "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", "miam": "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", "autre": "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", "portrait": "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"};
const DEMO_DATA = {"participants": [{"cle": "artiste", "tab": "Artistes", "categorie": "Artiste", "nom": "Les Voix du Soleil", "prenom": "Léa", "famille": "Roux", "typeArtiste": "Cercle de chants", "titrePro": "", "sous": "Des chants qui ouvrent le coeur", "snippet": "Un cercle de chants du monde et de polyphonies, où le public est invité à respirer et à chanter ensemble.", "postTitle": "Les Voix du Soleil, cercle de chants du monde", "long": "Les Voix du Soleil réunissent deux voix et une guitare autour de chants venus de plusieurs continents. Chaque rencontre commence par quelques respirations, puis le cercle se forme et les mélodies s'invitent une à une.\n\nPersonne n'a besoin de savoir chanter : on apprend les refrains en les écoutant, et chacun repart avec une chanson en tête et le cœur plus léger.", "bio": "Les Voix du Soleil réunissent deux voix et une guitare autour de chants venus de plusieurs continents.", "membres": [["Léa Roux", "Chant et direction du cercle. Elle anime des cercles de chants depuis dix ans."], ["Tom Petit", "Guitare et percussions douces. Il accompagne le groupe depuis sa création."]], "slug": "les-voix-du-soleil", "liens": {"instagram": "https://example.org/instagram/les-voix-du-soleil", "facebook": "https://example.org/facebook/les-voix-du-soleil", "website": "https://example.org/les-voix-du-soleil", "other": "https://example.org/ecouter/les-voix-du-soleil", "video": "https://example.org/video/les-voix-du-soleil"}, "seoTitle": "Les Voix du Soleil, cercle de chants du monde", "alt": "Les Voix du Soleil en cercle pendant un chant", "tech": {"duration": "60 minutes", "people": "2", "sound": "2 micros, 1 entrée jack"}, "besoins": "Un tabouret et une table basse sur scène.", "statuts": {"Dossier final": "Validé", "Paiement": "Non concerné", "Confirmation": "Confirmé"}, "payant": false}, {"cle": "atelier", "tab": "Ateliers", "categorie": "Atelier", "nom": "Atelier Respiration Consciente", "prenom": "Marie", "famille": "Lambert", "typeArtiste": "", "titrePro": "Praticienne en respiration consciente", "sous": "Le souffle comme un voyage intérieur", "snippet": "Un atelier pratique pour apprendre à respirer plus lentement, à relâcher les tensions et à retrouver du calme.", "postTitle": "Atelier Respiration Consciente avec Marie Lambert", "long": "Cet atelier invite à découvrir la respiration consciente à travers des exercices simples, accessibles à toutes et à tous. On apprend à ralentir le souffle, à relâcher les épaules et à retrouver un peu de calme intérieur.\n\nChaque séance se termine par un temps de relaxation en musique douce. Il n'y a rien à réussir : il suffit d'être là, à son rythme, et de se laisser porter.", "bio": "Marie accompagne depuis dix ans des groupes dans la découverte de la respiration consciente.", "membres": [["Marie Lambert", "Animation de l'atelier, formée à la respiration consciente depuis dix ans."], ["Sam Duval", "Accompagnement du groupe et musique douce pendant la relaxation."]], "slug": "atelier-respiration-consciente", "liens": {"instagram": "https://example.org/instagram/atelier-respiration-consciente", "facebook": "https://example.org/facebook/atelier-respiration-consciente", "website": "https://example.org/atelier-respiration-consciente", "other": "https://example.org/ecouter/atelier-respiration-consciente", "video": "https://example.org/video/atelier-respiration-consciente"}, "seoTitle": "Atelier Respiration Consciente avec Marie Lambert", "alt": "Marie Lambert animant un atelier de respiration", "tech": {"workshop_duration": "90", "workshop_capacity": "20", "workshop_audio": "Micro", "workshop_electricity": "Une enceinte bluetooth", "workshop_kw": "0.3"}, "besoins": "Des tapis de sol pour 20 personnes si possible.", "statuts": {"Dossier final": "Reçu", "Paiement": "Non concerné", "Confirmation": "En attente"}, "payant": false}, {"cle": "bienetre", "tab": "Bien-être", "categorie": "Bien-être", "nom": "Massage Sonore de la Lune", "prenom": "Hugo", "famille": "Martin", "typeArtiste": "", "titrePro": "Praticien en massage sonore", "sous": "Se laisser bercer par les vibrations", "snippet": "Des séances de massage sonore avec bols chantants pour se détendre en profondeur et apaiser l'esprit.", "postTitle": "Massage Sonore de la Lune avec Hugo Martin", "long": "Le massage sonore utilise des bols chantants et des gongs posés près du corps pour procurer une détente profonde. Les vibrations douces apaisent le mental et aident à relâcher les tensions accumulées.\n\nLes séances durent vingt minutes, allongé·e sur un tapis, dans un espace calme à l'écart des scènes. Aucune expérience n'est nécessaire : il suffit de fermer les yeux et d'écouter.", "bio": "Hugo propose des séances de massage sonore depuis cinq ans, en cabinet et en festival.", "membres": [], "slug": "massage-sonore-de-la-lune", "liens": {"instagram": "https://example.org/instagram/massage-sonore-de-la-lune", "facebook": "https://example.org/facebook/massage-sonore-de-la-lune", "website": "https://example.org/massage-sonore-de-la-lune", "other": "https://example.org/ecouter/massage-sonore-de-la-lune", "video": "https://example.org/video/massage-sonore-de-la-lune"}, "seoTitle": "Massage Sonore de la Lune avec Hugo Martin", "alt": "Bols chantants posés sur un tapis", "tech": {"stand_width": "3", "stand_depth": "3", "stand_electricity": "Une lampe douce", "stand_kw": "0.2"}, "besoins": "Un emplacement au calme, loin des scènes.", "statuts": {"Dossier final": "À compléter", "Paiement": "À vérifier", "Confirmation": "En attente"}, "payant": true}, {"cle": "artisan", "tab": "Artisanat", "categorie": "Artisan", "nom": "Studio Lune", "prenom": "Ana", "famille": "Roche", "typeArtiste": "", "titrePro": "Créatrice de bijoux en argent", "sous": "Des bijoux qui gardent la lumière de la lune", "snippet": "Des bijoux en argent faits main, inspirés par la nature et la lune, créés un par un dans mon atelier.", "postTitle": "Studio Lune, bijoux en argent faits main", "long": "Studio Lune crée des bijoux en argent faits main, inspirés par la nature et par les phases de la lune. Chaque pièce est dessinée, façonnée et polie une par une dans mon atelier, avec des pierres de récupération et beaucoup de patience.\n\nSur le stand, vous pourrez toucher, essayer et choisir un bijou qui vous ressemble. Je grave volontiers un petit mot ou une date à l'intérieur d'un anneau, pour en faire un cadeau unique.", "bio": "Ana crée des bijoux en argent depuis dix ans, avec des pierres de récupération et beaucoup de patience.", "membres": [], "slug": "studio-lune", "liens": {"instagram": "https://example.org/instagram/studio-lune", "facebook": "https://example.org/facebook/studio-lune", "website": "https://example.org/studio-lune", "other": "https://example.org/ecouter/studio-lune", "video": "https://example.org/video/studio-lune"}, "seoTitle": "Studio Lune, bijoux en argent faits main", "alt": "Bijoux en argent posés sur un tissu clair", "tech": {"stand_width": "3", "stand_depth": "2", "stand_electricity": "Une lampe", "stand_kw": "0.1"}, "besoins": "Un emplacement avec un peu d'ombre.", "statuts": {"Dossier final": "Reçu", "Paiement": "Vérifié", "Confirmation": "En attente"}, "payant": true}, {"cle": "antre", "tab": "Antre deux mondes", "categorie": "L'Antre deux mondes", "nom": "Le Cercle des Contes", "prenom": "Sofia", "famille": "Bernard", "typeArtiste": "", "titrePro": "Conteuse et musicien", "sous": "Des histoires pour traverser la nuit", "snippet": "Un cercle de contes et de musique pour voyager entre rêve et réalité, à la lueur des bougies.", "postTitle": "Le Cercle des Contes, veillée de récits et de harpe", "long": "Le Cercle des Contes est un moment de récits et de musique à la lueur des bougies. Sofia raconte, Elias accompagne à la harpe, et l'histoire se tisse entre le rêve et la réalité.\n\nLe public s'installe sur des coussins, au plus près des conteurs. Les histoires sont adaptées à tous les âges, et chacun est invité à partager un souvenir ou un mot à la fin de la veillée.", "bio": "Sofia raconte, Elias accompagne à la harpe : leurs histoires se partagent comme on partage une soupe chaude.", "membres": [["Sofia Bernard", "Conteuse. Elle raconte des histoires du monde entier depuis quinze ans."], ["Elias Noël", "Harpiste. Il accompagne les récits de mélodies improvisées."]], "slug": "le-cercle-des-contes", "liens": {"instagram": "https://example.org/instagram/le-cercle-des-contes", "facebook": "https://example.org/facebook/le-cercle-des-contes", "website": "https://example.org/le-cercle-des-contes", "other": "https://example.org/ecouter/le-cercle-des-contes", "video": "https://example.org/video/le-cercle-des-contes"}, "seoTitle": "Le Cercle des Contes, veillée de récits et de harpe", "alt": "Une conteuse et un harpiste à la lueur des bougies", "tech": {"stand_width": "4", "stand_depth": "4", "stand_electricity": "Des bougies LED et une lampe", "stand_kw": "0.1"}, "besoins": "Une pièce sombre et calme pour une trentaine de personnes.", "statuts": {"Dossier final": "Validé", "Paiement": "Non concerné", "Confirmation": "Confirmé"}, "payant": true}, {"cle": "miam", "tab": "Miam Miam", "categorie": "Stand / Miam Miam", "nom": "Cuisine du Soleil", "prenom": "Camille", "famille": "Durand", "typeArtiste": "", "titrePro": "Cuisine végétale de saison", "sous": "Le goût du jardin dans votre assiette", "snippet": "Une cuisine végétale, simple et généreuse, préparée avec des produits locaux et de saison.", "postTitle": "Cuisine du Soleil, cuisine végétale de saison", "long": "La Cuisine du Soleil prépare une cuisine végétale, simple et généreuse, avec des légumes de saison achetés à de petits producteurs voisins. Les plats changent selon les récoltes et se mangent aussi bien assis que sur le pouce.\n\nTout est fait sur place, avec des produits locaux, des contenants réutilisables et un tri attentif des déchets. Il y a toujours une option vegan et une option sans gluten.", "bio": "Camille cuisine végétal depuis toujours, avec des légumes de petits producteurs voisins.", "membres": [], "slug": "cuisine-du-soleil", "liens": {"instagram": "https://example.org/instagram/cuisine-du-soleil", "facebook": "https://example.org/facebook/cuisine-du-soleil", "website": "https://example.org/cuisine-du-soleil", "other": "https://example.org/ecouter/cuisine-du-soleil", "video": "https://example.org/video/cuisine-du-soleil"}, "seoTitle": "Cuisine du Soleil, cuisine végétale de saison", "alt": "Un stand de cuisine végétale avec des légumes colorés", "tech": {"stand_width": "3", "stand_depth": "3", "stand_electricity": "Plaque à induction et mixeur", "stand_kw": "3"}, "besoins": "Un point d'eau à proximité et un branchement de 3 kW.", "statuts": {"Dossier final": "Reçu", "Paiement": "À vérifier", "Confirmation": "En attente"}, "payant": true}, {"cle": "autre", "tab": "Autres", "categorie": "Autre", "nom": "Jardin des Graines", "prenom": "Paul", "famille": "Girard", "typeArtiste": "", "titrePro": "Association de partage de semences", "sous": "Semer aujourd'hui, partager demain", "snippet": "Une association qui échange des graines anciennes et apprend à les semer, en famille ou entre amis.", "postTitle": "Jardin des Graines, partage de semences paysannes", "long": "Le Jardin des Graines est une association qui échange des semences paysannes et apprend à les semer. Sur notre stand, on peut repartir avec des sachets de graines anciennes, des conseils de culture et l'envie de planter.\n\nNous proposons aussi un petit atelier de semis pour les enfants : chacun repart avec un pot de terre et une graine à faire pousser chez soi.", "bio": "Le Jardin des Graines rassemble des jardiniers amateurs autour du partage de semences paysannes.", "membres": [], "slug": "jardin-des-graines", "liens": {"instagram": "https://example.org/instagram/jardin-des-graines", "facebook": "https://example.org/facebook/jardin-des-graines", "website": "https://example.org/jardin-des-graines", "other": "https://example.org/ecouter/jardin-des-graines", "video": "https://example.org/video/jardin-des-graines"}, "seoTitle": "Jardin des Graines, partage de semences paysannes", "alt": "Des sachets de graines anciennes sur une table", "tech": {"stand_width": "3", "stand_depth": "2", "stand_electricity": "Aucune", "stand_kw": "0"}, "besoins": "Une table et deux chaises.", "statuts": {"Dossier final": "Reçu", "Paiement": "Non concerné", "Confirmation": "En attente"}, "payant": false}], "candidatures": [{"cle": "artiste", "pole": "Artiste", "nom": "Trio Aurore", "prenom": "Inès", "famille": "Moreau", "formule": "Individuel", "selection": "Accepté", "passe": "Oui, 2025", "reponses": [["Ton activité en une phrase", "Un trio de chants du monde et de violoncelle, pour chanter ensemble"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/trio-aurore et https://example.org/instagram/trio-aurore"], ["Type de proposition", "Cercle de chants"], ["Les personnes du groupe (une ligne par personne : prénom, nom, rôle)", "Inès Moreau, chant et direction\nPaul Aubert, violoncelle\nNora Blanc, voix et percussions"], ["Durée proposée (en minutes)", "75"], ["Instruments utilisés", "Violoncelle, harmonium, petites percussions"], ["Micros et appareils à brancher", "3 micros, 1 entrée jack pour l'harmonium"], ["As-tu une fiche technique ?", "Oui"], ["Lien vidéo ou audio", "https://example.org/trio-aurore/video"], ["Autres besoins ou contraintes à signaler ?", "Une petite scène stable et un éclairage doux."]], "requis": ["Ton activité en une phrase", "Type de proposition", "Les personnes du groupe (une ligne par personne : prénom, nom, rôle)", "Durée proposée (en minutes)", "Instruments utilisés", "Micros et appareils à brancher", "As-tu une fiche technique ?", "Lien vidéo ou audio"]}, {"cle": "atelier", "pole": "Atelier", "nom": "Yoga du Coeur", "prenom": "Nina", "famille": "Faure", "formule": "Individuel", "selection": "À étudier", "passe": "Non", "reponses": [["Ton activité en une phrase", "Des séances de yoga doux en plein air, pour tous les niveaux"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/yoga-du-coeur"], ["Titre de l’atelier", "Yoga doux du matin"], ["Que vont vivre ou faire les participants ?", "Une séance de yoga doux en plein air : étirements lents, respiration et relaxation finale. Aucun niveau n'est requis, chacun va à son rythme."], ["Les animateurs (une ligne par personne : prénom, nom, rôle)", "Nina Faure, professeure de yoga\nLucas Fabre, assistant et musique douce"], ["Durée (en minutes)", "75"], ["Nombre maximum de participant·es", "25"], ["Public visé et prérequis", "Tous publics, aucun prérequis"], ["Besoin d’un micro ou d’une enceinte fournie par le festival ?", "Micro"], ["As-tu besoin d’électricité ?", "Oui"], ["Quels appareils, et leur puissance en watts si tu la connais ?", "Une enceinte bluetooth (30 W) et un micro sans fil (10 W)"], ["Puissance électrique totale nécessaire (en kW)", "0.1"], ["Autres besoins ou contraintes à signaler ?", "Un espace à l'ombre si possible."], ["Ton numéro de SIRET", "12345678900012"]], "requis": ["Ton activité en une phrase", "Titre de l’atelier", "Que vont vivre ou faire les participants ?", "Les animateurs (une ligne par personne : prénom, nom, rôle)", "Durée (en minutes)", "Nombre maximum de participant·es", "Public visé et prérequis", "Besoin d’un micro ou d’une enceinte fournie par le festival ?", "As-tu besoin d’électricité ?", "Quels appareils, et leur puissance en watts si tu la connais ?", "Ton numéro de SIRET"]}, {"cle": "bienetre", "pole": "Bien-être", "nom": "Tisanes du Matin", "prenom": "Louise", "famille": "Chevalier", "formule": "Individuel", "selection": "Liste d'attente", "passe": "Non", "reponses": [["Ton activité en une phrase", "Des mélanges de tisanes bio faits maison, à déguster sur place"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/tisanes-du-matin"], ["Pratiques ou prestations proposées", "Dégustation de tisanes bio, conseils d'infusion et mélanges sur mesure"], ["Déroulement d’une séance et durée (en minutes)", "Une dégustation guidée de 20 minutes, avec des conseils personnalisés pour chaque personne"], ["Séances individuelles ou collectives ?", "Collectives"], ["Nombre de personnes par séance collective", "8"], ["Expérience ou formation dans cette pratique", "Herboriste de formation, dix ans de pratique sur les marchés et en festival"], ["Tarifs prévus pour les festivaliers", "Dégustation gratuite, sachets de tisane de 5 à 8 euros"], ["Praticiens présents : nombre, noms et pratiques", "2 personnes : Louise Chevalier, herboriste, et Agathe Noël, assistante"], ["Largeur nécessaire, tente comprise (en mètres)", "3"], ["Profondeur nécessaire, tente comprise (en mètres)", "2"], ["As-tu besoin d’électricité ?", "Oui"], ["Quels appareils, et leur puissance en watts si tu la connais ?", "Une bouilloire (2 000 W)"], ["Puissance électrique totale nécessaire (en kW)", "2"], ["Autres besoins ou contraintes à signaler ?", "Un point d'eau si possible."], ["Ton numéro de SIRET", "12345678900012"]], "requis": ["Ton activité en une phrase", "Pratiques ou prestations proposées", "Déroulement d’une séance et durée (en minutes)", "Séances individuelles ou collectives ?", "Nombre de personnes par séance collective", "Praticiens présents : nombre, noms et pratiques", "Largeur nécessaire, tente comprise (en mètres)", "Profondeur nécessaire, tente comprise (en mètres)", "As-tu besoin d’électricité ?", "Quels appareils, et leur puissance en watts si tu la connais ?", "Ton numéro de SIRET"]}, {"cle": "artisan", "pole": "Artisan", "nom": "Bois Doux", "prenom": "Éva", "famille": "Roy", "formule": "Duo", "selection": "Accepté", "passe": "Non", "reponses": [["Ton activité en une phrase", "Des objets en bois tourné faits main : bols, cuillères, jouets"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/bois-doux"], ["Que proposes-tu précisément à la vente sur ton stand ?", "Cuillères, bols et planches en bois tourné, jouets en bois pour les enfants"], ["Ces produits sont…", "Conçus par moi, Fabriqués par moi"], ["Ta démarche de conception et de fabrication", "Tout est tourné et poncé à la main dans notre atelier, avec du bois local non traité et de l'huile alimentaire."], ["Combien de personnes seront sur le stand ?", "Duo (2 personnes)"], ["Exposant 1 : nom", "Éva Roy"], ["Exposant 2 : nom", "Théo Roy"], ["Largeur nécessaire, tente comprise (en mètres)", "3"], ["Profondeur nécessaire, tente comprise (en mètres)", "2"], ["As-tu besoin d’électricité ?", "Oui"], ["Quels appareils, et leur puissance en watts si tu la connais ?", "Un petit tour à bois pour la démonstration (500 W)"], ["Puissance électrique totale nécessaire (en kW)", "0.5"], ["Autres besoins ou contraintes à signaler ?", "Une table de plus pour la démonstration si possible."], ["Ton numéro de SIRET", "12345678900012"]], "requis": ["Ton activité en une phrase", "Que proposes-tu précisément à la vente sur ton stand ?", "Ces produits sont…", "Combien de personnes seront sur le stand ?", "Exposant 1 : nom", "Exposant 2 : nom", "Largeur nécessaire, tente comprise (en mètres)", "Profondeur nécessaire, tente comprise (en mètres)", "As-tu besoin d’électricité ?", "Quels appareils, et leur puissance en watts si tu la connais ?", "Ton numéro de SIRET"]}, {"cle": "antre", "pole": "L'Antre deux mondes", "nom": "Lanternes de Nuit", "prenom": "Yanis", "famille": "Colin", "formule": "Individuel", "selection": "Refusé", "passe": "Non", "reponses": [["Ton activité en une phrase", "Un spectacle de lanternes et de marionnettes d'ombres"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/lanternes-de-nuit"], ["Quelle activité proposes-tu ?", "Spectacle de lanternes et de marionnettes d'ombres"], ["Comment se déroule ton activité ?", "Le public entre dans une salle sombre. Le spectacle dure 30 minutes, puis chacun peut essayer les marionnettes."], ["Intervenants : nombre, noms et rôles", "2 personnes : Yanis Colin, marionnettiste, et Lila Colin, lumières"], ["Accès à ton activité", "Places limitées, avec inscription"], ["Nombre de places par séance", "20"], ["Surface et configuration souhaitées (en mètres)", "4 mètres sur 4, dans une salle sombre"], ["As-tu besoin d’électricité ?", "Oui"], ["Quels appareils, et leur puissance en watts si tu la connais ?", "Quatre lampes LED (80 W au total)"], ["Puissance électrique totale nécessaire (en kW)", "0.1"], ["Autres besoins ou contraintes à signaler ?", "Une salle qui peut être entièrement occultée."], ["Ton numéro de SIRET", "12345678900012"]], "requis": ["Ton activité en une phrase", "Quelle activité proposes-tu ?", "Comment se déroule ton activité ?", "Intervenants : nombre, noms et rôles", "Accès à ton activité", "Nombre de places par séance", "Surface et configuration souhaitées (en mètres)", "As-tu besoin d’électricité ?", "Quels appareils, et leur puissance en watts si tu la connais ?", "Ton numéro de SIRET"]}, {"cle": "miam", "pole": "Stand / Miam Miam", "nom": "Crêpes du Marché", "prenom": "Rose", "famille": "Lemaire", "formule": "Individuel", "selection": "À étudier", "passe": "Non", "reponses": [["Ton activité en une phrase", "Des crêpes sucrées et salées, au sarrasin et au blé"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/crepes-du-marche"], ["Nom de l’activité et ce que tu proposes à manger ou à boire", "Crêperie : crêpes sucrées et salées, boissons chaudes"], ["Menus, produits et prix envisagés", "Crêpe au sucre 3 euros, crêpe complète 7 euros, crêpe au chocolat 4 euros, thé et chocolat chaud 2 euros"], ["Options alimentaires", "Végétarien, Sans gluten"], ["Installation", "Stand"], ["Emprise totale, véhicule et espace de travail compris (en mètres)", "3 mètres sur 2"], ["Nombre de personnes dans l’équipe", "2"], ["As-tu besoin d’électricité ?", "Oui"], ["Quels appareils, et leur puissance en watts si tu la connais ?", "Deux crêpières (3 000 W chacune)"], ["Puissance électrique totale nécessaire (en kW)", "6"], ["As-tu besoin d’un accès à l’eau ?", "Oui"], ["Précise ton besoin en eau", "Un point d'eau potable à proximité pour la pâte et le nettoyage"], ["Utilises-tu du gaz ?", "Non"], ["Besoins pour le froid, les eaux usées et les déchets", "Une glacière, tri des déchets sur place et reprise des déchets chaque soir"], ["Autres besoins ou contraintes à signaler ?", "Une table de service supplémentaire."], ["Ton numéro de SIRET", "12345678900012"]], "requis": ["Ton activité en une phrase", "Nom de l’activité et ce que tu proposes à manger ou à boire", "Menus, produits et prix envisagés", "Options alimentaires", "Installation", "Emprise totale, véhicule et espace de travail compris (en mètres)", "Nombre de personnes dans l’équipe", "As-tu besoin d’électricité ?", "Quels appareils, et leur puissance en watts si tu la connais ?", "As-tu besoin d’un accès à l’eau ?", "Précise ton besoin en eau", "Utilises-tu du gaz ?", "Besoins pour le froid, les eaux usées et les déchets", "Ton numéro de SIRET"]}, {"cle": "autre", "pole": "Autre", "nom": "Atelier des Cerfs-volants", "prenom": "Jules", "famille": "Perrin", "formule": "Individuel", "selection": "Accepté", "passe": "Non", "reponses": [["Ton activité en une phrase", "Construire et faire voler des cerfs-volants en famille"], ["Liens pour découvrir ton travail (site, réseaux, vidéo)", "https://example.org/cerfs-volants"], ["Dis-nous ce que tu proposes et ce dont tu as besoin", "Atelier de construction et de vol de cerfs-volants pour les familles. Besoin : un espace dégagé d'environ 10 mètres sur 10, quelques tables, pas d'électricité."], ["Autres besoins ou contraintes à signaler ?", "Un espace ouvert, sans arbres autour."], ["Ton numéro de SIRET", "12345678900012"]], "requis": ["Ton activité en une phrase", "Dis-nous ce que tu proposes et ce dont tu as besoin", "Ton numéro de SIRET"]}], "benevoles": [{"cle": "01", "prenom": "Clara", "famille": "Dupuis", "e1": "ACCUEIL + Gardien·nes du temps le dimanche", "e2": "CATERING", "selection": "Accepté", "texte": "J'ai déjà aidé à l'accueil d'un festival de quartier et j'adore rencontrer les gens. Je suis ponctuelle et souriante, et je peux aussi aider en cuisine si besoin."}, {"cle": "02", "prenom": "Mathis", "famille": "Garnier", "e1": "INSTALLATION/DÉSINSTALLATION", "e2": "PARKING/CAMPING", "selection": "À étudier", "texte": "Je suis disponible toute la semaine avant le festival pour le montage. Je sais utiliser des outils, conduire un utilitaire et porter des charges."}, {"cle": "03", "prenom": "Zoé", "famille": "Lefèvre", "e1": "GREENTEAM", "e2": "BUVETTE (sans alcool)", "selection": "Liste d'attente", "texte": "Très sensible à l'écologie, je voudrais aider l'équipe Greenteam pour le tri des déchets et la sensibilisation du public."}, {"cle": "04", "prenom": "Samir", "famille": "Haddad", "e1": "CATERING", "e2": "SNACK (incluant le petit-déjeuner)/CRÊPES", "selection": "Refusé", "texte": "Je peux aider en cuisine le samedi seulement. Je n'ai pas d'expérience mais je suis très motivé et j'apprends vite."}, {"cle": "05", "prenom": "Alice", "famille": "Renard", "e1": "INFIRMERIE + Gardien·nes du temps le vendredi", "e2": "ACCUEIL + Gardien·nes du temps le dimanche", "selection": "À étudier", "texte": "Infirmière de formation, je souhaite proposer mon aide à l'infirmerie du festival et accueillir les personnes avec douceur."}]};

function demoPdf_(titre, nomFichier) {
  const flux = 'BT /F1 18 Tf 60 760 Td (' + titre + ') Tj 0 -28 Td /F1 12 Tf (Document de demonstration - sans valeur) Tj ET';
  const objets = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + flux.length + ' >>\nstream\n' + flux + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  let pdf = '%PDF-1.4\n';
  const positions = [];
  objets.forEach(function (o, i) { positions.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const debutXref = pdf.length;
  pdf += 'xref\n0 ' + (objets.length + 1) + '\n0000000000 65535 f \n' + positions.map(function (p) { return ('0000000000' + p).slice(-10) + ' 00000 n \n'; }).join('');
  pdf += 'trailer\n<< /Size ' + (objets.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + debutXref + '\n%%EOF';
  return Utilities.newBlob(pdf, 'application/pdf', nomFichier);
}
function demoImage_(cle, nomFichier) { return Utilities.newBlob(Utilities.base64Decode(DEMO_IMAGES[cle]), 'image/jpeg', nomFichier); }
function demoLien_(fichier) { return 'https://drive.google.com/file/d/' + fichier.getId() + '/view'; }
function demoSlug_(texte) { return String(texte).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
function demoMail_(prenom, famille) { return demoSlug_(prenom) + '.' + demoSlug_(famille) + '@example.org'; }
function demoVide_(v) { return v === undefined || v === null || String(v).trim() === ''; }

function demoTaches_() {
  return DEMO_DATA.participants.map(function (p) { return { type: 'part', cle: p.cle, id: DEMO_PREFIXE + 'part-' + p.cle }; })
    .concat(DEMO_DATA.candidatures.map(function (c) { return { type: 'cand', cle: c.cle, id: DEMO_PREFIXE + 'cand-' + c.cle }; }))
    .concat(DEMO_DATA.benevoles.map(function (b) { return { type: 'benev', cle: b.cle, id: DEMO_PREFIXE + 'benev-' + b.cle }; }));
}
function demoRacine_() {
  const racine = racineEdition_();
  const it = racine.getFoldersByName('DEMO');
  return it.hasNext() ? it.next() : racine.createFolder('DEMO');
}

function demoCreerParticipant_(p, racine, classeur, jour) {
  const id = DEMO_PREFIXE + 'part-' + p.cle;
  const dossier = racine.createFolder('DEMO - ' + p.nom);
  const photos = dossier.createFolder('Photos');
  const galerie = photos.createFolder('Galerie');
  const slug = p.slug;
  const principale = photos.createFile(demoImage_(p.cle, slug + '-principale.jpg'));
  galerie.createFile(demoImage_(p.cle, slug + '-galerie-1.jpg'));
  galerie.createFile(demoImage_(p.cle, slug + '-galerie-2.jpg'));
  galerie.createFile(demoImage_(p.cle, slug + '-galerie-3.jpg'));
  const personne = demoSlug_(p.prenom + ' ' + p.famille);
  const fiche = dossier.createFile(demoPdf_('Fiche - ' + demoSlug_(p.nom), 'fiche-' + slug + '.pdf'));
  const contrat = dossier.createFile(demoPdf_('Contrat signe - ' + demoSlug_(p.nom), personne + '_' + jour + '_contrat-signe.pdf'));
  const preuve = p.payant ? dossier.createFile(demoPdf_('Preuve de paiement - ' + demoSlug_(p.nom), personne + '_' + jour + '_preuve-de-paiement.pdf')) : null;
  const assurance = p.categorie !== 'Artiste' ? dossier.createFile(demoPdf_('Assurance RC - ' + demoSlug_(p.nom), personne + '_' + jour + '_assurance-rc.pdf')) : null;
  const email = demoMail_(p.prenom, p.famille);
  const row = {
    category: p.categorie, name: p.nom, drive_folder: dossier.getUrl(), document_url: demoLien_(fiche), phone: '0600000000', email: email,
    first_name: p.prenom, last_name: p.famille, post_title: p.postTitle, subtitle: p.sous, post_content: p.long, bio: p.bio,
    artist_type: p.typeArtiste || '', title_pro: p.titrePro || '',
    instagram: p.liens.instagram, facebook: p.liens.facebook, website: p.liens.website, other_link: p.liens.other, video_url: p.liens.video,
    post_excerpt: p.snippet, seo_title: p.seoTitle, alt_text: p.alt, slug: slug,
    featured_image: demoLien_(principale), gallery_folder: galerie.getUrl(), gallery_formats: 'square | square | square',
    other_needs: p.besoins, consent: 'OUI', timestamp: timestamp_(), submission_id: id,
    contract_file: demoLien_(contrat), payment_proof: preuve ? demoLien_(preuve) : '', insurance_file: assurance ? demoLien_(assurance) : ''
  };
  (p.membres || []).forEach(function (m, k) { row['member_' + (k + 1) + '_name'] = m[0]; row['member_' + (k + 1) + '_bio'] = m[1]; });
  Object.assign(row, { duration: p.tech.duration, people_on_stage: p.tech.people, sound_connections: p.tech.sound,
    workshop_duration: p.tech.workshop_duration, workshop_capacity: p.tech.workshop_capacity, workshop_audio: p.tech.workshop_audio,
    workshop_electricity: p.tech.workshop_electricity, workshop_kw: p.tech.workshop_kw,
    stand_width_m: p.tech.stand_width, stand_depth_m: p.tech.stand_depth, stand_electricity: p.tech.stand_electricity, stand_kw: p.tech.stand_kw });
  append_(classeur, p.tab, row);
  append_(classeur, 'Toutes les inscriptions', row);
  // la ligne de Suivi vient en dernier : c'est elle qui dit « ce profil est terminé »
  ajouterSuiviParticipant_({ id: id, categorie: p.categorie, projet: p.nom, prenom: p.prenom, nom: p.famille, email: email, dossier: dossier.getUrl() }, false);
  demoStatuts_(id, p.statuts);
}

function demoCreerCandidature_(c, racine, classeur) {
  const id = DEMO_PREFIXE + 'cand-' + c.cle;
  const feuille = classeur.getSheetByName(P_TABS.CANDIDATURES);
  const dossier = racine.createFolder('DEMO - Candidature ' + c.nom);
  dossier.createFile(demoImage_(c.cle, 'photo-1.jpg'));
  dossier.createFile(demoImage_(c.cle, 'photo-2.jpg'));
  dossier.createFile(demoImage_(c.cle, 'photo-3.jpg'));
  const fiche = dossier.createFile(demoPdf_('Candidature - ' + demoSlug_(c.nom), 'candidature-' + demoSlug_(c.nom) + '.pdf'));
  const email = demoMail_(c.prenom, c.famille);
  const reponses = c.reponses.map(function (r, k) { return { k: 'demo' + k, label: r[0], value: r[1] }; });
  feuille.appendRow([timestamp_(), id, c.pole, c.nom, c.formule, c.prenom, c.famille, email, '0600000000', c.passe, dossier.getUrl(), demoLien_(fiche),
    reponses.map(function (r) { return r.label + ' : ' + r.value; }).join('\n'), '']);
  ecrireColonnesReponses_(feuille, reponses);
  ajouterSuivi_({ id: id, pole: c.pole, projet: c.nom, formule: c.formule, prenom: c.prenom, nom: c.famille, email: email, notes: dossier.getUrl() }, false);
  demoStatuts_(id, { 'Sélection': c.selection });
}

function demoCreerBenevole_(b, racine, classeur) {
  const id = DEMO_PREFIXE + 'benev-' + b.cle;
  const dossier = racine.createFolder('DEMO - Bénévole ' + b.prenom + ' ' + b.famille);
  const slug = demoSlug_(b.prenom + ' ' + b.famille);
  dossier.createFile(demoImage_('portrait', slug + '-portrait.jpg'));
  const fiche = dossier.createFile(demoPdf_('Benevole - ' + slug, 'benevole-' + slug + '.pdf'));
  const email = demoMail_(b.prenom, b.famille);
  append_(classeur, 'Bénévoles', { category: 'Bénévole', name: b.prenom + ' ' + b.famille, drive_folder: dossier.getUrl(), document_url: demoLien_(fiche), phone: '0600000000', email: email,
    first_name: b.prenom, last_name: b.famille, volunteer_team_1: b.e1, volunteer_team_2: b.e2, volunteer_motivation: b.texte, timestamp: timestamp_(), submission_id: id });
  ajouterSuivi_({ id: id, pole: POLE_BENEVOLE, projet: b.prenom + ' ' + b.famille, formule: 'Individuel', prenom: b.prenom, nom: b.famille, email: email, notes: dossier.getUrl() }, false);
  demoStatuts_(id, { 'Sélection': b.selection });
}

function demoStatuts_(id, valeurs) {
  const feuille = feuilleSuivi_();
  const ligne = trouverSuivi_(id);
  if (!ligne) return;
  Object.keys(valeurs).forEach(function (nom) {
    const colonne = SUIVI_HEADERS.indexOf(nom) + 1;
    if (colonne) feuille.getRange(ligne._row, colonne).setValue(valeurs[nom]);
  });
}

// Fait autant de profils que possible avant la limite de temps de Google. Retourne où on en est.
function demoTraiter_() {
  const debut = Date.now();
  const props = PropertiesService.getScriptProperties();
  const taches = demoTaches_();
  const classeur = classeur_();
  const racine = demoRacine_();
  const jour = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd');
  const interrompu = props.getProperty(cleProp_('demo_encours'));
  if (interrompu) { demoSupprimerLignes_(function (v) { return v === interrompu; }); props.deleteProperty(cleProp_('demo_encours')); }   // un profil resté à moitié est refait proprement
  let faits = 0;
  for (let i = 0; i < taches.length; i++) {
    const t = taches[i];
    if (trouverSuivi_(t.id)) { faits++; continue; }
    if (Date.now() - debut > DEMO_BUDGET_MS) break;
    props.setProperty(cleProp_('demo_encours'), t.id);
    if (t.type === 'part') demoCreerParticipant_(DEMO_DATA.participants.filter(function (p) { return p.cle === t.cle; })[0], racine, classeur, jour);
    else if (t.type === 'cand') demoCreerCandidature_(DEMO_DATA.candidatures.filter(function (c) { return c.cle === t.cle; })[0], racine, classeur);
    else demoCreerBenevole_(DEMO_DATA.benevoles.filter(function (b) { return b.cle === t.cle; })[0], racine, classeur);
    props.deleteProperty(cleProp_('demo_encours'));
    faits++;
  }
  const resultat = { faits: faits, total: taches.length, fini: faits >= taches.length };
  if (resultat.fini) {
    const problemes = verifierProfilsDemo_();
    resultat.problemes = problemes;
    props.setProperty(cleProp_('demo_resultat'), JSON.stringify({ problemes: problemes, date: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm') }));
  }
  return resultat;
}

// Vérifie que chaque profil a TOUTES ses informations avant de dire « c'est bon ». Retourne la liste de ce qui manque.
function verifierProfilsDemo_() {
  const problemes = [];
  const classeur = classeur_();
  DEMO_DATA.participants.forEach(function (p) {
    const id = DEMO_PREFIXE + 'part-' + p.cle;
    const o = eqLireOnglet_(p.tab).filter(function (x) { return String(x.submission_id) === id; })[0];
    if (!o) { problemes.push(p.nom + ' : absent de l\'onglet ' + p.tab); return; }
    const colonnes = columnsFor_(p.tab);
    const connue = function (cle) { return colonnes.some(function (c) { return c.key === cle; }); };
    let requis = ['name', 'first_name', 'last_name', 'email', 'phone', 'post_title', 'subtitle', 'post_content', 'bio', 'post_excerpt', 'seo_title', 'slug', 'alt_text',
      'featured_image', 'gallery_folder', 'drive_folder', 'document_url', 'instagram', 'facebook', 'website', 'other_link', 'video_url', 'other_needs', 'contract_file', p.tab === 'Artistes' ? 'artist_type' : 'title_pro'];
    if (['Artistes', 'Ateliers', 'Antre deux mondes'].indexOf(p.tab) >= 0) requis = requis.concat(['member_1_name', 'member_1_bio', 'member_2_name', 'member_2_bio']);
    requis = requis.concat(colonnes.map(function (c) { return c.key; }).filter(function (k) { return /^(duration|people_on_stage|sound_connections|workshop_|stand_)/.test(k); }));
    if (p.payant) requis.push('payment_proof');
    if (p.tab !== 'Artistes') requis.push('insurance_file');
    requis.forEach(function (cle) {
      const colonne = colonnes.filter(function (c) { return c.key === cle; })[0];
      if (connue(cle) && demoVide_(o[cle])) problemes.push(p.nom + ' : « ' + colonne.label + ' » est vide');
    });
    if (!trouverSuivi_(id)) problemes.push(p.nom + ' : pas de ligne de suivi');
  });
  // candidatures : toutes les questions du pôle, pas seulement quelques-unes
  const feuille = classeur.getSheetByName(P_TABS.CANDIDATURES);
  const donnees = feuille ? feuille.getDataRange().getValues() : [];
  const entetes = donnees.length ? donnees[0] : [];
  const iId = entetes.indexOf('id');
  DEMO_DATA.candidatures.forEach(function (c) {
    const id = DEMO_PREFIXE + 'cand-' + c.cle;
    const ligne = donnees.filter(function (l, k) { return k > 0 && l[iId] === id; })[0];
    if (!ligne) { problemes.push(c.nom + ' : absente de l\'onglet Candidatures'); return; }
    ['Pôle', 'Projet', 'Prénom', 'Nom', 'Email', 'Téléphone', 'Dossier Drive', 'Fiche'].forEach(function (nom) {
      if (demoVide_(ligne[entetes.indexOf(nom)])) problemes.push(c.nom + ' : « ' + nom + ' » est vide');
    });
    c.reponses.forEach(function (r) {
      const colonne = entetes.indexOf(r[0]);
      if (colonne < 0 || demoVide_(ligne[colonne])) problemes.push(c.nom + ' : réponse manquante à « ' + r[0] + ' »');
    });
    if (!trouverSuivi_(id)) problemes.push(c.nom + ' : pas de ligne de suivi');
  });
  DEMO_DATA.benevoles.forEach(function (b) {
    const id = DEMO_PREFIXE + 'benev-' + b.cle;
    const o = eqLireOnglet_('Bénévoles').filter(function (x) { return String(x.submission_id) === id; })[0];
    const nom = b.prenom + ' ' + b.famille;
    if (!o) { problemes.push(nom + ' : absent de l\'onglet Bénévoles'); return; }
    ['name', 'first_name', 'last_name', 'email', 'phone', 'volunteer_team_1', 'volunteer_team_2', 'volunteer_motivation', 'drive_folder', 'document_url'].forEach(function (cle) {
      if (demoVide_(o[cle])) problemes.push(nom + ' : « ' + cle + ' » est vide');
    });
    if (!trouverSuivi_(id)) problemes.push(nom + ' : pas de ligne de suivi');
  });
  return problemes;
}

function demoPlanifierSuite_() {
  demoArreterSuite_();
  PropertiesService.getScriptProperties().setProperty('continuation_edition', edition_().id);
  ScriptApp.newTrigger('continuerProfilsDemo').timeBased().after(60 * 1000).create();
}
function demoArreterSuite_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'continuerProfilsDemo') ScriptApp.deleteTrigger(t); });
}

function demoPoserReglage_(cle, valeur, explication) {
  const feuille = classeur_().getSheetByName(P_TABS.REGLAGES);
  if (!feuille) return;
  const n = Math.max(feuille.getLastRow() - 1, 0);
  const cles = n ? feuille.getRange(2, 1, n, 1).getValues() : [];
  for (let i = 0; i < cles.length; i++) if (String(cles[i][0]).trim() === cle) { feuille.getRange(i + 2, 2).setValue(valeur); return; }
  feuille.appendRow([cle, valeur, explication || '']);
}

function demoTexteFinal_(r) {
  if (r.problemes && r.problemes.length) {
    return 'Profils créés, mais INCOMPLETS (' + r.problemes.length + ' problème(s)) :\n- ' + r.problemes.slice(0, 12).join('\n- ') +
      (r.problemes.length > 12 ? '\n... et ' + (r.problemes.length - 12) + ' autre(s)' : '') + "\n\nUtilise « Supprimer les profils de démonstration » puis recrée-les.";
  }
  return 'Profils de démonstration créés et VÉRIFIÉS : ' + DEMO_DATA.participants.length + ' participants (un par catégorie), ' + DEMO_DATA.candidatures.length + ' candidatures et ' +
    DEMO_DATA.benevoles.length + " bénévoles, tous complets. Aucun email n'est parti. Ouvre le Portail et clique sur Actualiser.";
}

function demoMajStatut_(r) {
  const maintenant = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const texte = r.fini
    ? (r.problemes && r.problemes.length ? 'Terminé le ' + maintenant + ' MAIS incomplet : ' + r.problemes.length + ' problème(s)' : 'Terminé et vérifié le ' + maintenant + ' : ' + r.total + ' profils complets')
    : 'En cours : ' + r.faits + ' profils sur ' + r.total + ' (mise à jour ' + maintenant + ')';
  PropertiesService.getScriptProperties().setProperty(cleProp_('demo_statut'), texte);
  demoPoserReglage_('demo_statut', texte, 'Avancement des profils de démonstration (lecture seule, écrit par le script).');
}

// =====================================================================
// RÉGÉNÉRER LES DOCUMENTS (nouvelle mise en page)
// Refait le Google Doc de chaque participant et de chaque bénévole. Par séries : si le temps du script est presque écoulé,
// la suite reprend toute seule une minute plus tard (un document par ligne, jamais deux fois, jamais oublié).
// =====================================================================
let REGEN_BUDGET_MS = 230000;
let REGEN_PAR_SERIE = 100000;   // nombre maximum de documents par série (réduit seulement par les tests)

function regenTaches_() {
  const taches = [];
  Object.keys(TABS).forEach(function (categorie) {
    eqLireOnglet_(TABS[categorie]).forEach(function (o) {
      if (o.submission_id && o.drive_folder) taches.push({ tab: TABS[categorie], id: String(o.submission_id), nom: String(o.name || ''), ligne: o });
    });
  });
  return taches;
}

function regenTraiter_() {
  const props = PropertiesService.getScriptProperties();
  const etat = JSON.parse(props.getProperty(cleProp_('regen_etat')) || 'null');
  if (!etat) return null;
  const debut = Date.now();
  const classeur = classeur_();
  const taches = regenTaches_();
  etat.total = taches.length;
  let dansCetteSerie = 0;
  while (etat.suivant < taches.length && Date.now() - debut < REGEN_BUDGET_MS && dansCetteSerie < REGEN_PAR_SERIE) {
    const t = taches[etat.suivant];
    try {
      const url = reconstruireUneFiche_(classeur, t.tab, t.ligne);
      if (url) etat.ok++;
      else { etat.ko++; if (etat.echecs.length < 10) etat.echecs.push(t.nom + ' : document non créé'); }
    } catch (err) {
      etat.ko++;
      if (etat.echecs.length < 10) etat.echecs.push(t.nom + ' : ' + String(err && err.message ? err.message : err).slice(0, 90));
    }
    etat.suivant++;
    dansCetteSerie++;
    props.setProperty(cleProp_('regen_etat'), JSON.stringify(etat));
  }
  etat.fini = etat.suivant >= taches.length;
  const maintenant = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  props.setProperty(cleProp_('regen_etat'), JSON.stringify(etat));
  props.setProperty(cleProp_('regen_statut'), etat.fini
    ? 'Terminé le ' + maintenant + ' : ' + etat.ok + ' document(s) refait(s)' + (etat.ko ? ', ' + etat.ko + ' à vérifier' : '')
    : 'En cours : ' + etat.suivant + ' sur ' + etat.total + ' (mise à jour ' + maintenant + ')');
  return etat;
}

function regenTexte_(etat) {
  let texte = etat.ok + ' document(s) refait(s) avec la nouvelle mise en page.';
  if (etat.ko) texte += '\n\n' + etat.ko + ' à vérifier :\n- ' + etat.echecs.join('\n- ');
  return texte;
}
function regenPlanifierSuite_() {
  regenArreterSuite_();
  PropertiesService.getScriptProperties().setProperty('continuation_edition', edition_().id);
  ScriptApp.newTrigger('continuerRegenerationDocuments').timeBased().after(60 * 1000).create();
}
function regenArreterSuite_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'continuerRegenerationDocuments') ScriptApp.deleteTrigger(t); });
}

// Menu : refait les documents de tous les participants et bénévoles
function regenererDocuments() {
  const ui = SpreadsheetApp.getUi();
  const taches = regenTaches_();
  if (!taches.length) { ui.alert("Aucun participant ni bénévole n'a encore de dossier : rien à refaire."); return; }
  const reponse = ui.alert('Régénérer les documents',
    'Cela refait le Google Doc de ' + taches.length + ' dossier(s) (participants et bénévoles) avec la nouvelle mise en page.\n\n' +
    "ATTENTION : le contenu de chaque document est remplacé. Ce que quelqu'un aurait écrit à la main dans un de ces documents sera perdu. Les photos, les dossiers Drive et les réponses du Sheet ne changent pas.\n\nContinuer ?",
    ui.ButtonSet.YES_NO);
  if (reponse !== ui.Button.YES) return;
  regenArreterSuite_();
  PropertiesService.getScriptProperties().setProperty(cleProp_('regen_etat'), JSON.stringify({ suivant: 0, total: taches.length, ok: 0, ko: 0, echecs: [], fini: false }));
  const r = regenTraiter_();
  if (r.fini) { ui.alert(regenTexte_(r)); return; }
  regenPlanifierSuite_();
  ui.alert('Ça prend un peu de temps : ' + r.suivant + ' documents sur ' + r.total + ' sont faits. La suite continue toute seule, une série par minute. Dans quelques minutes, ouvre « Où en est la régénération des documents ? » dans le menu Portail.');
}
// Lancée toute seule par le déclencheur, jusqu'à ce que tout soit refait
function continuerRegenerationDocuments() {
  EDITION_COURANTE = null; memoDebut_(); choisirEdition_(PropertiesService.getScriptProperties().getProperty('continuation_edition') || '');
  regenArreterSuite_();
  const r = regenTraiter_();
  if (r && !r.fini) regenPlanifierSuite_();
}
function afficherAvancementRegeneration() {
  const props = PropertiesService.getScriptProperties();
  let detail = '';
  try {
    const etat = JSON.parse(props.getProperty(cleProp_('regen_etat')) || 'null');
    if (etat && etat.ko) detail = '\n\nÀ vérifier :\n- ' + etat.echecs.join('\n- ');
  } catch (err) { /* pas de détail */ }
  SpreadsheetApp.getUi().alert((props.getProperty(cleProp_('regen_statut')) || "Aucune régénération des documents n'a été lancée.") + detail);
}

// Menu : définit le mot de passe administrateur (jamais écrit dans une cellule : seule une empreinte est gardée)
function definirMotDePasseAdmin() {
  const ui = SpreadsheetApp.getUi();
  const rep = ui.prompt('Mot de passe administrateur',
    "Choisis un mot de passe de 10 caractères au moins. Il ouvre la partie Administration de la page Réglages du Portail (mode TEST/REEL, mot de passe de l'équipe, adresse d'envoi, logo).\n\nIl n'est écrit nulle part : si tu l'oublies, tu en choisis un nouveau ici.",
    ui.ButtonSet.OK_CANCEL);
  if (rep.getSelectedButton() !== ui.Button.OK) return;
  const mdp = String(rep.getResponseText() || '').trim();
  if (mdp.length < 10) { ui.alert('Trop court : 10 caractères au moins. Rien n\'a été changé.'); return; }
  const props = PropertiesService.getScriptProperties();
  const sel = Utilities.getUuid();
  props.setProperty('admin_sel', sel);
  props.setProperty('admin_hash', eqAdminHash_(mdp, sel));
  ui.alert("Le mot de passe administrateur est défini. Les accès administrateur déjà ouverts sont fermés.");
}

// Menu : crée les profils de démonstration (par séries, la suite reprend toute seule si besoin)
function creerProfilsDemo() {
  const ui = SpreadsheetApp.getUi();
  if (!classeur_().getSheetByName(P_TABS.CANDIDATURES)) { ui.alert("L'onglet Candidatures n'existe pas encore : lance d'abord installerPortail."); return; }
  demoArreterSuite_();
  const r = demoTraiter_();
  demoMajStatut_(r);
  if (r.fini) { ui.alert(demoTexteFinal_(r)); return; }
  demoPlanifierSuite_();
  ui.alert('La création prend un peu de temps : ' + r.faits + ' profils sur ' + r.total + ' sont faits. La suite continue toute seule, une série par minute. Rien à faire : dans quelques minutes, ouvre « Où en sont les profils de démonstration ? » dans le menu Portail.');
}
// Lancée toute seule par le déclencheur, jusqu'à ce que tout soit créé
function continuerProfilsDemo() {
  EDITION_COURANTE = null; memoDebut_(); choisirEdition_(PropertiesService.getScriptProperties().getProperty('continuation_edition') || '');
  demoArreterSuite_();
  const r = demoTraiter_();
  demoMajStatut_(r);
  if (!r.fini) demoPlanifierSuite_();
}
function afficherAvancementDemo() {
  const props = PropertiesService.getScriptProperties();
  const statut = props.getProperty(cleProp_('demo_statut')) || 'Aucun profil de démonstration créé.';
  let detail = '';
  try {
    const res = JSON.parse(props.getProperty(cleProp_('demo_resultat')) || 'null');
    if (res && res.problemes && res.problemes.length) detail = '\n\nIl manque :\n- ' + res.problemes.slice(0, 12).join('\n- ');
  } catch (err) { /* pas de détail */ }
  SpreadsheetApp.getUi().alert(statut + detail);
}

// Retire toutes les lignes dont la référence (colonne id) correspond. Retourne le nombre de lignes retirées.
function demoSupprimerLignes_(estCible) {
  const classeur = classeur_();
  let retires = 0;
  const tabs = Object.keys(TABS).map(function (c) { return TABS[c]; }).concat(['Toutes les inscriptions']);
  tabs.forEach(function (tab) {
    const feuille = classeur.getSheetByName(tab);
    if (!feuille || feuille.getLastRow() < 2) return;
    const colonnes = columnsFor_(tab);
    const cle = colonnes.filter(function (c) { return c.key === 'submission_id'; })[0];
    const entetes = feuille.getRange(1, 1, 1, feuille.getLastColumn()).getValues()[0];
    const idx = entetes.indexOf(cle.label);
    if (idx < 0) return;
    const valeurs = feuille.getRange(2, idx + 1, feuille.getLastRow() - 1, 1).getValues();
    for (let i = valeurs.length - 1; i >= 0; i--) if (estCible(String(valeurs[i][0]))) { feuille.deleteRow(i + 2); retires++; }
  });
  const cand = classeur.getSheetByName(P_TABS.CANDIDATURES);
  if (cand && cand.getLastRow() > 1) {
    const valeurs = cand.getRange(2, CANDIDATURES_HEADERS.indexOf('id') + 1, cand.getLastRow() - 1, 1).getValues();
    for (let i = valeurs.length - 1; i >= 0; i--) if (estCible(String(valeurs[i][0]))) { cand.deleteRow(i + 2); retires++; }
  }
  const journal = classeur.getSheetByName(P_TABS.JOURNAL);
  if (journal && journal.getLastRow() > 1) {
    const valeurs = journal.getRange(2, 2, journal.getLastRow() - 1, 1).getValues();
    for (let i = valeurs.length - 1; i >= 0; i--) if (estCible(String(valeurs[i][0]))) journal.deleteRow(i + 2);
    journalInvalider_();
  }
  const suivi = feuilleSuivi_();   // les lignes de Suivi sont vidées, pas supprimées : elles gardent leur mise en forme
  if (suivi.getLastRow() > 1) {
    const valeurs = suivi.getRange(2, 1, suivi.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < valeurs.length; i++) {
      if (estCible(String(valeurs[i][0]))) { suivi.getRange(i + 2, 1, 1, SUIVI_HEADERS.length).clearContent(); retires++; }
    }
  }
  return retires;
}

function supprimerProfilsDemo() {
  const ui = SpreadsheetApp.getUi();
  demoArreterSuite_();
  const props = PropertiesService.getScriptProperties();
  ['demo_encours', 'demo_resultat', 'demo_statut'].forEach(function (k) { props.deleteProperty(cleProp_(k)); });
  const retires = demoSupprimerLignes_(function (v) { return v.indexOf(DEMO_PREFIXE) === 0; });
  try {
    const it = racineEdition_().getFoldersByName('DEMO');
    while (it.hasNext()) it.next().setTrashed(true);
  } catch (err) { Logger.log('Dossier DEMO non mis à la corbeille : ' + err.message); }
  demoPoserReglage_('demo_statut', 'Aucun profil de démonstration.', 'Avancement des profils de démonstration (lecture seule, écrit par le script).');
  invaliderConfig_();
  ui.alert(retires ? 'Profils de démonstration supprimés (' + retires + ' lignes retirées, dossier DEMO mis à la corbeille de Drive).' : 'Aucun profil de démonstration à supprimer.');
}


// Ajoute le contrat signé aux textes « acceptee » et « final_recu » déjà présents dans l'onglet « Textes emails »,
// seulement si les phrases d'origine n'ont pas été modifiées par l'équipe (sinon on ne touche à rien).
// Le bloc « documents à préparer + contrat joint » de l'email d'acceptation (remplace le lien de téléchargement du contrat).
const OLD_ACCEPTEE_BLOC = "Complète les informations définitives.\n§facultatif Contrat à signer, à télécharger : {lien_contrat}\nDépose ton contrat signé.\n§payant Dépose ta preuve de paiement.";
const NEW_ACCEPTEE_BLOC = "Complète les informations définitives.\n\n**Prépare ces documents et ces informations :**\n{a_preparer}\n\n§contrat Ton contrat personnel est joint à cet email : lis-le, puis signe-le en le faisant précéder de la mention « Lu et approuvé ».\n§contrat §autres Dépose-le ensuite signé dans le formulaire du dossier final.\n§contrat §artiste Renvoie-le signé par email à {contact_referent}, ou dépose-le dans le formulaire du dossier final.";
// Version 3.39 : l'email d'acceptation devient court (À PRÉPARER d'abord, plus de conditions collées dedans). L'ancien texte commun est gardé dans l'onglet « Anciens textes d'emails » : rien n'est perdu.
function migrerAccepteeCourte_(feuille) {
  if (!feuille || feuille.getLastRow() < 2) return 0;
  const valeurs = feuille.getRange(2, 1, feuille.getLastRow() - 1, 3).getValues();
  const neuf = TEXTES_DEFAUT.filter(function (l) { return l[0] === 'acceptee'; })[0];
  for (let i = 0; i < valeurs.length; i++) {
    if (String(valeurs[i][0]).trim() !== 'acceptee') continue;
    const corps = String(valeurs[i][2] || '');
    if (corps.indexOf('En 3 étapes') >= 0 || !/ÉTAPE 1 : RÈGLE TA PARTICIPATION|ÉTAPE UNIQUE : COMPLÈTE TON INSCRIPTION/.test(corps)) return 0;
    const archive = creerOnglet_(classeur_(), "Anciens textes d'emails", ['Date', 'Clé', 'Objet', 'Corps'], []);
    archive.getRange(archive.getLastRow() + 1, 1, 1, 4).setNumberFormat('@').setValues([[Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), 'acceptee', String(valeurs[i][1]), corps]]);
    feuille.getRange(i + 2, 3).setValue(neuf[2]);
    return 1;
  }
  return 0;
}
function ajouterContratAuxTextes_(feuille) {
  if (!feuille || feuille.getLastRow() < 2) return 0;
  const remplacements = [
    ["Télécharge ta confirmation de paiement : elle te sera demandée à l'étape 2.", "Garde ta confirmation de paiement (capture d'écran ou PDF) : elle te sera demandée à l'étape 2."],
    ["Complète les informations définitives.\n§payant Dépose ta confirmation de paiement.", "Complète les informations définitives.\n§facultatif Contrat à signer, à télécharger : {lien_contrat}\nDépose ton contrat signé.\n§payant Dépose ta preuve de paiement."],
    ["§payant Ta participation sera confirmée après vérification et validation de ton dossier et de ton paiement.\n§gratuit Ta participation sera confirmée après vérification et validation de ton dossier.", "§payant Ta participation sera confirmée après vérification de ton dossier, de ton contrat signé et de ton paiement.\n§gratuit Ta participation sera confirmée après vérification de ton dossier et de ton contrat signé."],
    ["§payant L'équipe va vérifier ton dossier et ton paiement.\n§gratuit L'équipe va vérifier ton dossier.", "§payant L'équipe va vérifier ton dossier, ton contrat signé et ton paiement.\n§gratuit L'équipe va vérifier ton dossier et ton contrat signé."],
    [OLD_ACCEPTEE_BLOC, NEW_ACCEPTEE_BLOC],
    ["validation définitive de ta participation.\n\nÀ bientôt", "validation définitive de ta participation.\n\n§facultatif ✏️ Un changement pour ton arrivée ou ton invité ? Tu peux modifier tes informations avec ton lien personnel : [Modifier mon arrivée ou mon invité]({lien_modif_invite})\n\nÀ bientôt"],
    ["Un changement pour ton invité ? Tu peux modifier ses informations avec ton lien personnel : [Modifier mon invité]({lien_modif_invite})", "Un changement pour ton arrivée ou ton invité ? Tu peux modifier tes informations avec ton lien personnel : [Modifier mon arrivée ou mon invité]({lien_modif_invite})"],
    ["§invitee Nous sommes heureux de t'accueillir dans le pôle {pole}.\n\n**En 3 étapes :**", "§invitee Nous sommes heureux de t'accueillir dans le pôle {pole}.\n§facultatif **Intervention(s) retenue(s) :** {interventions_retenues}\n\n**En 3 étapes :**"],
    ["Tu recevras bientôt les informations pratiques pour ton arrivée et ton pôle.\nMerci pour ton énergie", "Tu recevras bientôt les informations pratiques pour ton arrivée et ton pôle.\n§facultatif Groupe WhatsApp des bénévoles : [Rejoindre le groupe]({lien_whatsapp})\nMerci pour ton énergie"],
    ["\n§facultatif ✍️ Quand tu as signé ton contrat de bénévolat, envoie-le ici : [Envoyer mon contrat signé]({lien_contrat_benevole})", ""],   // v3.102 : le lien du contrat signé n'est plus dans l'email d'acceptation, il est dans l'email « contrat »
    ["lis-le et signe-le.", "lis-le, puis signe-le en le faisant précéder de la mention « Lu et approuvé »."],
    ["⏰ Merci de terminer avant le **{date_limite}**.", "⏰ Date limite de réception de ton dossier complet : **{date_limite}**."],
    ["Remplis le formulaire : {lien_final}\nCode d'accès : **{code_acces}**", "Ton lien personnel pour remplir le formulaire : [Ouvrir mon dossier]({lien_final})\n§facultatif Code d'accès : **{code_acces}**"],
    ["\nTon contrat personnel est joint à cet email :", "\n§contrat Ton contrat personnel est joint à cet email :"],
    ["\n§autres Dépose-le ensuite", "\n§contrat §autres Dépose-le ensuite"],
    ["\n§artiste Renvoie-le signé par email", "\n§contrat §artiste Renvoie-le signé par email"],
    ["Conditions et réponses aux questions fréquentes : {lien_faq}", "Conditions et réponses aux questions fréquentes : [Ouvrir la FAQ]({lien_faq})"],
    ["sur HelloAsso : {lien_hello_asso}", "sur HelloAsso : [Payer mon forfait]({lien_hello_asso})"],
    ["Ton lien personnel pour remplir le formulaire : {lien_final}", "Ton lien personnel pour remplir le formulaire : [Ouvrir mon dossier]({lien_final})"],
    ["\n{lien_infos_pratiques}", "\n[Voir les infos pratiques]({lien_infos_pratiques})"],
    ["Groupe WhatsApp (facultatif) : {lien_whatsapp}", "Groupe WhatsApp (facultatif) : [Rejoindre le groupe]({lien_whatsapp})"],
    ["\n**Ta candidature est retenue !** 🎉\nNous sommes heureux d'accepter ta proposition « {projet} » dans le pôle {pole}.", "\n§candidate **Ta candidature est retenue !** 🎉\n§candidate Nous sommes heureux d'accepter ta proposition « {projet} » dans le pôle {pole}.\n§invitee **Ta place est confirmée !** 🎉\n§invitee Nous sommes heureux de t'accueillir au festival, dans le pôle {pole}."]
  ];
  let modifies = 0;
  feuille.getRange(2, 1, feuille.getLastRow() - 1, 3).getValues().forEach(function (l, i) {
    let corps = String(l[2] || '');
    const avant = corps;
    remplacements.forEach(function (r) { if (corps.indexOf(r[0]) >= 0) corps = corps.replace(r[0], r[1]); });
    if (corps !== avant) { feuille.getRange(i + 2, 3).setValue(corps); modifies++; }
  });
  return modifies;
}

// =====================================================================
// 21. ENVOIS TEMPORAIRES DU DOSSIER FINAL (v3.67)
// Chaque photo ou document est envoyé au moment où la personne le valide, sans attendre la fin du dossier.
// Rangés dans « Envois en cours » (Drive) et indexés dans l'onglet « Envois temporaires » ; l'envoi final les reprend, puis les supprime.
// Un téléphone qui recharge la page ne fait donc plus perdre les photos.
// =====================================================================
const ONGLET_ENVOIS = 'Envois temporaires';
const ENVOIS_ENTETES = ['Id dossier', 'Emplacement', 'Fichier Drive', 'Nom', 'Type', 'Mis à jour', 'Aperçu'];
const ENVOIS_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const ENVOIS_MAX_OCTETS = 12 * 1024 * 1024;

function envoisFeuille_(creer) {
  const classeur = classeur_();
  let f = classeur.getSheetByName(ONGLET_ENVOIS);
  if (!f && creer) { f = classeur.insertSheet(ONGLET_ENVOIS); f.appendRow(ENVOIS_ENTETES); }
  return f;
}
function envoisDossierDrive_() {
  const racine = racineEdition_();
  const trouve = racine.getFoldersByName('Envois en cours');
  return trouve.hasNext() ? trouve.next() : racine.createFolder('Envois en cours');
}
function envoisLignes_(id) {
  const f = envoisFeuille_(false);
  if (!f || f.getLastRow() < 2) return [];
  const l = f.getRange(2, 1, f.getLastRow() - 1, 7).getValues(), sortie = [];
  for (let i = 0; i < l.length; i++) if (String(l[i][0]) === String(id)) sortie.push({ rang: i + 2, slot: String(l[i][1]), fichier: String(l[i][2]), nom: String(l[i][3]), type: String(l[i][4]), date: String(l[i][5]), apercu: String(l[i][6] || '') });
  return sortie;
}
function envoiSlotValide_(slot) { return /^[a-z][a-z_]{1,24}(-[a-z0-9]{1,16})?$/.test(String(slot || '')); }

// Reçoit un fichier (données de type data:...;base64,...) et le garde sous le lien personnel. Un nouvel envoi du même emplacement remplace l'ancien.
function envoiTemporaireEcrire_(data) {
  const d = dossierPourJeton_(clean_(data.token));
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  const slot = String(data.slot || '');
  if (!envoiSlotValide_(slot)) throw new Error('Emplacement de fichier inconnu.');
  const texte = String(data.data || '');
  const m = /^data:([a-z0-9\/+.-]+);base64,/i.exec(texte);
  if (!m || !ENVOIS_TYPES[m[1].toLowerCase()]) throw new Error('Ce fichier doit être un PDF ou une image (JPG, PNG, WebP).');
  const mime = m[1].toLowerCase();
  const octets = Utilities.base64Decode(texte.substring(m[0].length));
  if (octets.length > ENVOIS_MAX_OCTETS) throw new Error('Ce fichier est trop lourd (12 Mo maximum).');
  const nom = String(data.nom || slot).replace(/[\\/:*?"<>|]/g, '-').substring(0, 80);
  const verrou = LockService.getScriptLock();
  verrou.waitLock(25000);   // deux envois en même temps ne doivent pas écrire la même ligne
  try {
  const fichier = envoisDossierDrive_().createFile(Utilities.newBlob(octets, mime, d.id + '__' + slot + '.' + ENVOIS_TYPES[mime]));
  const f = envoisFeuille_(true);
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const apercu = /^data:image\/jpeg;base64,/.test(String(data.apercu || '')) && String(data.apercu).length <= 30000 ? String(data.apercu) : '';
  const ancien = envoisLignes_(d.id).filter(function (x) { return x.slot === slot; })[0];
  if (ancien) {
    try { DriveApp.getFileById(ancien.fichier).setTrashed(true); } catch (err) { Logger.log('Envoi temporaire : ancien fichier : ' + err.message); }
    f.getRange(ancien.rang, 1, 1, 7).setValues([[String(d.id), slot, fichier.getId(), nom, mime, quand, apercu]]);
  } else f.appendRow([String(d.id), slot, fichier.getId(), nom, mime, quand, apercu]);
  return { ok: true, slot: slot, nom: nom };
  } finally { verrou.releaseLock(); }
}
function envoiTemporaireRetirer_(data) {
  const d = dossierPourJeton_(clean_(data.token));
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  const slot = String(data.slot || '');
  const x = envoisLignes_(d.id).filter(function (l) { return l.slot === slot; })[0];
  if (x) { try { DriveApp.getFileById(x.fichier).setTrashed(true); } catch (err) { /* déjà supprimé */ } envoisFeuille_(false).deleteRow(x.rang); }
  return { ok: true };
}
// Liste pour la réouverture du lien : emplacement, nom, type, petit aperçu (pas le fichier lui-même).
function envoisListe_(id) {
  return envoisLignes_(id).map(function (l) { return { slot: l.slot, nom: l.nom, type: l.type, apercu: l.apercu, date: l.date }; });
}
// Avant l'envoi final : chaque valeur « staged:emplacement » est remplacée par le fichier réel (data:...;base64,...).
function resoudreEnvois_(valeur, lignes) {
  if (typeof valeur === 'string') {
    if (valeur.indexOf('staged:') !== 0) return valeur;
    const slot = valeur.substring(7);
    const l = lignes.filter(function (x) { return x.slot === slot; })[0];
    if (!l) throw new Error("Un fichier envoyé plus tôt est introuvable (" + slot + "). Ajoute-le de nouveau, puis renvoie ton dossier.");
    const blob = DriveApp.getFileById(l.fichier).getBlob();
    return 'data:' + (blob.getContentType() || l.type) + ';base64,' + Utilities.base64Encode(blob.getBytes());
  }
  if (Array.isArray(valeur)) return valeur.map(function (x) { return resoudreEnvois_(x, lignes); });
  if (valeur && typeof valeur === 'object') { const o = {}; Object.keys(valeur).forEach(function (k) { o[k] = resoudreEnvois_(valeur[k], lignes); }); return o; }
  return valeur;
}
function resoudreEnvoisDonnees_(data, id) {
  const texte = JSON.stringify(data);
  if (texte.indexOf('"staged:') < 0) return data;   // rien à reprendre : le cas habituel
  const lignes = envoisLignes_(id);
  Object.keys(data).forEach(function (k) { data[k] = resoudreEnvois_(data[k], lignes); });
  return data;
}
// Après un envoi réussi : les copies temporaires ne servent plus.
function envoisSupprimer_(id) {
  const f = envoisFeuille_(false);
  envoisLignes_(id).sort(function (a, b) { return b.rang - a.rang; }).forEach(function (l) {
    try { DriveApp.getFileById(l.fichier).setTrashed(true); } catch (err) { /* déjà supprimé */ }
    if (f) f.deleteRow(l.rang);
  });
}
// À lancer à la main dans l'éditeur Apps Script (ou depuis un déclencheur) : supprime les envois temporaires abandonnés depuis plus de 60 jours.
function viderEnvoisAbandonnes() {
  const f = envoisFeuille_(false);
  if (!f || f.getLastRow() < 2) return 0;
  const limite = Date.now() - 60 * 24 * 3600 * 1000;
  const l = f.getRange(2, 1, f.getLastRow() - 1, 7).getValues();
  let n = 0;
  for (let i = l.length - 1; i >= 0; i--) {
    const m = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d)$/.exec(String(l[i][5]));
    const t = m ? new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]).getTime() : 0;
    if (t && t < limite) { try { DriveApp.getFileById(String(l[i][2])).setTrashed(true); } catch (err) { /* déjà supprimé */ } f.deleteRow(i + 2); n++; }
  }
  return n;
}

// =====================================================================
// 22. DOSSIER REÇU : résumé sous le lien personnel + modification de l'accueil et de l'invité (v3.70)
// Une fois le dossier final reçu, le lien personnel montre ce qui a été envoyé (au lieu d'un formulaire vide) et laisse modifier
// l'accueil et l'invité jusqu'à une date limite (réglage « modification_invite_limite », vide = sans limite).
// Chaque modification est gardée dans l'onglet « Modifications dossier » et la référente du pôle reçoit un email.
// =====================================================================
const ONGLET_MODIFS = 'Modifications dossier';
const RECU_CLES = ['post_title', 'artist_type', 'title_pro', 'subtitle', 'post_content', 'bio', 'member_1_name', 'member_1_bio', 'member_2_name', 'member_2_bio', 'member_3_name', 'member_3_bio', 'member_4_name', 'member_4_bio', 'member_5_name', 'member_5_bio', 'member_6_name', 'member_6_bio', 'member_7_name', 'member_7_bio', 'member_8_name', 'member_8_bio', 'instagram', 'facebook', 'website', 'other_link', 'video_url', 'duration', 'people_on_stage', 'sound_connections', 'flying_musicians', 'workshop_duration', 'workshop_capacity', 'workshop_audio', 'workshop_electricity', 'workshop_kw', 'stand_width_m', 'stand_depth_m', 'stand_electricity', 'stand_kw', 'other_needs', 'insurance_note', 'hygiene_note'];
const RECU_FICHIERS = [['contract_file', 'Contrat signé'], ['payment_proof', 'Preuve de paiement'], ['insurance_file', 'Attestation d’assurance'], ['hygiene_file', 'Justificatif d’hygiène']];

// Date limite des modifications. Réglage au format jj/mm/aaaa ou aaaa-mm-jj ; vide = sans limite.
function limiteModifAccueil_(pole) {
  const r = lireReglages_();
  const cle = pole === 'Artiste' ? 'modification_invite_limite_artiste' : (pole === 'Atelier' ? 'modification_invite_limite_atelier' : '');
  const brut = String((cle && String(r[cle] || '').trim()) || r.modification_invite_limite || '').trim();   // la date du pôle l'emporte sur la date générale
  if (!brut) return { passee: false, texte: '' };
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(brut), j, mo, a;
  if (m) { j = +m[1]; mo = +m[2]; a = +m[3]; } else { m = /^(\d{4})-(\d{2})-(\d{2})/.exec(brut); if (!m) return { passee: false, texte: '' }; a = +m[1]; mo = +m[2]; j = +m[3]; }
  const aujourdhui = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd');
  const limite = a + '-' + ('0' + mo).slice(-2) + '-' + ('0' + j).slice(-2);
  return { passee: aujourdhui > limite, texte: ('0' + j).slice(-2) + '/' + ('0' + mo).slice(-2) + '/' + a };
}
function accueilDonneesPropres_(a) {
  const o = {};
  if (a && typeof a === 'object' && !Array.isArray(a)) Object.keys(a).forEach(function (k) { if (/^[a-z_]{1,40}$/.test(k)) o[k] = clean_(a[k]).slice(0, 600); });
  return o;
}
// Ce que la personne a envoyé, en lecture seule, plus les données de l'accueil pour pré-remplir la modification. null si le dossier n'est pas encore reçu.
function dossierRecuResume_(d) {
  const tab = TABS[d.pole];
  if (!tab) return null;
  const ligne = existingRow_(classeur_(), tab, d.id);
  if (!ligne) return null;
  const colonnes = columnsFor_(tab), items = [];
  RECU_CLES.forEach(function (k) {
    const v = String(ligne[k] || '').trim();
    if (!v) return;
    const c = colonnes.filter(function (x) { return x.key === k; })[0];
    items.push({ key: k, label: c ? c.label : k, valeur: v.slice(0, 700) });
  });
  RECU_FICHIERS.forEach(function (f) { if (String(ligne[f[0]] || '').trim()) items.push({ key: f[0], label: f[1], valeur: 'reçu' }); });
  let donnees = {};
  try { donnees = JSON.parse(String(ligne.accueil_data || '{}')) || {}; } catch (err) { donnees = {}; }
  // v3.81 : les photos envoyées (déjà partageables par lien, comme dans la fiche) reviennent à la personne
  let photos = { principale: '', galerie: [], portraits: [] };
  try {
    if (ligne.drive_folder) { const ph = findPhotos_(folderFromUrl_(ligne.drive_folder)); photos = { principale: ph.featured || '', galerie: ph.gallery || [], portraits: ph.portraits || [] }; }
  } catch (errPh) { Logger.log('Résumé reçu : photos : ' + errPh.message); }
  const lim = limiteModifAccueil_(d.pole);
  return { date: String(ligne.timestamp || ''), photos: photos, items: items, accueil: String(ligne.accueil || ''), accueil_data: donnees, volants_manquant: d.pole === 'Artiste' && !String(ligne.flying_musicians || '').trim(), modifiable: ['Artiste', 'Atelier'].indexOf(d.pole) >= 0 && !lim.passee, limite: lim.texte, pole_accueil: ['Artiste', 'Atelier'].indexOf(d.pole) >= 0,
    contenu: contenuResume_(d, ligne, lim, photos),
    a_completer: (contenuModifiable_(d.pole) && aCompleterActif_(d.id)) ? champsAcompleter_(d.pole, ligne) : [] };
}
// =====================================================================
// 24. CHANGER DE PÔLE : ce qui passe, ce qui manque, compléter avec son lien personnel (v3.116)
// =====================================================================
// Les informations du dossier final demandées par pôle (le formulaire final pose ces questions) : une réponse vide = « à compléter ».
const CHAMPS_FINAL = {
  title_pro: { label: 'Ton titre ou ton activité', type: 'text' },
  artist_type: { label: 'Type d’artiste', type: 'type_artiste' },
  duration: { label: 'Durée de la prestation', type: 'text' },
  people_on_stage: { label: 'Nombre de personnes sur scène', type: 'number' },
  sound_connections: { label: 'Instruments, micros ou appareils à brancher à la sonorisation', type: 'textarea' },
  workshop_duration: { label: 'Durée de l’atelier', type: 'text' },
  workshop_capacity: { label: 'Participants maximum', type: 'number' },
  workshop_audio: { label: 'Micro / enceinte du festival', type: 'select', options: ['Non', 'Oui, un micro'] },
  workshop_electricity: { label: 'Électricité : appareils (écris « Non » si tu n’en as pas besoin)', type: 'textarea' },
  stand_width_m: { label: 'Largeur du stand (en m)', type: 'number' },
  stand_depth_m: { label: 'Profondeur du stand (en m)', type: 'number' },
  stand_electricity: { label: 'Électricité : appareils (écris « Non » si tu n’en as pas besoin)', type: 'textarea' },
  member_1_name: { label: 'Une personne du groupe : prénom et nom', type: 'text' },
  member_1_bio: { label: 'Une personne du groupe : bio', type: 'textarea' }
};
const REQUIS_POLE = {
  'Artiste': ['artist_type', 'duration', 'people_on_stage', 'sound_connections', 'member_1_name', 'member_1_bio'],
  'Atelier': ['title_pro', 'workshop_duration', 'workshop_capacity', 'workshop_audio', 'workshop_electricity', 'member_1_name', 'member_1_bio'],
  "L'Antre deux mondes": ['title_pro', 'stand_width_m', 'stand_depth_m', 'stand_electricity', 'member_1_name', 'member_1_bio'],
  'Bien-être': ['title_pro', 'stand_width_m', 'stand_depth_m', 'stand_electricity'],
  'Artisan': ['title_pro', 'stand_width_m', 'stand_depth_m', 'stand_electricity'],
  'Stand / Miam Miam': ['title_pro', 'stand_width_m', 'stand_depth_m', 'stand_electricity'],
  'Autre': ['title_pro', 'stand_width_m', 'stand_depth_m', 'stand_electricity']
};
const IGNORER_CHANGEMENT_POLE = ['category', 'submission_id', 'timestamp', 'drive_folder', 'media_folder', 'document_url', 'seo_title', 'post_excerpt', 'slug', 'consent', 'accueil', 'accueil_data'];
function valeurVide_(v) { return v === undefined || v === null || String(v).trim() === ''; }
// Questions du nouveau pôle sans réponse dans cette ligne (dans l'ordre du formulaire).
function champsAcompleter_(pole, ligne) {
  const cles = columnsFor_(TABS[pole]).map(function (c) { return c.key; });
  return (REQUIS_POLE[pole] || []).filter(function (k) { return cles.indexOf(k) >= 0 && valeurVide_(ligne[k]); }).map(function (k) {
    const f = CHAMPS_FINAL[k]; return { cle: k, label: f.label, type: f.type, options: f.options || null };
  });
}
function apercuChangementPole_(ligne, avant, nouveau) {
  const colsApres = columnsFor_(TABS[nouveau]), colsAvant = columnsFor_(TABS[avant]);
  const clesApres = colsApres.map(function (c) { return c.key; });
  const passe = {};
  clesApres.forEach(function (k) { if (Object.prototype.hasOwnProperty.call(ligne, k)) passe[k] = ligne[k]; });
  const perdus = [];
  colsAvant.forEach(function (c) {
    if (clesApres.indexOf(c.key) >= 0 || IGNORER_CHANGEMENT_POLE.indexOf(c.key) >= 0 || valeurVide_(ligne[c.key])) return;
    perdus.push({ cle: c.key, label: c.label, valeur: ligne[c.key] });
  });
  const manque = champsAcompleter_(nouveau, passe);
  return { passe: passe, perdus: perdus, manque: manque };
}
// Liste à puces des questions manquantes pour l'email « completer_pole ».
// Les questions à compléter ne s'affichent que si la référente a déplacé le dossier (Suivi « Dossier final » = À compléter).
function aCompleterActif_(id) { const s = trouverSuivi_(id); return !!s && String(s['Dossier final']) === 'À compléter'; }
function listeManquantTexte_(ligneSuivi) {
  try {
    const pole = String(ligneSuivi['Pôle']), l = existingRow_(classeur_(), TABS[pole], ligneSuivi['id']);
    return l ? champsAcompleter_(pole, l).map(function (m) { return '• ' + m.label; }).join('\n') : '';
  } catch (err) { return ''; }
}
// La personne complète, avec son lien personnel, les questions qui manquent pour son nouveau pôle.
function completerDossier_(data) {
  const d = dossierPourJeton_(clean_(data.token));
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  if (!contenuModifiable_(d.pole)) throw new Error('Rien à compléter pour ton pôle. Écris à ta référente.');
  const tab = TABS[d.pole], classeur = classeur_();
  const ligne = existingRow_(classeur, tab, d.id);
  if (!ligne) throw new Error("Ton dossier final n'est pas encore reçu : remplis-le d'abord.");
  const manque = aCompleterActif_(d.id) ? champsAcompleter_(d.pole, ligne) : [];
  if (!manque.length) throw new Error('Il n’y a plus rien à compléter. Merci !');
  const valeurs = (data.valeurs && typeof data.valeurs === 'object') ? data.valeurs : {};
  const maj = { submission_id: d.id }, changements = [];
  manque.forEach(function (m) {
    let v = clean_(valeurs[m.cle]).slice(0, m.type === 'textarea' ? 3000 : 300);
    if (!v) throw new Error('Réponds à : ' + m.label);
    if (m.type === 'select' && m.options.indexOf(v) < 0) throw new Error('Choisis une réponse pour : ' + m.label);
    if (m.type === 'number') {
      const n = parseFloat(v.replace(',', '.'));
      if (!(n > 0)) throw new Error('Écris un nombre pour : ' + m.label);
      v = String(n);
    }
    maj[m.cle] = v; changements.push([m.label, '', v]);
  });
  const verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  let documentUrl = '';
  try {
    updateExisting_(classeur, tab, maj);
    const f = creerOnglet_(classeur, ONGLET_MODIFS, ['Date', 'Id', 'Pôle', 'Projet', 'Champ', 'Avant', 'Après', 'Par'], []);
    const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
    changements.forEach(function (c) { f.appendRow([quand, String(d.id), String(d.pole), String(d.projet || ''), c[0], c[1], c[2], equipe ? String(equipe.qui || 'Équipe') : 'Participant']); });
    const fraiche = existingRow_(classeur, tab, d.id);
    try { documentUrl = createSummary_(folderFromUrl_(fraiche.drive_folder), fraiche, null, classeur, tab) || ''; } catch (errDoc) { Logger.log('Compléter : fiche : ' + errDoc.message); }
    if (documentUrl && documentUrl !== String(ligne.document_url || '')) {
      updateExisting_(classeur, tab, { submission_id: d.id, document_url: documentUrl });
      try { updateExisting_(classeur, 'Toutes les inscriptions', { submission_id: d.id, document_url: documentUrl }); } catch (errD) { /* rien */ }
    }
    // « Dossier final » repasse à « Reçu » une fois tout complété (cellule écrite par le script : aucun email n'est déclenché)
    const suivi = trouverSuivi_(d.id);
    if (suivi && String(suivi['Dossier final']) === 'À compléter' && !champsAcompleter_(d.pole, fraiche).length) feuilleSuivi_().getRange(suivi._row, SUIVI_HEADERS.indexOf('Dossier final') + 1).setValue('Reçu');
  } finally { verrou.releaseLock(); }
  memoVider_();
  if (!equipe) try { prevenirReferenteContenu_(d, changements, documentUrl || String(ligne.document_url || '')); } catch (errMail) { Logger.log('Compléter : email référente : ' + errMail.message); }
  return { ok: true, date: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), recu: dossierRecuResume_(d) };
}

// =====================================================================
// 23. MODIFIER SES TEXTES ET SES PHOTOS (v3.111)
// Après l'envoi du dossier final, la personne change ses textes et ses photos avec son lien personnel, jusqu'à la même date limite
// que l'invité (réglage « modification_invite_limite », réglable par pôle). Rien n'est supprimé : les anciennes photos vont dans
// « Photos/Anciennes photos ». Chaque changement est noté dans « Modifications dossier » (avant / après), la référente est prévenue,
// la fiche Google Doc est refaite. Le contrat et les autres documents ne se changent pas ici.
// =====================================================================
const MODIF_TEXTES = { name: ['Nom de l’artiste / du groupe', 200], post_title: ['Titre de la page', 200], duration: ['Durée de la prestation', 200], people_on_stage: ['Personnes sur scène', 50], sound_connections: ['Instruments / micros / appareils', 3000], other_needs: ['Autres besoins / contraintes', 3000], first_name: ['Prénom du contact', 100], last_name: ['Nom du contact', 100], phone: ['Téléphone', 40], email: ['Email', 200], post_content: ['Présentation', 5000], subtitle: ['Sous-titre', 200], bio: ['Bio', 5000], instagram: ['Instagram', 300], facebook: ['Facebook', 300], website: ['Site web', 300], other_link: ['Autre lien', 300], video_url: ['Vidéo', 300] };
const MODIF_GALERIE_MAX = 6;
const MODIF_MEMBRES_MAX = 8;
function contenuModifiable_(pole) { return !!TABS[pole] && pole !== 'Bénévole' && CATEGORIES.indexOf(pole) >= 0; }
// Ce que la page de modification a besoin de connaître : textes complets, membres, photos (avec leur identifiant Drive).
function contenuResume_(d, ligne, lim, photos) {
  if (!contenuModifiable_(d.pole)) return { possible: false };
  const textes = {};
  Object.keys(MODIF_TEXTES).forEach(function (k) { textes[k] = String(ligne[k] || '').trim().slice(0, MODIF_TEXTES[k][1]); });
  textes.flying_musicians = String(ligne.flying_musicians || '').trim();   // v3.118 : modifiable aussi (artistes)
  const membres = [];
  for (let n = 1; n <= MODIF_MEMBRES_MAX; n++) {
    const nom = String(ligne['member_' + n + '_name'] || '').trim();
    if (nom) membres.push({ n: n, nom: nom, bio: String(ligne['member_' + n + '_bio'] || '').trim().slice(0, 5000), portrait: (photos.portraits || [])[membres.length] || '' });
  }
  let dernier = 0;   // v3.118 : place libre pour ajouter des personnes (après la dernière remplie)
  for (let n = 1; n <= MODIF_MEMBRES_MAX; n++) if (String(ligne['member_' + n + '_name'] || '').trim()) dernier = n;
  return { possible: true, modifiable: !lim.passee, limite: lim.texte, textes: textes, membres: membres, artiste: d.pole === 'Artiste', galerie_max: MODIF_GALERIE_MAX,
    membres_ajout_max: MODIF_MEMBRES_MAX - dernier,
    presentation_min: PRESENTATION_MIN[d.pole] || 0 };
}
function imageJpegValide_(v) { return typeof v === 'string' && /^data:image\/jpeg;base64,/.test(v) && v.length > 200 && v.length < 4 * 1024 * 1024; }
// v3.119 : equipe = { d, qui } quand une référente modifie depuis le Portail (pas de lien, pas de date limite, pas d'email à la référente).
function modifierContenuDossier_(data, equipe) {
  const d = equipe ? equipe.d : dossierPourJeton_(clean_(data.token));
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  if (!contenuModifiable_(d.pole)) throw new Error("Cette modification n'est pas prévue pour ton pôle. Écris à ta référente.");
  const tab = TABS[d.pole], classeur = classeur_();
  const ligne = existingRow_(classeur, tab, d.id);
  if (!ligne) throw new Error("Ton dossier final n'est pas encore reçu : remplis-le d'abord.");
  const lim = limiteModifAccueil_(d.pole);
  if (lim.passee && !equipe) throw new Error('Les modifications sont closes depuis le ' + lim.texte + '. Écris à ta référente.');
  const textes = (data.textes && typeof data.textes === 'object') ? data.textes : {};
  const ph = (data.photos && typeof data.photos === 'object') ? data.photos : {};
  const changements = [], maj = { submission_id: d.id };
  // ---- 1. Tout est contrôlé AVANT de toucher à Drive ou au Sheet.
  Object.keys(MODIF_TEXTES).forEach(function (k) {
    if (!Object.prototype.hasOwnProperty.call(textes, k)) return;
    const v = clean_(textes[k]).slice(0, MODIF_TEXTES[k][1]), avant = String(ligne[k] || '').trim();
    if (v === avant) return;
    if (k === 'post_content') {
      const min = PRESENTATION_MIN[d.pole] || 0;
      if (!v) throw new Error('La présentation ne peut pas être vide.');
      if (min && v.length < min) throw new Error('La présentation doit faire au moins ' + min + ' caractères (elle en fait ' + v.length + ').');
    }
    if (k === 'bio' && !v && avant) throw new Error('La bio ne peut pas être vide.');
    if (k === 'name' && !v) throw new Error('Le nom de l’artiste ou du groupe ne peut pas être vide.');   // v3.118
    if (['first_name', 'last_name', 'phone', 'email'].indexOf(k) >= 0 && !v && avant) throw new Error(MODIF_TEXTES[k][0] + ' ne peut pas être vide.');
    if (k === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new Error('L’email n’est pas valide.');
    maj[k] = v; changements.push([MODIF_TEXTES[k][0], avant, v]);
  });
  // v3.118 : personnes du groupe. La personne peut modifier les bios, ajouter des personnes et en retirer.
  // Si quelqu'un est retiré, les places sont resserrées (1, 2, 3…) pour que les portraits restent dans l'ordre.
  const nomDe = function (n) { return String(ligne['member_' + n + '_name'] || '').trim(); };
  let dernier = 0;
  for (let n = 1; n <= MODIF_MEMBRES_MAX; n++) if (nomDe(n)) dernier = n;
  const retirer = (Array.isArray(textes.membres_retirer) ? textes.membres_retirer : []).map(function (x) { return parseInt(x, 10); })
    .filter(function (n, i, t) { return n >= 1 && n <= MODIF_MEMBRES_MAX && nomDe(n) && t.indexOf(n) === i; });
  const garde = [];
  for (let n = 1; n <= dernier; n++) if (nomDe(n) && retirer.indexOf(n) < 0) garde.push(n);
  const place = {};
  garde.forEach(function (n, i) { place[n] = retirer.length ? i + 1 : n; });
  const nouveaux = Array.isArray(textes.membres_nouveaux) ? textes.membres_nouveaux : [];
  const debutNouveaux = (retirer.length ? garde.length : dernier) + 1;
  if (debutNouveaux - 1 + nouveaux.length > MODIF_MEMBRES_MAX) throw new Error('Le groupe est limité à ' + MODIF_MEMBRES_MAX + ' personnes.');
  const bioFinale = {};
  if (Object.prototype.hasOwnProperty.call(textes, 'volants') && d.pole === 'Artiste') {   // v3.118 : musiciens volants
    const avantV = String(ligne.flying_musicians || '').trim(), vv = volantsReponseValide_(textes.volants);
    if (vv.erreur) throw new Error(vv.erreur);
    if (vv.texte !== avantV) { maj.flying_musicians = vv.texte; changements.push(['Musiciens volants', avantV, vv.texte]); }
  }
  const membresTextes = (textes.membres && typeof textes.membres === 'object') ? textes.membres : {};
  Object.keys(membresTextes).forEach(function (cle) {
    const n = parseInt(cle, 10);
    if (!(n >= 1 && n <= MODIF_MEMBRES_MAX) || !nomDe(n)) throw new Error('Cette personne ne fait pas partie du groupe.');
    if (retirer.indexOf(n) >= 0) return;
    const v = clean_(membresTextes[cle]).slice(0, 5000), avant = String(ligne['member_' + n + '_bio'] || '').trim();
    if (v === avant) return;
    if (!v) throw new Error('La bio de ' + nomDe(n) + ' ne peut pas être vide.');
    bioFinale[n] = v; changements.push(['Bio de ' + nomDe(n), avant, v]);
  });
  const nomsTextes = (textes.membres_noms && typeof textes.membres_noms === 'object') ? textes.membres_noms : {}, nomChange = {};
  Object.keys(nomsTextes).forEach(function (cle) {   // v3.118 : changer le nom d'une personne
    const n = parseInt(cle, 10);
    if (!(n >= 1 && n <= MODIF_MEMBRES_MAX) || !nomDe(n)) throw new Error('Cette personne ne fait pas partie du groupe.');
    if (retirer.indexOf(n) >= 0) return;
    const v = clean_(nomsTextes[cle]).slice(0, 120);
    if (!v) throw new Error('Le nom de ' + nomDe(n) + ' ne peut pas être vide.');
    if (v === nomDe(n)) return;
    nomChange[n] = v; changements.push(['Nom de ' + nomDe(n), nomDe(n), v]);
  });
  const nomApres = function (n) { return nomChange[n] !== undefined ? nomChange[n] : nomDe(n); };
  retirer.forEach(function (n) { changements.push(['Personne retirée : ' + nomDe(n), String(ligne['member_' + n + '_bio'] || '').trim(), '(retirée)']); });
  const nouveauxOk = nouveaux.map(function (x) {
    const nom = clean_(x && x.nom).slice(0, 120), bio = clean_(x && x.bio).slice(0, 5000);
    if (!nom) throw new Error('Écris le nom de la nouvelle personne.');
    if (!bio) throw new Error('Écris la bio de ' + nom + '.');
    changements.push(['Nouvelle personne : ' + nom, '', bio]);
    return { nom: nom, bio: bio };
  });
  const nomFinal = {};   // place finale -> nom (pour nommer les portraits)
  if (retirer.length) {
    garde.forEach(function (n) {
      const s = place[n]; nomFinal[s] = nomApres(n);
      maj['member_' + s + '_name'] = nomApres(n);
      maj['member_' + s + '_bio'] = bioFinale[n] !== undefined ? bioFinale[n] : String(ligne['member_' + n + '_bio'] || '');
      maj['member_' + s + '_portrait'] = String(ligne['member_' + n + '_portrait'] || '');
    });
  } else {
    garde.forEach(function (n) { nomFinal[n] = nomApres(n); if (nomChange[n] !== undefined) maj['member_' + n + '_name'] = nomChange[n]; if (bioFinale[n] !== undefined) maj['member_' + n + '_bio'] = bioFinale[n]; });
  }
  nouveauxOk.forEach(function (x, j) { const s = debutNouveaux + j; nomFinal[s] = x.nom; maj['member_' + s + '_name'] = x.nom; maj['member_' + s + '_bio'] = x.bio; maj['member_' + s + '_portrait'] = ''; });
  const totalFinal = debutNouveaux - 1 + nouveauxOk.length;
  if (retirer.length) for (let s = totalFinal + 1; s <= dernier; s++) { maj['member_' + s + '_name'] = ''; maj['member_' + s + '_bio'] = ''; maj['member_' + s + '_portrait'] = ''; }
  const principale = ph.principale ? String(ph.principale) : '';
  if (principale && !imageJpegValide_(principale)) throw new Error('La photo principale est illisible. Choisis-la à nouveau.');
  const garder = Array.isArray(ph.galerie_garder) ? ph.galerie_garder.map(String) : null;
  const ajouter = Array.isArray(ph.galerie_ajouter) ? ph.galerie_ajouter : [];
  ajouter.forEach(function (x) { if (!x || !imageJpegValide_(x.data)) throw new Error('Une photo de la galerie est illisible. Ajoute-la à nouveau.'); });
  const portraitsNouveaux = (Array.isArray(ph.portraits) ? ph.portraits : []).map(function (x) {
    let s = 0;
    if (x && x.nouveau !== undefined && x.nouveau !== null) { const j = parseInt(x.nouveau, 10); if (j >= 0 && j < nouveauxOk.length) s = debutNouveaux + j; }
    else { const n = parseInt(x && x.index, 10); if (n >= 1 && n <= MODIF_MEMBRES_MAX && nomDe(n) && retirer.indexOf(n) < 0) s = place[n]; }
    if (!s) throw new Error('Ce portrait ne correspond à aucune personne du groupe.');
    if (!imageJpegValide_(x.data)) throw new Error('Un portrait est illisible. Choisis-le à nouveau.');
    return { place: s, data: x.data, original: x.original };
  });
  const folder = folderFromUrl_(ligne.drive_folder);
  const photosDir = subfolder_(folder, 'Photos');
  const galerieDir = subfolder_(photosDir, 'Galerie');
  const actuels = filesIn_(photosDir, 'Galerie').filter(function (f) { return /\.jpe?g$/i.test(f.getName()); })
    .sort(function (a, b) { return a.getName().localeCompare(b.getName(), 'fr', { numeric: true }); });
  const idsActuels = actuels.map(function (f) { return f.getId(); });
  let gardes = actuels, retires = [];
  if (garder) {
    garder.forEach(function (id) { if (idsActuels.indexOf(id) < 0) throw new Error('Une photo de la galerie n’existe plus. Recharge la page.'); });
    gardes = actuels.filter(function (f) { return garder.indexOf(f.getId()) >= 0; });
    retires = actuels.filter(function (f) { return garder.indexOf(f.getId()) < 0; });
  }
  if (gardes.length + ajouter.length > MODIF_GALERIE_MAX) throw new Error('La galerie est limitée à ' + MODIF_GALERIE_MAX + ' photos.');
  if (!changements.length && !principale && !ajouter.length && !retires.length && !portraitsNouveaux.length) throw new Error("Tu n'as rien changé.");
  // ---- 2. Écriture
  const verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  let documentUrl = '';
  try {
    const archive = subfolder_(photosDir, 'Anciennes photos');
    const originaux = subfolder_(folder, 'Originaux');
    const horodatage = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyyMMdd-HHmmss');
    const archiver = function (f) { f.setName(horodatage + '-' + f.getName()); f.moveTo(archive); };
    const nomPhoto = slug_(ligne.name).substring(0, 40);
    if (principale) {
      filesIn_(photosDir).filter(function (f) { return /-principale\.jpe?g$/i.test(f.getName()); }).forEach(archiver);
      const neuve = saveData_(photosDir, principale, nomPhoto + '-principale.jpg', 'image/jpeg');
      maj.featured_image = neuve.link;
      if (ph.principale_originale && imageJpegValide_(ph.principale_originale)) {
        filesIn_(originaux).filter(function (f) { return /-originale-1\.jpe?g$/i.test(f.getName()); }).forEach(archiver);
        saveData_(originaux, ph.principale_originale, nomPhoto + '-originale-1.jpg', 'image/jpeg');
      }
      changements.push(['Photo principale', 'ancienne photo gardée dans Photos/Anciennes photos', 'nouvelle photo']);
    }
    if (retires.length || ajouter.length) {
      const formatsAvant = String(ligne.gallery_formats || '').split(' | ');
      const formats = gardes.map(function (f) { const i = idsActuels.indexOf(f.getId()); return formatsAvant[i] || 'square'; });
      let suivant = 2;
      actuels.forEach(function (f) { const m = /-photo-(\d+)\.jpe?g$/i.exec(f.getName()); if (m) suivant = Math.max(suivant, parseInt(m[1], 10) + 1); });
      retires.forEach(archiver);
      ajouter.forEach(function (x) {
        const numero = suivant++;
        saveData_(galerieDir, x.data, nomPhoto + '-photo-' + numero + '.jpg', 'image/jpeg');
        if (x.original && imageJpegValide_(x.original)) saveData_(originaux, x.original, nomPhoto + '-originale-' + numero + '.jpg', 'image/jpeg');
        formats.push(['square', 'vertical', 'horizontal'].indexOf(clean_(x.format)) >= 0 ? clean_(x.format) : 'square');
      });
      const role = clean_(ligne.artist_type) || clean_(ligne.title_pro) || roleByCategory_(d.pole);
      maj.gallery_formats = formats.join(' | ');
      maj.alt_gallery = formats.map(function (f, i) { return ligne.name + ', ' + role + ' au ' + FESTIVAL + ' - photo ' + (i + 2); }).join(' | ');
      changements.push(['Galerie', actuels.length + ' photo(s)' + (retires.length ? ', ' + retires.length + ' retirée(s) (gardées dans Photos/Anciennes photos)' : ''), formats.length + ' photo(s)' + (ajouter.length ? ', ' + ajouter.length + ' ajoutée(s)' : '')]);
    }
    if (retirer.length) {   // portraits des personnes retirées : archivés ; les autres sont renumérotés selon leur nouvelle place
      const portraitsDir = subfolder_(photosDir, 'Portraits');
      const dansPortraits = filesIn_(portraitsDir), dansOriginaux = filesIn_(originaux);
      const de = function (liste, motif, n) { return liste.filter(function (f) { return new RegExp('-' + motif + '-' + n + '\\.jpe?g$', 'i').test(f.getName()); }); };
      retirer.forEach(function (n) { de(dansPortraits, 'portrait', n).concat(de(dansOriginaux, 'portrait-original', n)).forEach(archiver); });
      garde.forEach(function (n) {
        if (place[n] === n) return;
        de(dansPortraits, 'portrait', n).forEach(function (f) { f.setName(f.getName().replace(/-portrait-\d+(\.jpe?g)$/i, '-portrait-' + place[n] + '$1')); });
        de(dansOriginaux, 'portrait-original', n).forEach(function (f) { f.setName(f.getName().replace(/-portrait-original-\d+(\.jpe?g)$/i, '-portrait-original-' + place[n] + '$1')); });
      });
    }
    if (portraitsNouveaux.length) {
      const portraitsDir = subfolder_(photosDir, 'Portraits');
      portraitsNouveaux.forEach(function (x) {
        const n = x.place, nomPers = String(nomFinal[n] || '');
        filesIn_(portraitsDir).filter(function (f) { return new RegExp('-portrait-' + n + '\\.jpe?g$', 'i').test(f.getName()); }).forEach(archiver);
        const neuf = saveData_(portraitsDir, x.data, slug_(nomPers).substring(0, 40) + '-portrait-' + n + '.jpg', 'image/jpeg');
        maj['member_' + n + '_portrait'] = neuf.link;
        if (x.original && imageJpegValide_(x.original)) {
          filesIn_(originaux).filter(function (f) { return new RegExp('-portrait-original-' + n + '\\.jpe?g$', 'i').test(f.getName()); }).forEach(archiver);
          saveData_(originaux, x.original, slug_(nomPers).substring(0, 40) + '-portrait-original-' + n + '.jpg', 'image/jpeg');
        }
        changements.push(['Portrait de ' + nomPers, 'ancien portrait gardé dans Photos/Anciennes photos', 'nouveau portrait']);
      });
    }
    updateExisting_(classeur, tab, maj);
    try { updateExisting_(classeur, 'Toutes les inscriptions', maj); } catch (errToutes) { Logger.log('Modif contenu : Toutes les inscriptions : ' + errToutes.message); }
    const versSuivi = [['name', 'Projet'], ['first_name', 'Prénom'], ['last_name', 'Nom'], ['email', 'Email']].filter(function (x) { return maj[x[0]] !== undefined; });
    if (versSuivi.length) {   // v3.118 : le nom, le contact et l'email suivent dans le Suivi
      try { const sv = trouverSuivi_(d.id); if (sv && sv._row) versSuivi.forEach(function (x) { feuilleSuivi_().getRange(sv._row, SUIVI_HEADERS.indexOf(x[1]) + 1).setValue(maj[x[0]]); }); } catch (errS) { Logger.log('Modif contenu : Suivi : ' + errS.message); }
    }
    const f = creerOnglet_(classeur, ONGLET_MODIFS, ['Date', 'Id', 'Pôle', 'Projet', 'Champ', 'Avant', 'Après', 'Par'], []);
    const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
    changements.forEach(function (c) { f.appendRow([quand, String(d.id), String(d.pole), String(d.projet || ''), c[0], c[1], c[2], equipe ? String(equipe.qui || 'Équipe') : 'Participant']); });
    // la fiche Google Doc est refaite avec ce qui est maintenant dans le Sheet et dans Drive
    const fraiche = existingRow_(classeur, tab, d.id);
    try { documentUrl = createSummary_(folder, fraiche, null, classeur, tab) || ''; } catch (errDoc) { Logger.log('Modif contenu : fiche : ' + errDoc.message); }
    if (documentUrl && documentUrl !== String(ligne.document_url || '')) {
      updateExisting_(classeur, tab, { submission_id: d.id, document_url: documentUrl });
      try { updateExisting_(classeur, 'Toutes les inscriptions', { submission_id: d.id, document_url: documentUrl }); } catch (errD) { /* rien */ }
    }
    try { mediaSynchroniserDossier_(folder, fraiche, d.pole); } catch (errMedia) { Logger.log('Modif contenu : médias : ' + errMedia.message); }
  } finally { verrou.releaseLock(); }
  if (!equipe) try { prevenirReferenteContenu_(d, changements, documentUrl || String(ligne.document_url || '')); } catch (errMail) { Logger.log('Modif contenu : email référente : ' + errMail.message); }
  return { ok: true, date: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), fiche_refaite: !!documentUrl, recu: dossierRecuResume_(d) };
}
function prevenirReferenteContenu_(d, changements, urlFiche) {
  if (!changements.length) return;
  const reglages = lireReglages_(), reel = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const p = lirePole_(d.pole) || {};
  const vers = String(p.email_referent || '').split(/[,;]/).map(function (x) { return x.trim(); }).filter(Boolean);
  if (!vers.length || MailApp.getRemainingDailyQuota() < 1) return;
  const coupe = function (t) { t = String(t || '(vide)'); return t.length > 400 ? t.slice(0, 400) + '…' : t; };
  const corps = 'Bonjour,\n\n' + (d.projet || ((d.prenom || '') + ' ' + (d.nom || '')).trim() || 'Un participant') + ' (' + d.pole + ') a modifié son dossier. Rien n\'est supprimé : les anciennes photos sont dans Photos / Anciennes photos.\n\n' +
    changements.map(function (c) { return '• ' + c[0] + '\n  Avant : ' + coupe(c[1]) + '\n  Après : ' + coupe(c[2]); }).join('\n\n') +
    (urlFiche ? '\n\nLa fiche a été refaite : ' + urlFiche : '') + '\n\nLe détail est dans l\'onglet « ' + ONGLET_MODIFS + ' » du Sheet.\n';
  envoyerMail_({ to: reel ? vers.join(',') : (reglages.email_test || Session.getEffectiveUser().getEmail()), subject: (reel ? '' : '[TEST pour ' + vers.join(', ') + '] ') + 'Dossier modifié : ' + (d.projet || d.pole), body: corps, name: reglages.nom_expediteur || FESTIVAL });
}
// v3.91 : la question des musiciens volants, pour un dossier déjà reçu (lien personnel). Une seule réponse : des musiciens, ou « Aucun ».
function volantsReponseValide_(v) {
  const texte = clean_(v);
  if (!texte) return { erreur: 'Réponds à la question : choisis des musiciens, ou « Aucun ».' };
  const morceaux = texte.split(/\s*,\s*(?=Simon|Brice|Tainan|Férenz|Sito|Aucun)/);
  if (morceaux.indexOf('Aucun') >= 0 && morceaux.length > 1) return { erreur: '« Aucun » ne se choisit pas avec des musiciens.' };
  return { texte: texte.slice(0, 500) };
}
function modifierVolantsDossier_(data) {
  const d = dossierPourJeton_(clean_(data.token));
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  if (d.pole !== 'Artiste') throw new Error("Cette question ne concerne que les artistes.");
  const tab = TABS[d.pole];
  const classeur = classeur_();
  const ligne = existingRow_(classeur, tab, d.id);
  if (!ligne) throw new Error("Ton dossier final n'est pas encore reçu : remplis-le d'abord.");
  const v = volantsReponseValide_(data.volants);
  if (v.erreur) throw new Error(v.erreur);
  const avant = String(ligne.flying_musicians || '');
  const verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  try {
    updateExisting_(classeur, tab, { submission_id: d.id, flying_musicians: v.texte });
    const f = creerOnglet_(classeur, ONGLET_MODIFS, ['Date', 'Id', 'Pôle', 'Projet', 'Champ', 'Avant', 'Après', 'Par'], []);
    f.appendRow([Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), String(d.id), String(d.pole), String(d.projet || ''), 'Musiciens volants', avant, v.texte, 'Participant']);
  } finally { verrou.releaseLock(); }
  return { ok: true, volants: v.texte, date: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm') };
}
function modifierAccueilDossier_(data) {
  const d = dossierPourJeton_(clean_(data.token));
  if (!d) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
  if (['Artiste', 'Atelier'].indexOf(d.pole) < 0) throw new Error("Cette modification n'est pas prévue pour ton pôle. Écris à ta référente.");
  const tab = TABS[d.pole];
  if (!existingRow_(classeur_(), tab, d.id)) throw new Error("Ton dossier final n'est pas encore reçu : remplis-le d'abord.");
  const lim = limiteModifAccueil_(d.pole);
  if (lim.passee) throw new Error('Les modifications sont closes depuis le ' + lim.texte + '. Écris à ta référente.');
  const r = accueilEcrire_(d.id, d.pole, tab, String(d.projet || ''), data.accueil, 'Participant');
  try { prevenirReferenteModif_(d, r.avant, r.accueil); } catch (err) { Logger.log('Modification accueil : email référente : ' + err.message); }
  return { ok: true, accueil: r.accueil, accueil_data: r.accueil_data, date: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm') };
}
// Écrit l'accueil et l'invité d'un dossier reçu (texte lisible + données du formulaire) et garde l'avant / après dans « Modifications dossier ».
function accueilEcrire_(id, pole, tab, projet, accueil, qui) {
  const classeur = classeur_();
  const ligne = existingRow_(classeur, tab, id);
  if (!ligne) throw new Error("Le dossier final n'est pas encore reçu.");
  const verif = verifierAccueil_(pole, accueil);
  if (verif.erreur) throw new Error(verif.erreur);
  const avant = String(ligne.accueil || ''), propre = accueilDonneesPropres_(accueil);
  const verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  try {
    updateExisting_(classeur, tab, { submission_id: id, accueil: verif.texte, accueil_data: JSON.stringify(propre) });
    const f = creerOnglet_(classeur, ONGLET_MODIFS, ['Date', 'Id', 'Pôle', 'Projet', 'Champ', 'Avant', 'Après', 'Par'], []);
    f.appendRow([Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), String(id), String(pole), String(projet || ''), 'Accueil et invité', avant, verif.texte, qui === 'Équipe' && typeof EQ_AUTEUR !== 'undefined' && EQ_AUTEUR ? EQ_AUTEUR : qui]);
  } finally { verrou.releaseLock(); }
  return { avant: avant, accueil: verif.texte, accueil_data: propre };
}
function prevenirReferenteModif_(d, avant, apres) {
  if (avant === apres) return;
  const reglages = lireReglages_(), reel = String(reglages.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const p = lirePole_(d.pole) || {};
  const vers = String(p.email_referent || '').split(/[,;]/).map(function (s) { return s.trim(); }).filter(Boolean);
  if (!vers.length || MailApp.getRemainingDailyQuota() < 1) return;
  const corps = 'Bonjour,\n\n' + (d.projet || ((d.prenom || '') + ' ' + (d.nom || '')).trim() || 'Un participant') + ' (' + d.pole + ') a modifié son accueil et son invité.\n\nAvant :\n' + (avant || '(vide)') + '\n\nAprès :\n' + apres + '\n\nL\'historique est dans l\'onglet « ' + ONGLET_MODIFS + ' ».';
  envoyerMail_({ to: reel ? vers.join(',') : (reglages.email_test || Session.getEffectiveUser().getEmail()), subject: (reel ? '' : '[TEST pour ' + vers.join(', ') + '] ') + 'Invité modifié : ' + (d.projet || d.pole), body: corps, name: reglages.nom_expediteur || FESTIVAL });
}


// =====================================================================
// 23. DOSSIER MÉDIAS (v3.75) : une COPIE des photos et une fiche média sans données privées, pour la personne qui fait les posts.
// Rien n'est partagé par le script : Holly partage elle-même le dossier « Médias » (lecture seule). Les dossiers des participants ne sont pas touchés.
// Structure : Médias / Artistes / <même nom que le dossier du participant> / Fiche média + Photos (recadrées) + Originaux
// =====================================================================
function mediaRacine_() { return subfolder_(racineEdition_(), 'Médias'); }
// Copie miroir : ce qui est dans « source » (et ses sous-dossiers voulus) se retrouve dans « cible », le reste de « cible » est retiré.
function mediaMiroir_(source, cible, avecSousDossiers) {
  const voulus = {};
  const it = source.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (!/^image\//.test(f.getMimeType())) continue;
    voulus[f.getName()] = true;
    const deja = cible.getFilesByName(f.getName());
    let copier = true;
    while (deja.hasNext()) {
      const c = deja.next();
      if (c.getSize() === f.getSize() && c.getLastUpdated().getTime() >= f.getLastUpdated().getTime()) copier = false; else c.setTrashed(true);
    }
    if (copier) f.makeCopy(f.getName(), cible);
  }
  (avecSousDossiers || []).forEach(function (nom) {
    const sd = source.getFoldersByName(nom);
    if (sd.hasNext()) mediaMiroir_(sd.next(), subfolder_(cible, nom), []);
  });
  const ex = cible.getFiles();
  while (ex.hasNext()) { const c = ex.next(); if (!voulus[c.getName()] && /^image\//.test(c.getMimeType())) c.setTrashed(true); }
}
// Fiche média : présentation, bio, équipe, liens, galerie. Rien de privé (ni email, ni téléphone, ni technique, ni lien vers le dossier ; le SEO y est, c'est du texte public).
function mediaFiche_(personneDossier, row, assets) {
  const titre = 'Fiche média - ' + row.name;
  const r = existingDoc_(personneDossier, 'Fiche média', titre);
  const doc = r.doc, body = doc.getBody();
  docSetup_(body);
  docHero_(body, FESTIVAL.toUpperCase() + '  ·  FICHE MÉDIA' + (row.artist_type ? '  ·  ' + String(row.artist_type).toUpperCase() : ''), row.post_title || row.name, row.subtitle, row.category);
  if (assets.featured) { try { docFeatured_(body, assets.featured); docSpacer_(body, 6); } catch (e) { /* photo illisible : la fiche reste */ } }
  docSection_(body, 'INFORMATIONS SEO / RÉFÉRENCEMENT', DOC_COLORS.teal);
  docInfo_(body, [
    ['Mot-clé principal', row.category === 'Artiste' ? row.name : row.title_pro || row.name],
    ['Mot-clé secondaire', row.artist_type],
    ['Titre SEO', row.seo_title],
    ['Slug', row.slug],
    ['Méta description', row.post_excerpt],
    ['Texte alternatif de la photo principale', row.alt_text || row.name + ' au ' + FESTIVAL]
  ]);
  if (row.post_content) { docSection_(body, 'PRÉSENTATION'); docBodyText_(body, row.post_content); }
  if (row.bio) { docSection_(body, 'BIO'); docBodyText_(body, row.bio); }
  for (let i = 1; i <= 8; i++) {
    if (!row['member_' + i + '_name']) continue;
    if (i === 1 || !row['member_' + (i - 1) + '_name']) docSection_(body, 'PERSONNES');
    docPersonCard_(body, i, row['member_' + i + '_name'], row['member_' + i + '_bio'], assets.portraits[i - 1]);
  }
  const liens = [['Instagram', 'instagram'], ['Facebook', 'facebook'], ['Site web', 'website'], ['Autre lien', 'other_link'], ['Vidéo', 'video_url']].filter(function (p) { return row[p[1]]; });
  if (liens.length) { docSection_(body, 'LIENS'); liens.forEach(function (p) { docLinkLine_(body, p[0], row[p[1]]); }); }
  if (assets.gallery.length) { docSection_(body, 'GALERIE'); docGallery_(body, assets.gallery.slice(0, 6)); }
  doc.saveAndClose();
  if (r.isNew) DriveApp.getFileById(doc.getId()).moveTo(personneDossier);
  return doc.getUrl();
}
// Un participant : dossier d'origine (folder) + ligne du Sheet (row, avec category).
function mediaSynchroniserDossier_(folder, row, category) {
  const assets = findPhotos_(folder);
  if (!assets.featured && !assets.gallery.length) return { ok: false, raison: 'pas de photo' };
  const parPole = subfolder_(mediaRacine_(), TABS[category] || category);
  const personne = subfolder_(parPole, folder.getName());
  const photosSrc = folder.getFoldersByName('Photos'), origSrc = folder.getFoldersByName('Originaux');
  if (photosSrc.hasNext()) mediaMiroir_(photosSrc.next(), subfolder_(personne, 'Photos'), ['Galerie', 'Portraits']);
  if (origSrc.hasNext()) mediaMiroir_(origSrc.next(), subfolder_(personne, 'Originaux'), []);
  // v3.95 : on note le lien du dossier Médias dans la colonne « Dossier Médias » (rien d'autre n'est modifié, aucun partage).
  // Fait avant la fiche média : le dossier existe déjà, même si la fiche échoue.
  try { mediaLienEnregistrer_(classeur_(), TABS[category] || category, row.submission_id, personne.getUrl()); } catch (errLien) { Logger.log('Lien Médias : ' + errLien.message); }
  mediaFiche_(personne, row, assets);
  return { ok: true };
}
// v3.95 : écrit le lien dans la seule cellule « Dossier Médias » de la ligne (retrouvée par sa référence). Renvoie true si c'est noté.
function mediaLienEnregistrer_(classeur, tab, submissionId, url) {
  if (!tab || !submissionId || !url) return false;
  const f = classeur.getSheetByName(tab); if (!f || f.getLastRow() < 2) return false;
  const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0];
  const cMedia = entetes.indexOf('Dossier Médias') + 1, cId = entetes.indexOf('Référence d’inscription') + 1;
  if (!cMedia || !cId) return false;
  const ids = f.getRange(2, cId, f.getLastRow() - 1, 1).getValues();
  const k = ids.findIndex(function (v) { return String(v[0]) === String(submissionId); });
  if (k < 0) return false;
  const cellule = f.getRange(k + 2, cMedia);
  if (String(cellule.getValue()) === String(url)) return true;
  cellule.setNumberFormat('@'); cellule.setValue(url);
  return true;
}
// v3.95 : remplit « Dossier Médias » pour les dossiers déjà reçus. Lecture seule sur Drive : on retrouve le dossier Médias par son nom, on ne crée rien, on ne change aucun partage.
// Lancée par installerPortail ; peut aussi être lancée à la main.
function remplirDossiersMedias() {
  const debut = Date.now(), classeur = classeur_();
  let notes = 0, introuvables = 0, restants = 0;
  CATEGORIES.forEach(function (pole) {
    const tab = TABS[pole]; if (!tab) return;
    if (!classeur.getSheetByName(tab)) return;
    ensureSheet_(classeur, tab);   // ajoute la colonne « Dossier Médias » si elle manque (les données se replacent par titre de colonne)
    const f = classeur.getSheetByName(tab); if (f.getLastRow() < 2) return;
    const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0];
    const cDrive = entetes.indexOf('Dossier Drive'), cMedia = entetes.indexOf('Dossier Médias'), cId = entetes.indexOf('Référence d’inscription');
    if (cDrive < 0 || cMedia < 0 || cId < 0) return;
    const lignes = f.getRange(2, 1, f.getLastRow() - 1, entetes.length).getValues();
    lignes.forEach(function (l) {
      if (!l[cId] || !l[cDrive] || String(l[cMedia] || '').trim()) return;
      if (Date.now() - debut > 270000) { restants++; return; }
      try {
        const nom = folderFromUrl_(String(l[cDrive])).getName();
        const id = mediaDossierTrouver_(nom, pole);
        if (!id) { introuvables++; return; }
        if (mediaLienEnregistrer_(classeur, tab, String(l[cId]), 'https://drive.google.com/drive/folders/' + id)) notes++;
      } catch (err) { Logger.log('Dossier Médias : ' + err.message); introuvables++; }
    });
  });
  Logger.log('Dossier Médias : ' + notes + ' liens notés, ' + introuvables + ' sans dossier Médias, ' + restants + ' restants (relancer la fonction).');
  return { notes: notes, introuvables: introuvables, restants: restants };
}
// Retrouve le dossier média d'un participant (pour le retirer à la corbeille). Renvoie l'id ou ''.
function mediaDossierTrouver_(nomDossier, category) {
  try {
    const racine = racineEdition_().getFoldersByName('Médias');
    if (!racine.hasNext()) return '';
    const pole = racine.next().getFoldersByName(TABS[category] || category);
    if (!pole.hasNext()) return '';
    const p = pole.next().getFoldersByName(nomDossier);
    return p.hasNext() ? p.next().getId() : '';
  } catch (err) { return ''; }
}
// Tous les dossiers déjà reçus (à lancer à la main ; reprend là où il s'est arrêté si le temps manque).
function synchroniserMedias() {
  const debut = Date.now(), classeur = classeur_();
  let faits = 0, restants = 0, sans = 0;
  CATEGORIES.forEach(function (pole) {
    const tab = TABS[pole]; if (!tab) return;
    const f = classeur.getSheetByName(tab); if (!f || f.getLastRow() < 2) return;
    const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0];
    const lignes = f.getRange(2, 1, f.getLastRow() - 1, entetes.length).getValues();
    const idCol = entetes.indexOf('Référence d’inscription');
    lignes.forEach(function (l) {
      if (!l[idCol]) return;
      if (Date.now() - debut > 270000) { restants++; return; }
      try {
        const ligne = existingRow_(classeur, tab, String(l[idCol]));
        if (!ligne || !ligne.drive_folder) { sans++; return; }
        ligne.category = ligne.category || pole;
        const r = mediaSynchroniserDossier_(folderFromUrl_(ligne.drive_folder), ligne, pole);
        if (r.ok) faits++; else sans++;
      } catch (err) { Logger.log('Médias : ' + err.message); sans++; }
    });
  });
  Logger.log('Médias : ' + faits + ' dossiers à jour, ' + sans + ' sans photo ou en erreur, ' + restants + ' restants (relancer la fonction).');
  return { faits: faits, sans: sans, restants: restants };
}
