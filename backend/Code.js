/**

 * FESTIVAL MANTRA JOIE 2027

 * Inscriptions, bénévoles, photos et besoins techniques.

 *

 * INSTALLATION

 * 1. Coller ce code dans le nouveau projet Apps Script du Sheet 2027.

 * 2. Exécuter initialiser2027 et accepter les autorisations Google.

 * 3. Déployer comme application Web, exécutée en tant que propriétaire.

 * 4. Reporter la nouvelle URL /exec dans le formulaire HTML.

 *

 * Les identifiants du Sheet et du dossier 2027 sont déjà renseignés.

 */



// =====================================================================

// 01. RÉGLAGES DE L’ÉDITION

// =====================================================================

const FESTIVAL = 'Mon Festival 2027';

const ACCESS_CODE = 'CODE-A-CHANGER';

const ROOT_FOLDER_ID = 'ID-DU-DOSSIER-DRIVE';

const SHEET_ID = 'ID-DU-SHEET';

// ---- Éditions : chaque édition a son Sheet et son dossier Drive. Le script, les comptes, le mot de passe administrateur et les options sont ceux du CLIENT.
// La liste est gardée dans les propriétés du script (pas dans un onglet que le client peut modifier). L'édition 1 vient toujours des deux constantes ci-dessus.
const EDITION_UN = 'e1';
let EDITION_COURANTE = null;   // l'édition sur laquelle travaille CETTE exécution (chaque appel la choisit au départ)
function editionsLire_() {
  let stock = [];
  try { stock = JSON.parse(PropertiesService.getScriptProperties().getProperty('editions') || '[]'); } catch (err) { stock = []; }
  const un = Object.assign({ id: EDITION_UN, nom: String(FESTIVAL), statut: 'ouverte', creee: '' }, stock.filter(function (x) { return x.id === EDITION_UN; })[0] || {}, { id: EDITION_UN, sheetId: SHEET_ID, folderId: ROOT_FOLDER_ID });
  return [un].concat(stock.filter(function (x) { return x.id !== EDITION_UN; }));
}
function editionsEcrire_(liste) {
  const texte = JSON.stringify(liste);
  if (texte.length > 8500) throw new Error('Trop d’éditions dans la liste : archive ou supprime les plus anciennes.');
  PropertiesService.getScriptProperties().setProperty('editions', texte);
}
function editionParDefaut_() {
  const ouvertes = editionsLire_().filter(function (x) { return x.statut === 'ouverte'; });
  return ouvertes.length === 1 ? ouvertes[0] : editionsLire_()[0];
}
function edition_() { return EDITION_COURANTE || editionsLire_()[0]; }
// Choisit l'édition de cet appel. Un identifiant vide : la valeur par défaut qu'on donne (l'édition 1 pour les anciens liens).
function choisirEdition_(id, parDefaut) {
  const liste = editionsLire_();
  let choisie = null;
  if (String(id || '').trim()) {
    choisie = liste.filter(function (x) { return x.id === String(id).trim(); })[0];
    if (!choisie) throw new Error('Édition inconnue. Demande un lien à jour.');
  } else choisie = parDefaut === 'ouverte' ? editionParDefaut_() : liste[0];
  if (!EDITION_COURANTE || EDITION_COURANTE.id !== choisie.id) { EDITION_COURANTE = choisie; memoDebut_(); }
  return choisie;
}
// ---- Options premium : un interrupteur par fonction, au niveau du CLIENT. Elles sont gardées dans les propriétés du script, pas dans un onglet du Sheet :
// le client ne peut pas les modifier lui-même, et le serveur les vérifie (cacher un bouton ne suffirait pas).
const OPTIONS_PREMIUM = [
  { cle: 'bilingue', nom: 'Formulaires bilingues FR / EN', construit: true },
  { cle: 'connexion_pole', nom: 'Connexion par pôle pour les référentes', construit: true },
  { cle: 'recap', nom: 'Récap quotidien aux référentes', construit: true },
  { cle: 'personnalisation', nom: 'Personnalisation visuelle (logo et grande image)', construit: true },
  { cle: 'exports_filtres', nom: 'Exports filtrés (CSV de la liste filtrée)', construit: true },
  { cle: 'inviter', nom: 'Inviter à nouveau', construit: true },
  { cle: 'stats', nom: 'Tableau de statistiques', construit: false },
  { cle: 'rappels_documents', nom: 'Rappels automatiques des documents manquants', construit: false },
  { cle: 'support', nom: 'Support prioritaire (pour mémoire)', construit: false }
];
function optionsLire_() {   // v3.113 : lues une seule fois par exécution (les écritures d'options vident MEMO.options)
  if (MEMO.options === undefined) { try { MEMO.options = JSON.parse(PropertiesService.getScriptProperties().getProperty('options') || '{}'); } catch (err) { MEMO.options = {}; } }
  return MEMO.options;
}
// Une option jamais réglée est ACTIVE : le Portail déjà en service ne perd rien. Chez un nouveau client, on coupe ce qui n'est pas vendu.
function optionActive_(cle) { const o = optionsLire_(); return o[cle] === undefined ? true : !!o[cle]; }
function optionsEtat_() { return OPTIONS_PREMIUM.map(function (x) { return { cle: x.cle, nom: x.nom, construit: x.construit, actif: optionActive_(x.cle) }; }); }
function optionsActives_() { const sortie = {}; OPTIONS_PREMIUM.forEach(function (x) { sortie[x.cle] = optionActive_(x.cle); }); return sortie; }
// ---- Licence : date de fin par client, rappel dans l'administration, et une mise en pause (à la main) si c'est impayé.
function licenceLire_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('licence') || '{}'); } catch (err) { return {}; } }
function licenceEtat_() {
  const l = licenceLire_(), pause = l.pause === true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(l.fin || ''))) return { definie: false, client: String(l.client || ''), pause: pause };
  const fin = new Date(l.fin + 'T23:59:59'), jours = Math.ceil((fin.getTime() - Date.now()) / 86400000);
  return { definie: true, client: String(l.client || ''), fin: l.fin, jours: jours, expiree: jours < 0, bientot: jours >= 0 && jours <= 30, pause: pause };
}
function portailEnPause_() { return licenceLire_().pause === true; }
function racineEdition_() { return DriveApp.getFolderById(edition_().folderId); }
function paramEdition_() { return edition_().id === EDITION_UN ? '' : 'e=' + edition_().id; }
// Une clé de propriété ou de cache qui appartient à UNE édition : l'édition 1 garde ses clés d'avant (rien ne bouge pour Mantra Joie).
function cleProp_(k) { return edition_().id === EDITION_UN ? k : k + '__' + edition_().id; }
function clesDeEdition_(props, prefixes) {
  const fin = edition_().id === EDITION_UN ? null : '__' + edition_().id;
  return props.getKeys().filter(function (k) {
    if (fin) return k.slice(-fin.length) === fin && prefixes.test(k);
    return k.indexOf('__') < 0 && prefixes.test(k);
  });
}

const VERSION = 'v3.121-2027';

const CATEGORIES = ['Artiste', 'Atelier', 'Bien-être', 'Artisan', "L'Antre deux mondes", 'Stand / Miam Miam', 'Autre'];

const TABS = {

  'Artiste': 'Artistes', 'Atelier': 'Ateliers', 'Bien-être': 'Bien-être',

  'Artisan': 'Artisanat', "L'Antre deux mondes": 'Antre deux mondes',

  'Stand / Miam Miam': 'Miam Miam', 'Autre': 'Autres', 'Bénévole': 'Bénévoles'

};

// =====================================================================

// 02. COLONNES : ordre, libellés et largeur

// Les clés sont utilisées par le code. Les libellés s’affichent dans Sheets.

// =====================================================================

const COLUMNS = [

  { key: "category", label: "Catégorie", group: "contact", width: 160 },

  { key: "name", label: "Artiste / groupe / stand", group: "contact", width: 240 },

  { key: "phone", label: "Téléphone", group: "contact", width: 160 },

  { key: "email", label: "Email", group: "contact", width: 250 },

  { key: "first_name", label: "Prénom du contact", group: "contact", width: 160 },

  { key: "last_name", label: "Nom du contact", group: "contact", width: 170 },

  { key: "post_title", label: "Titre de la page", group: "presentation", width: 240 },

  { key: "title_pro", label: "Activité / titre professionnel", group: "presentation", width: 220 },

  { key: "artist_type", label: "Type d’artiste", group: "presentation", width: 190 },

  { key: "subtitle", label: "Sous-titre", group: "presentation", width: 260 },

  { key: "post_content", label: "Présentation", group: "presentation", width: 360 },

  { key: "bio", label: "Bio du groupe / de la personne", group: "presentation", width: 340 },

  { key: "member_1_name", label: "Membre 1 · Nom", group: "members", width: 200 },

  { key: "member_1_bio", label: "Membre 1 · Bio", group: "members", width: 340 },

  { key: "member_1_portrait", label: "Membre 1 · Portrait", group: "members", width: 220 },

  { key: "member_2_name", label: "Membre 2 · Nom", group: "members", width: 200 },

  { key: "member_2_bio", label: "Membre 2 · Bio", group: "members", width: 340 },

  { key: "member_2_portrait", label: "Membre 2 · Portrait", group: "members", width: 220 },

  { key: "member_3_name", label: "Membre 3 · Nom", group: "members", width: 200 },

  { key: "member_3_bio", label: "Membre 3 · Bio", group: "members", width: 340 },

  { key: "member_3_portrait", label: "Membre 3 · Portrait", group: "members", width: 220 },

  { key: "member_4_name", label: "Membre 4 · Nom", group: "members", width: 200 },

  { key: "member_4_bio", label: "Membre 4 · Bio", group: "members", width: 340 },

  { key: "member_4_portrait", label: "Membre 4 · Portrait", group: "members", width: 220 },

  { key: "member_5_name", label: "Membre 5 · Nom", group: "members", width: 200 },

  { key: "member_5_bio", label: "Membre 5 · Bio", group: "members", width: 340 },

  { key: "member_5_portrait", label: "Membre 5 · Portrait", group: "members", width: 220 },

  { key: "member_6_name", label: "Membre 6 · Nom", group: "members", width: 200 },

  { key: "member_6_bio", label: "Membre 6 · Bio", group: "members", width: 340 },

  { key: "member_6_portrait", label: "Membre 6 · Portrait", group: "members", width: 220 },

  { key: "member_7_name", label: "Membre 7 · Nom", group: "members", width: 200 },

  { key: "member_7_bio", label: "Membre 7 · Bio", group: "members", width: 340 },

  { key: "member_7_portrait", label: "Membre 7 · Portrait", group: "members", width: 220 },

  { key: "member_8_name", label: "Membre 8 · Nom", group: "members", width: 200 },

  { key: "member_8_bio", label: "Membre 8 · Bio", group: "members", width: 340 },

  { key: "member_8_portrait", label: "Membre 8 · Portrait", group: "members", width: 220 },

  { key: "featured_image", label: "Photo principale", group: "photos", width: 220 },

  { key: "gallery_folder", label: "Dossier galerie", group: "photos", width: 220 },

  { key: "gallery_formats", label: "Formats de la galerie", group: "photos", width: 220 },

  { key: "first_name_2", label: "Prénom de la deuxième personne", group: "second", width: 200 },

  { key: "last_name_2", label: "Nom de la deuxième personne", group: "second", width: 200 },

  { key: "instagram", label: "Instagram", group: "links", width: 220 },

  { key: "facebook", label: "Facebook", group: "links", width: 220 },

  { key: "website", label: "Site web", group: "links", width: 220 },

  { key: "other_link", label: "Autre lien", group: "links", width: 220 },

  { key: "video_url", label: "Vidéo", group: "links", width: 220 },

  { key: "duration", label: "Durée de la prestation", group: "artisttech", width: 170 },

  { key: "people_on_stage", label: "Personnes sur scène", group: "artisttech", width: 160 },

  { key: "sound_connections", label: "Instruments / micros / appareils", group: "artisttech", width: 320 },

  { key: "technical_sheet", label: "Fiche technique PDF", group: "artisttech", width: 220 },

  { key: "workshop_duration", label: "Durée de l’atelier", group: "workshoptech", width: 160 },

  { key: "workshop_capacity", label: "Participants maximum", group: "workshoptech", width: 170 },

  { key: "workshop_audio", label: "Micro / enceinte du festival", group: "workshoptech", width: 230 },

  { key: "workshop_electricity", label: "Électricité : appareils", group: "workshoptech", width: 280 },
  { key: "workshop_kw", label: "Électricité : puissance totale (kW)", group: "workshoptech", width: 200 },

  { key: "stand_width_m", label: "Largeur avec tente (m)", group: "standtech", width: 170 },

  { key: "stand_depth_m", label: "Profondeur avec tente (m)", group: "standtech", width: 180 },

  { key: "stand_electricity", label: "Électricité : appareils du stand", group: "standtech", width: 280 },
  { key: "stand_kw", label: "Électricité du stand : puissance totale (kW)", group: "standtech", width: 200 },

  { key: "flying_musicians", label: "Musiciens volants", group: "artisttech", width: 260 },
  { key: "artist_lodging", label: "Hébergement", group: "lodging", width: 260 },

  { key: "other_needs", label: "Autres besoins / contraintes", group: "technical", width: 320 },

  { key: "volunteer_team_1", label: "Pôle bénévole 1", group: "volunteer", width: 300 },

  { key: "volunteer_team_2", label: "Pôle bénévole 2", group: "volunteer", width: 300 },

  { key: "volunteer_fallback", label: "Si pôles complets : autre équipe ?", group: "volunteer", width: 260 },
  { key: "volunteer_gender", label: "Genre", group: "volunteer", width: 150 },
  { key: "volunteer_languages", label: "Langues", group: "volunteer", width: 220 },
  { key: "volunteer_first_aid", label: "Premiers secours", group: "volunteer", width: 260 },
  { key: "volunteer_mantra_past", label: "A déjà participé au Mantra Joie", group: "volunteer", width: 260 },
  { key: "volunteer_mantra_detail", label: "Mantra Joie : éditions et pôles", group: "volunteer", width: 300 },
  { key: "volunteer_other_festivals", label: "Bénévole dans d’autres festivals", group: "volunteer", width: 360 },
  { key: "volunteer_dates", label: "Dates de disponibilité", group: "volunteer", width: 300 },
  { key: "volunteer_lodging", label: "Hébergement", group: "volunteer", width: 200 },
  { key: "volunteer_license", label: "Permis B (BénéDriver)", group: "volunteer", width: 220 },
  { key: "volunteer_vehicle", label: "Véhicule personnel (BénéDriver)", group: "volunteer", width: 220 },
  { key: "volunteer_final_team", label: "Pôle définitif", group: "volunteer", width: 260 },
  { key: "birth_date", label: "Date de naissance", group: "volunteer", width: 120 },
  { key: "conditions_acceptees", label: "Conditions acceptées", group: "volunteer", width: 360 },
  { key: "volunteer_motivation", label: "Motivation et compétences", group: "volunteer", width: 360 },

  { key: "seo_title", label: "Titre SEO", group: "seo", width: 260 },

  { key: "post_excerpt", label: "Description courte", group: "seo", width: 340 },

  { key: "slug", label: "Slug", group: "seo", width: 220 },

  { key: "alt_text", label: "Texte alternatif · photo principale", group: "seo", width: 280 },

  { key: "alt_gallery", label: "Textes alternatifs · galerie", group: "seo", width: 300 },

  { key: "consent", label: "Accord de publication", group: "admin", width: 170 },

  { key: "contract_file", label: "Contrat signé", group: "admin", width: 220 },
  { key: "payment_proof", label: "Preuve de paiement", group: "admin", width: 220 },
  { key: "hygiene_file", label: "Justificatif d’hygiène alimentaire", group: "admin", width: 220 },
  { key: "hygiene_note", label: "Hygiène : dispense (explication)", group: "admin", width: 260 },
  { key: "insurance_note", label: "Assurance : explication", group: "admin", width: 260 },
  { key: "accueil", label: "Accueil et invité", group: "admin", width: 360 },
  { key: "accueil_data", label: "Accueil (données du formulaire)", group: "admin", width: 120 },
  { key: "insurance_file", label: "Assurance responsabilité civile", group: "admin", width: 220 },
  { key: "timestamp", label: "Date d’inscription", group: "admin", width: 180 },

  { key: "drive_folder", label: "Dossier Drive", group: "links", width: 260 },
  { key: "media_folder", label: "Dossier Médias", group: "links", width: 260 },   // v3.95 : lien du dossier Médias de la personne (photos + fiche média)

  { key: "submission_id", label: "Référence d’inscription", group: "admin", width: 280 },

  { key: "volunteer_portrait", label: "Portrait bénévole", group: "volunteer", width: 230 },

  { key: "document_url", label: "Fiche de présentation", group: "links", width: 260 },

];

const HEADERS = COLUMNS.map(column => column.key);



// Dernière erreur de création de fiche (renvoyée au formulaire pour le diagnostic)

let LAST_DOC_ERROR = '';

function docErrorMessage_(label) {

  return label + ' non créée' + (LAST_DOC_ERROR ? ' : ' + LAST_DOC_ERROR : '') + '. Réessaie cet envoi.';

}



// =====================================================================

// 03. CONTRÔLE DU DÉPLOIEMENT

// =====================================================================

function doGet(e) {
  EDITION_COURANTE = null; memoDebut_();
  try { choisirEdition_((e && e.parameter && e.parameter.e) || '', 'ouverte'); } catch (err) { return json_({ ok: false, error: String(err.message || err) }); }
  if (e && e.parameter && e.parameter.action === 'programme') {
    if (portailEnPause_()) return json_({ ok: false, error: 'Ce Portail est en pause. Contacte l’organisation du festival.' });
    if (edition_().statut === 'brouillon') return json_({ ok: false, error: 'Cette édition n’est pas encore ouverte.' });
    return json_(programmePublic_());
  }
  if (e && e.parameter && (e.parameter.action === 'config' || e.parameter.action === 'conditions_pdf') && portailEnPause_()) return json_({ ok: false, error: 'Ce Portail est en pause. Contacte l’organisation du festival.' });
  if (e && e.parameter && (e.parameter.action === 'config' || e.parameter.action === 'conditions_pdf') && (edition_().statut === 'archivee' || edition_().statut === 'brouillon')) return json_({ ok: false, error: edition_().statut === 'archivee' ? 'Cette édition est terminée.' : 'Cette édition n’est pas encore ouverte.' });
  if (e && e.parameter && e.parameter.action === 'config') return json_(configPublique_());
  if (e && e.parameter && e.parameter.action === 'conditions_pdf') {
    try { return json_(pdfConditions_(e.parameter.pole)); } catch (err) { return json_({ ok: false, error: String(err.message || err) }); }
  }

  return json_({

    ok: true,

    version: VERSION,

    festival: FESTIVAL,

    sheet_bind: classeur_() ? 'ok' : 'AUCUN SHEET LIÉ',
    ouvert: etatOuverture_()

  });

}



// =====================================================================

// 04. RÉCEPTION DES INSCRIPTIONS

// =====================================================================

// =====================================================================
// RÈGLES : âge minimum des bénévoles et limites contre les envois en rafale
// =====================================================================
const FESTIVAL_DEBUT = '2027-05-26';        // premier jour du festival : l'âge minimum se compte à cette date
const AGE_MINIMUM_BENEVOLE = 18;
let LIMITE_DEMANDES_HEURE = 400, LIMITE_DEMANDES_EMAIL = 6;   // par heure pour tout le monde, et par adresse email sur 6 heures

function verifierNaissance_(iso) {
  const s = String(iso || '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return 'La date de naissance est obligatoire.';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return "La date de naissance n'est pas valide.";
  if (s < '1900-01-01' || s > Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd')) return "La date de naissance n'est pas valide.";
  const limite = (Number(FESTIVAL_DEBUT.slice(0, 4)) - AGE_MINIMUM_BENEVOLE) + FESTIVAL_DEBUT.slice(4);
  if (s > limite) return 'Les bénévoles doivent avoir ' + AGE_MINIMUM_BENEVOLE + ' ans révolus à la date du festival (26 mai 2027).';
  return '';
}
// Un envoi en rafale (robot) remplit le Sheet, le Drive et la limite d'emails du jour. Un renvoi après une coupure (même identifiant) ne compte pas.
function limiterDemandes_(kind, data) {
  const cache = CacheService.getScriptCache();
  const email = clean_(data.email).toLowerCase();
  const vu = 'rate_vu_' + String(data.submission_id || '');
  if (data.submission_id && cache.get(vu)) return;
  const heure = Math.floor(Date.now() / 3600000);
  const cleH = 'rate_' + kind + '_h' + heure;
  const nbH = Number(cache.get(cleH) || 0) + 1;
  if (nbH > LIMITE_DEMANDES_HEURE) throw new Error('Beaucoup de demandes en ce moment. Réessaie dans une heure.');
  let cleE = '', nbE = 0;
  if (email && !emailsLibres_()[email]) {
    cleE = 'rate_' + kind + '_e_' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email)).slice(0, 20);
    nbE = Number(cache.get(cleE) || 0) + 1;
    if (nbE > LIMITE_DEMANDES_EMAIL) throw new Error('Trop de demandes avec cette adresse email. Réessaie dans quelques heures.');
  }
  cache.put(cleH, String(nbH), 3600);
  if (cleE) cache.put(cleE, String(nbE), 21600);
  if (data.submission_id) cache.put(vu, '1', 21600);
}

// Une seule ouverture du classeur et une seule lecture de chaque onglet de réglages par requête (chaque requête est une exécution neuve :
// la mémoire est vidée à chaque écriture de réglages et au début de chaque requête).
let MEMO = {};
// Début d'une exécution : on repart d'une mémoire vide, sans toucher au cache partagé. memoVider_ est pour APRÈS une écriture : mémoire et cache partagé.
function memoDebut_() { MEMO = {}; }
function memoVider_() { MEMO = {}; try { cacheViderTout_(); } catch (err) { /* le cache expire seul */ } }
function invaliderConfig_() { memoVider_(); CacheService.getScriptCache().remove(cleProp_('cfg_public')); }
function classeur_() { return MEMO.classeur || (MEMO.classeur = SpreadsheetApp.openById(edition_().sheetId)); }
// Copie profonde : celui qui reçoit le résultat peut le modifier sans abîmer la mémoire.
// v3.113 : les lectures de réglages, de textes et de pôles passent par un cache court PARTAGÉ entre les requêtes (CacheService) : 5 minutes.
// Une « génération » dans le cache permet de tout vider d'un coup (cacheViderTout_) : chaque écriture du Portail, chaque formulaire reçu et chaque
// modification faite à la main dans le Sheet (onEdit) change la génération. Les valeurs trop grandes pour le cache sont simplement relues.
const MEMO_CACHE_TTL = { reg: 300, txt: 300, txp: 300, poles: 300 };
const CACHE_GEN_TTL = 21600;
function cacheGen_() {
  if (MEMO.__gen) return MEMO.__gen;
  let g = '';
  try {
    const c = CacheService.getScriptCache(), k = cleProp_('gen');
    g = c.get(k) || '';
    if (!g) { g = String(Date.now()); c.put(k, g, CACHE_GEN_TTL); }
  } catch (err) { g = 'x'; }
  MEMO.__gen = g;
  return g;
}
function cacheViderTout_() {
  const g = Date.now() + '-' + Math.floor(Math.random() * 1000000);
  try { CacheService.getScriptCache().put(cleProp_('gen'), g, CACHE_GEN_TTL); } catch (err) { /* cache indisponible : on relit */ }
  MEMO.__gen = g;
}
// Lit dans le cache de cette génération, sinon lit le Sheet et garde le résultat « ttl » secondes. La génération est fixée AVANT la lecture :
// une lecture lancée avant une écriture range son résultat dans l'ancienne génération, jamais dans la nouvelle.
function cacheLire_(nom, ttl, lire) {
  let c = null, cle = '';
  try {
    c = CacheService.getScriptCache(); cle = cleProp_('c' + cacheGen_() + '_' + nom);
    const v = c.get(cle);
    if (v) {
      const m = /^#(\d+)#$/.exec(v);   // valeur en plusieurs morceaux (le cache limite chaque valeur à 100 Ko)
      if (!m) return JSON.parse(v);
      const cles = []; for (let k = 0; k < Number(m[1]); k++) cles.push(cle + '#' + k);
      const parts = c.getAll(cles);
      if (cles.every(function (x) { return parts[x] !== undefined; })) return JSON.parse(cles.map(function (x) { return parts[x]; }).join(''));
    }
  } catch (err) { c = null; }
  const valeur = lire();
  if (c) {
    try {
      const t = JSON.stringify(valeur), TAILLE = 90000;
      if (t.length <= TAILLE) c.put(cle, t, ttl);
      else if (t.length <= TAILLE * 12) {
        const lot = {}; let n = 0;
        for (let k = 0; k < t.length; k += TAILLE) lot[cle + '#' + (n++)] = t.slice(k, k + TAILLE);
        lot[cle] = '#' + n + '#';
        c.putAll(lot, ttl);
      }
    } catch (err) { /* cache plein : on relira */ }
  }
  return valeur;
}
// Une modification faite à la main dans le Sheet vide le cache (déclencheur simple : aucune autorisation nécessaire).
function onEdit(e) {
  try {
    EDITION_COURANTE = null; memoDebut_();
    const ed = editionsLire_().filter(function (x) { return e && e.source && x.sheetId === e.source.getId(); })[0];
    if (ed) EDITION_COURANTE = ed;
    cacheViderTout_();
  } catch (err) { /* sans effet : le cache expire seul au bout de quelques minutes */ }
}
// Les demandes qui ne font que LIRE ne vident pas le cache ; toutes les autres le vident (par prudence, une demande inconnue est une écriture).
const OPS_LECTURE = ['list', 'demarrage', 'login', 'logout', 'admin_login', 'admin_lire', 'list_benevoles', 'list_participants', 'bplan_lire', 'comptes_lire', 'corbeille_lire', 'editions_lire', 'email_exemple', 'expediteur_lire', 'iban_lire', 'invitations_lister', 'licence_lire', 'lieux_lire', 'options_lire', 'pole_apercu', 'planning_lire', 'quota_lire', 'reglages_lire', 'sauvegardes_lire', 'sousref_lire', 'stats', 'stats_detail', 'status', 'version', 'photos_list', 'photo', 'photo_hd', 'fiche_pdf', 'fichier_ouvrir'];
function requeteLecture_(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.kind === 'dossier_lookup' || d.kind === 'invitation_lookup') return true;
    return d.kind === 'team' && OPS_LECTURE.indexOf(String(d.op)) >= 0;
  } catch (err) { return false; }
}
function memoLire_(cle, lire) {
  if (MEMO[cle] === undefined) {
    const ttl = MEMO_CACHE_TTL[cle];
    MEMO[cle] = JSON.parse(JSON.stringify(ttl ? cacheLire_('m_' + cle, ttl, lire) : lire()));
  }
  // v3.113 : l'objet est décodé UNE fois par exécution et partagé (lecture seule) pour les réglages, textes et pôles ; les autres gardent une copie.
  return MEMO_CACHE_TTL[cle] !== undefined ? MEMO[cle] : JSON.parse(JSON.stringify(MEMO[cle]));
}

function doPost(e) {
  const lecture = requeteLecture_(e);
  try { return doPostInterne_(e); } finally { if (!lecture) { try { cacheViderTout_(); } catch (errCache) { /* le cache expire seul */ } } }
}
function doPostInterne_(e) {
  EDITION_COURANTE = null;
  memoDebut_();

  let stage = 'parse';

  reinitialiserMemosExecution_();   // chaque appel est une exécution neuve : on ne garde rien d'un appel précédent
  const lock = LockService.getScriptLock();

  try {

    const data = JSON.parse(e.postData.contents);

    stage = 'security';

    if (data.honeypot) throw new Error('Requête rejetée.');
    // L'édition de cet appel : le lien porte « e » ; sans lui, un ancien lien (jeton) va à l'édition 1, un formulaire public à l'édition ouverte.
    choisirEdition_(data.e, (data.kind === 'team' || data.dossier_token || data.token) ? '' : 'ouverte');
    // Une édition en brouillon n'est pas encore ouverte au public, une édition archivée est terminée : seule l'équipe peut les consulter.
    if (data.kind !== 'team' && portailEnPause_()) throw new Error('Ce Portail est en pause. Contacte l’organisation du festival.');
    if (data.kind !== 'team' && edition_().statut === 'archivee') throw new Error('Cette édition est terminée.');
    if (data.kind !== 'team' && edition_().statut === 'brouillon') throw new Error('Cette édition n’est pas encore ouverte.');
    if (!data.kind && (clean_(data.dossier_token) || data.category)) data.kind = 'participant';   // anciennes pages gardées en mémoire : le dossier final n'envoyait pas son type
    if (data.kind === 'application') { stage = 'application'; limiterDemandes_('application', data); return json_(recevoirCandidature_(data)); }
    if (data.kind === 'team') { stage = 'team'; return json_(equipe_(data)); }
    if (data.kind === 'invitation_lookup') { stage = 'invitation'; return json_(invitationLookup_(data)); }
    if (data.kind === 'verifier_code') {   // v3.77 : le code partagé n'est plus dans la page publique, il est vérifié ici (avec une limite d'essais)
      const cache = CacheService.getScriptCache(), essais = Number(cache.get('essais_code') || 0);
      if (essais >= 60) return json_({ ok: false, error: 'Trop d\'essais. Réessaie dans quelques minutes ou utilise ton lien personnel.' });
      cache.put('essais_code', String(essais + 1), 600);
      if (!codePartageActif_()) return json_({ ok: false, error: "Le code partagé n'est plus accepté. Utilise le lien personnel reçu par email." });
      return clean_(data.access_code).toUpperCase() === ACCESS_CODE ? json_({ ok: true }) : json_({ ok: false, error: 'Ce code ne correspond pas. Vérifie le message que tu as reçu.' });
    }
    if (data.kind === 'dossier_lookup') { stage = 'lookup'; return json_(rechercherDossier_(data)); }
    if (data.kind === 'contrat_benevole') { stage = 'contrat_benevole'; return json_(contratBenevoleDeposer_(data)); }
    if (data.kind === 'dossier_brouillon') { stage = 'brouillon'; return json_(brouillonDossier_(data)); }
    if (data.kind === 'dossier_modifier_volants') { stage = 'modif-volants'; return json_(modifierVolantsDossier_(data)); }
    if (data.kind === 'dossier_modifier_accueil') { stage = 'modif-accueil'; return json_(modifierAccueilDossier_(data)); }
    if (data.kind === 'dossier_completer') { stage = 'completer'; return json_(completerDossier_(data)); }   // v3.116
    if (data.kind === 'dossier_modifier_contenu') { stage = 'modif-contenu'; return json_(modifierContenuDossier_(data)); }   // v3.111
    if (data.kind === 'dossier_fichier') { stage = 'envoi-temporaire'; return json_(envoiTemporaireEcrire_(data)); }
    if (data.kind === 'dossier_fichier_retirer') { stage = 'envoi-temporaire'; return json_(envoiTemporaireRetirer_(data)); }

    // Dossier final : le lien personnel suffit (et fixe la candidature et le pôle). Sans lien, le code partagé, tant qu'il est accepté.
    let dossierLie = null;
    if (data.kind === 'participant' && clean_(data.dossier_token)) {
      dossierLie = dossierPourJeton_(clean_(data.dossier_token));
      if (!dossierLie) throw new Error("Ce lien n'est plus valide. Demande un nouveau lien à ta référente.");
      data.submission_id = dossierLie.id;
      data.category = dossierLie.pole;
    } else {
      if (data.kind === 'participant' && !codePartageActif_()) throw new Error("Le code partagé n'est plus accepté. Utilise le lien personnel reçu par email.");
      if (data.kind !== 'volunteer' && clean_(data.access_code).toUpperCase() !== ACCESS_CODE) throw new Error("Code d'accès incorrect.");   // v3.77 : la candidature bénévole est publique (limitée par limiterDemandes_), sans code
    }

    if (data.kind === 'volunteer' || (data.kind === 'participant' && !dossierLie)) limiterDemandes_(data.kind, data);
    verifierOuverture_(data.kind);

    if (!lock.tryLock(120000)) throw new Error('Un autre envoi est en cours. Réessaie dans un instant.');

    if (dossierLie) resoudreEnvoisDonnees_(data, dossierLie.id);   // v3.67 : les fichiers déjà envoyés (« staged:... ») sont repris tels quels

    const sheet = classeur_();

    if (!sheet) throw new Error('Ouvrir Apps Script depuis la feuille 2027 : Extensions > Apps Script.');

    const root = racineEdition_();

    if (!/^[a-zA-Z0-9-]{8,100}$/.test(data.submission_id || '')) throw new Error('Identifiant de soumission manquant.');

    const existing = existingRow_(sheet, data.kind === 'volunteer' ? 'Bénévoles' : TABS[data.category], data.submission_id);

    if (existing) {

      const volunteerFolder = data.kind === 'volunteer' && existing.drive_folder ? folderFromUrl_(existing.drive_folder) : null;

      if (data.kind === 'volunteer' && (!volunteerFolder || (data.portrait && !findVolunteerPortraitId_(volunteerFolder)))) {

        stage = 'volunteer-repair';

        return json_(saveVolunteer_(data, sheet, root, true, existing.drive_folder));

      }

      if (data.kind === 'volunteer' && !existing.document_url) {

        stage = 'volunteer-document';

        const folder = volunteerFolder;

        const documentUrl = createVolunteerSummary_(folder, existing, findVolunteerPortraitId_(folder));

        if (documentUrl) {

          updateExisting_(sheet, 'Bénévoles', { submission_id: data.submission_id, document_url: documentUrl });

          updateExisting_(sheet, 'Toutes les inscriptions', { submission_id: data.submission_id, document_url: documentUrl });

        }

        return json_({ ok: !!documentUrl, name: existing.name, version: VERSION, folder_url: existing.drive_folder, document_url: documentUrl,

          error: documentUrl ? undefined : docErrorMessage_('Fiche') });

      }

      if (data.kind !== 'volunteer' && !existing.document_url) {

        stage = 'participant-document';

        const folder = folderFromUrl_(existing.drive_folder);

        const documentUrl = createSummary_(folder, existing, findPhotos_(folder), sheet, TABS[data.category]);

        if (documentUrl) {

          updateExisting_(sheet, TABS[data.category], { submission_id: data.submission_id, document_url: documentUrl });

          updateExisting_(sheet, 'Toutes les inscriptions', { submission_id: data.submission_id, document_url: documentUrl });

        }

        return json_({ ok: !!documentUrl, name: existing.name, version: VERSION, folder_url: existing.drive_folder, document_url: documentUrl,

          error: documentUrl ? undefined : docErrorMessage_('Fiche') });

      }

      append_(sheet, 'Toutes les inscriptions', existing);

      return json_({ ok: true, name: existing.name, version: VERSION, folder_url: existing.drive_folder, document_url: existing.document_url });

    }

    if (data.kind === 'volunteer') {

      stage = 'volunteer';

      return json_(saveVolunteer_(data, sheet, root));

    }

    stage = 'validate';

    const category = clean_(data.category);

    const name = clean_(data.name);

    if (CATEGORIES.indexOf(category) < 0) throw new Error('Catégorie inconnue.');

    if (!name || !clean_(data.email) || !clean_(data.phone)) throw new Error('Nom, email et téléphone requis.');
    const minPresentation = PRESENTATION_MIN[category] || 0;
    if (minPresentation && clean_(data.presentation).length < minPresentation) throw new Error('La présentation doit faire au moins ' + minPresentation + ' caractères (elle en fait ' + clean_(data.presentation).length + ').');

    if (!data.featured_image || !data.consent) throw new Error('Photo principale et accord de publication requis.');

    // Pôle payant : la preuve de paiement est obligatoire (vérifiée ici avant de créer le moindre dossier Drive).
    if (String(lirePole_(category).payant || '').trim().toUpperCase() === 'OUI' && !data.payment_proof) throw new Error('La preuve de paiement est obligatoire pour ce pôle.');

    // Le contrat signé est demandé à tout le monde (réglage contrat_obligatoire = NON pour le rendre facultatif).
    if ((String(lireReglages_().contrat_obligatoire || 'OUI').trim().toUpperCase() !== 'NON' || category === 'Atelier') && !data.contract) throw new Error('Le contrat signé est obligatoire.');   // pour les Workshops, il l'est toujours

    // L'attestation d'assurance responsabilité civile est demandée à tous les pôles sauf Artiste.
    if (category !== 'Artiste' && !data.insurance && clean_(data.insurance_note).length < 10) throw new Error("L'attestation d'assurance est obligatoire pour ce pôle : ajoute-la, ou explique pourquoi tu n'en as pas.");
    // IBAN (artistes et ateliers) : facultatif. Contrôlé et rangé à part avant de créer le moindre dossier Drive. Ignoré pour les autres pôles.
    if (category === 'Artiste' && !clean_((data.technical || {}).volants)) throw new Error('Réponds à la question sur les musiciens volants : choisis des musiciens, ou « Aucun ».');
    if (category === 'Artiste' && clean_((data.technical || {}).hebergement) && hebergementArtistesChoix_().indexOf(clean_((data.technical || {}).hebergement)) < 0) throw new Error('Ce choix d\u2019h\u00e9bergement n\u2019existe plus : choisis dans la liste, ou ne r\u00e9ponds pas.');
    if (ibanObligatoire_(category) && !clean_(data.iban)) throw new Error("L'IBAN est obligatoire : le versement se fait par virement bancaire.");
    if (clean_(data.iban) && IBAN_POLES.indexOf(category) >= 0) {
      if (!ibanValide_(data.iban)) throw new Error("Cet IBAN ne semble pas valide. Vérifie-le, ou laisse le champ vide et préviens ta référente.");
      enregistrerIban_(data.submission_id, category, clean_(data.name), data.iban);
    }
    // Accueil et invité : artistes et ateliers, au dossier final. Contrôlé comme le formulaire, avant de créer le moindre dossier Drive.
    let accueilTexte = '';
    if (category === 'Artiste' || category === 'Atelier') {
      const accueil = verifierAccueil_(category, data.accueil);
      if (accueil.erreur) throw new Error(accueil.erreur);
      accueilTexte = accueil.texte;
    }
    // Food trucks : justificatif d'hygiène alimentaire (HACCP). Un fichier OU une explication si la personne est dispensée.
    if (category === 'Stand / Miam Miam' && !data.hygiene_file && !clean_(data.hygiene_note)) throw new Error("Le justificatif d'hygiène alimentaire est demandé aux food trucks : ajoute-le, ou explique pourquoi tu en es dispensé·e.");

    const gallery = data.gallery || [];

    const members = data.members || [];

    const tech = data.technical || {};

    if (gallery.length > 6 || members.length > 8) throw new Error('Trop de photos ou de membres.');

    if (!['Artiste', 'Atelier', "L'Antre deux mondes"].includes(category) && members.length) throw new Error('Cette catégorie ne comporte pas de groupe.');

    if (['Artiste', 'Atelier', "L'Antre deux mondes"].includes(category) && !members.length) throw new Error('Ajoute les personnes du groupe.');

    members.forEach(member => {

      if (!member.first_name || !member.last_name || !member.bio || !member.photo) {

        throw new Error('Informations de membre incomplètes.');

      }

    });



    stage = 'folders';

    const folder = categoryFolder_(root, category).createFolder(folderName_(category, name));

    const photos = folder.createFolder('Photos');

    const originals = folder.createFolder('Originaux');

    const galleryFolder = photos.createFolder('Galerie');

    const portraitFolder = members.length ? photos.createFolder('Portraits') : null;

    stage = 'featured';

    const photoName = slug_(name).substring(0, 40);

    const featured = saveData_(photos, data.featured_image, photoName + '-principale.jpg', 'image/jpeg');

    if (data.featured_original) saveData_(originals, data.featured_original, photoName + '-originale-1.jpg', 'image/jpeg');

    stage = 'gallery';

    const galleryFiles = gallery.map((img, i) => {

      const saved = saveData_(galleryFolder, img.data, photoName + '-photo-' + (i + 2) + '.jpg', 'image/jpeg');

      if (img.original) saveData_(originals, img.original, photoName + '-originale-' + (i + 2) + '.jpg', 'image/jpeg');

      return {

        link: saved.link,

        id: saved.id,

        format: clean_(img.format) || 'square'

      };

    });

    const portraits = members.map((m, i) => {

      const personName = slug_(m.first_name + ' ' + m.last_name).substring(0, 40);

      const saved = saveData_(portraitFolder, m.photo, personName + '-portrait-' + (i + 1) + '.jpg', 'image/jpeg');

      if (m.original) saveData_(originals, m.original, personName + '-portrait-original-' + (i + 1) + '.jpg', 'image/jpeg');

      return saved;

    });

    stage = 'technical';

    let techFile = '';

    if ((category === 'Artiste' || category === 'Atelier') && tech.sheet) {

      const file = saveData_(folder, tech.sheet, 'fiche-technique.pdf', 'application/pdf');

      techFile = file.link;

    }

    const personne = (clean_(data.first_name) + ' ' + clean_(data.last_name)).trim() || name;
    let proofLink = '', contractLink = '', insuranceLink = '', hygieneLink = '';
    if (data.contract) contractLink = saveDocument_(folder, data.contract, personne, 'contrat-signe', 'Le contrat signé', 10);
    if (data.payment_proof) proofLink = saveDocument_(folder, data.payment_proof, personne, 'preuve-de-paiement', 'La preuve de paiement', 5);
    if (data.insurance) insuranceLink = saveDocument_(folder, data.insurance, personne, 'assurance-rc', "L'attestation d'assurance", 5);
    if (data.hygiene_file && category === 'Stand / Miam Miam') hygieneLink = saveDocument_(folder, data.hygiene_file, personne, 'hygiene-haccp', "Le justificatif d'hygiène", 5);
    stage = 'sheet';

    const titlePro = clean_(data.title_pro);

    const artistType = clean_(data.artist_type);

    const postTitle = category === 'Artiste' ? name : (titlePro || name);

    const seoTitle = category === 'Artiste' ? name + (artistType ? ' - ' + artistType : '') : (titlePro ? titlePro + ' - ' : '') + name;

    const role = artistType || titlePro || roleByCategory_(category);

    const row = {

      post_title: postTitle,

      post_content: clean_(data.presentation),

      post_excerpt: clean_(data.snippet),

      featured_image: featured.link,
      contract_file: contractLink,
      payment_proof: proofLink,
      insurance_file: insuranceLink,
      hygiene_file: hygieneLink,
      hygiene_note: category === 'Stand / Miam Miam' ? clean_(data.hygiene_note).slice(0, 500) : '',
      insurance_note: category !== 'Artiste' ? clean_(data.insurance_note).slice(0, 500) : '',
      accueil: accueilTexte,
      accueil_data: category === 'Artiste' || category === 'Atelier' ? JSON.stringify(accueilDonneesPropres_(data.accueil)) : '',

      gallery_folder: galleryFolder.getUrl(),

      gallery_formats: galleryFiles.map(f => f.format).join(' | '),

      alt_text: name + ', ' + role + ' au ' + FESTIVAL,

      alt_gallery: galleryFiles.map((f,i) => name + ', ' + role + ' au ' + FESTIVAL + ' - photo ' + (i+2)).join(' | '),

      category: category,

      name: name,

      submission_id: data.submission_id,

      first_name: clean_(data.first_name),

      last_name: clean_(data.last_name),

      first_name_2: clean_(data.first_name_2),

      last_name_2: clean_(data.last_name_2),

      title_pro: titlePro,

      subtitle: clean_(data.subtitle),

      artist_type: artistType,

      bio: clean_(data.bio),

      email: clean_(data.email),

      phone: clean_(data.phone),

      instagram: clean_(data.instagram),

      facebook: clean_(data.facebook),

      website: clean_(data.website),

      other_link: clean_(data.other_link),

      video_url: clean_(data.video_url),

      seo_title: seoTitle,

      slug: slug_(seoTitle),

      consent: 'oui',

      timestamp: timestamp_(),

      drive_folder: folder.getUrl(),

      duration: clean_(tech.duration),

      people_on_stage: clean_(tech.people),

      sound_connections: clean_(tech.sound),

      flying_musicians: clean_(tech.volants),

      artist_lodging: category === 'Artiste' ? clean_(tech.hebergement) : '',

      technical_sheet: techFile,

      workshop_duration: clean_(tech.workshop_duration),

      workshop_capacity: clean_(tech.workshop_capacity),

      workshop_audio: clean_(tech.workshop_audio),

      workshop_electricity: clean_(tech.workshop_electricity),

      workshop_kw: clean_(tech.workshop_kw),

      stand_width_m: clean_(tech.stand_width),

      stand_depth_m: clean_(tech.stand_depth),

      stand_electricity: clean_(tech.stand_electricity),

      stand_kw: clean_(tech.stand_kw),

      other_needs: clean_(tech.other_needs)

    };

    members.forEach((member, index) => {

      const prefix = 'member_' + (index + 1);

      row[prefix + '_name'] = clean_(member.first_name) + ' ' + clean_(member.last_name);

      row[prefix + '_bio'] = clean_(member.bio);

      row[prefix + '_portrait'] = portraits[index].link;

    });



    append_(sheet, TABS[category], row);

    append_(sheet, 'Toutes les inscriptions', row);

    stage = 'document';

    const documentUrl = createSummary_(folder, row, {

      featured: featured.id, gallery: galleryFiles.map(file => file.id), portraits: portraits.map(file => file.id)

    }, sheet, TABS[category]);

    if (documentUrl) {

      updateExisting_(sheet, TABS[category], { submission_id: row.submission_id, document_url: documentUrl });

      updateExisting_(sheet, 'Toutes les inscriptions', { submission_id: row.submission_id, document_url: documentUrl });

    }

    stage = 'suivi';
    try { ajouterSuiviParticipant_({ id: data.submission_id, categorie: data.category, projet: name, prenom: data.first_name, nom: data.last_name, email: data.email, dossier: folder.getUrl(), lie: !!dossierLie, parEquipe: !!data.par_equipe }, true); } catch (errSuivi) { Logger.log('Suivi du dossier final : ' + errSuivi.message); }
    if (dossierLie) { try { marquerJetonUtilise_(dossierLie.rang); } catch (errJeton) { Logger.log('Jeton : ' + errJeton.message); } }
    if (documentUrl) { try { mediaSynchroniserDossier_(folder, row, data.category); } catch (errMedia) { Logger.log('Médias : ' + errMedia.message); } }   // v3.75 : copie pour la personne des posts, sans rien de privé
    if (documentUrl) { try { brouillonSupprimer_(data.submission_id); } catch (errBr) { Logger.log('Brouillon : ' + errBr.message); } try { envoisSupprimer_(data.submission_id); } catch (errEn) { Logger.log('Envois temporaires : ' + errEn.message); } }   // le dossier est envoyé : le brouillon n'a plus lieu d'être
    return json_({ ok: !!documentUrl, name: name, version: VERSION, folder_url: folder.getUrl(), document_url: documentUrl,

      error: documentUrl ? undefined : docErrorMessage_('Fiche de présentation') });

  } catch (err) {

    return json_({ ok: false, stage: stage, error: err.message });

  } finally {

    if (lock.hasLock()) lock.releaseLock();

  }

}



// Réponses du formulaire bénévole unique : listes de choix fermées, dates dans la fenêtre du festival, BénéDriver seulement si choisi.
const VOL_FALLBACK = ['Oui, avec plaisir !', 'Oui, selon les missions proposées.', 'Non, je préfère rester sur mes choix.'];
const VOL_GENRES = ['Femme', 'Homme', 'Autre', 'Préfère ne pas répondre'];
const VOL_MANTRA = ['Oui, en tant que bénévole.', 'Oui, en tant que festivalier.', 'Oui, les deux.', 'Non.'];
const VOL_LANGUES = ['Français', 'Anglais', 'Espagnol', 'Portugais', 'Autre'];
const VOL_HEBERGEMENT = ['Camping (tente)', 'Van ou camion aménagé', 'Je me loge par moi-même', 'Je ne sais pas encore'];
function volEstBenedriver_(nom) { return /^BÉNÉDRIVERS?/i.test(String(nom || '')); }
function volJoursFestival_() { const l = []; for (let i = 0; i < 11; i++) { const d = new Date(Date.UTC(2027, 4, 22 + i)); l.push(d.toISOString().slice(0, 10)); } return l; }
function verifierBenevoleReponses_(data, teams) {
  const dans = function (liste, v) { return liste.indexOf(String(v || '')) >= 0; };
  const non = function (m) { return { erreur: m }; };
  const genre = clean_(data.gender);
  if (genre && !dans(VOL_GENRES, genre)) return non('Genre invalide.');
  if (!dans(VOL_FALLBACK, clean_(data.fallback))) return non('Indique si tu acceptes une autre équipe si tes pôles sont complets.');
  const langues = (Array.isArray(data.languages) ? data.languages : []).map(clean_).filter(Boolean);
  if (!langues.length || langues.some(function (l) { return !dans(VOL_LANGUES, l); })) return non('Indique au moins une langue.');
  let langTxt = langues.join(', ');
  // v3.105 : niveau d'anglais (bénévoles seulement), écrit dans la même cellule « Langues » : « Anglais (courant) »
  if (langues.indexOf('Anglais') >= 0) {
    const niv = clean_(data.english_level);
    if (['Débutant', 'Intermédiaire', 'Courant'].indexOf(niv) < 0) return non("Indique ton niveau d'anglais.");
    langTxt = langTxt.replace('Anglais', 'Anglais (' + niv.toLowerCase() + ')');
  }
  if (langues.indexOf('Autre') >= 0) { const a = clean_(data.languages_other); if (!a) return non('Précise ta ou tes autres langues.'); langTxt = langTxt.replace('Autre', 'Autre : ' + a); }
  const pS = clean_(data.first_aid);
  if (pS !== 'Oui' && pS !== 'Non') return non('Indique si tu as une formation aux premiers secours.');
  const psTxt = pS === 'Oui' ? 'Oui' + (clean_(data.first_aid_detail) ? ' : ' + clean_(data.first_aid_detail) : '') : 'Non';
  const mantra = clean_(data.mantra_past);
  if (!dans(VOL_MANTRA, mantra)) return non('Indique si tu as déjà participé au Mantra Joie.');
  const of = clean_(data.other_festivals);
  if (of !== 'Oui' && of !== 'Non') return non('Indique si tu as déjà été bénévole dans d’autres festivals.');
  const ofTxt = of === 'Oui' ? 'Oui' + (clean_(data.other_festivals_detail) ? ' : ' + clean_(data.other_festivals_detail) : '') : 'Non';
  const jours = volJoursFestival_();
  const dates = (Array.isArray(data.dates) ? data.dates : []).map(clean_).filter(Boolean);
  if (!dates.length || dates.some(function (d) { return jours.indexOf(d) < 0; })) return non('Coche au moins une journée de disponibilité.');
  const triees = jours.filter(function (d) { return dates.indexOf(d) >= 0; });
  const datesTxt = triees.length === jours.length ? 'Toute la période (22 mai au 1er juin 2027)' : triees.map(function (d) { return d.slice(8, 10) + '/' + d.slice(5, 7); }).join(', ');
  const heb = clean_(data.lodging);
  if (!dans(VOL_HEBERGEMENT, heb)) return non('Indique ton hébergement.');
  let permis = '', vehicule = '';
  if (teams.some(volEstBenedriver_)) {
    const lic = clean_(data.license), veh = clean_(data.vehicle);
    if ((lic !== 'Oui' && lic !== 'Non') || (veh !== 'Oui' && veh !== 'Non')) return non('Réponds aux questions BénéDriver (permis et véhicule).');
    const dl = clean_(data.license_date);
    if (lic === 'Oui' && !/^\d{4}-\d{2}-\d{2}$/.test(dl)) return non('Indique la date d’obtention de ton permis B.');
    permis = lic === 'Oui' ? 'Oui, depuis le ' + dl.slice(8, 10) + '/' + dl.slice(5, 7) + '/' + dl.slice(0, 4) : 'Non';
    vehicule = veh;
  }
  return { erreur: '', fallback: clean_(data.fallback), genre: genre, langues: langTxt, premiers_secours: psTxt, mantra: mantra, mantra_detail: mantra === 'Oui, en tant que bénévole.' || mantra === 'Oui, les deux.' ? clean_(data.mantra_detail) : '', autres_festivals: ofTxt, dates: datesTxt, hebergement: heb, permis: permis, vehicule: vehicule };
}

function saveVolunteer_(data, sheet, root, replaceExisting, existingFolderUrl) {

  if (!clean_(data.email) || !clean_(data.first_name) || !clean_(data.last_name) || !clean_(data.phone) || !clean_(data.motivation)) throw new Error('Informations bénévoles incomplètes.');

  const teams = data.teams || [];

  if (teams.length !== 2 || teams[0] === teams[1]) throw new Error('Choisir deux pôles distincts.');
  if (!data.portrait && !existingFolderUrl) throw new Error('Le portrait est obligatoire.');
  const erreurNaissance = verifierNaissance_(data.birth_date);
  if (erreurNaissance) throw new Error(erreurNaissance);
  const vol = verifierBenevoleReponses_(data, teams);
  if (vol.erreur) throw new Error(vol.erreur);
  const erreurEngagements = verifierEngagements_('Bénévoles', data.engagements);
  if (erreurEngagements) throw new Error(erreurEngagements);

  const name = clean_(data.first_name) + ' ' + clean_(data.last_name);

  const folderId = existingFolderUrl && String(existingFolderUrl).match(/\/folders\/([^/?#]+)/);

  const folder = folderId ? DriveApp.getFolderById(folderId[1]) : categoryFolder_(root, 'Bénévole').createFolder(folderName_('Bénévole', name));

  const portrait = data.portrait ? saveData_(folder, data.portrait, slug_(name) + '-portrait.jpg', 'image/jpeg', false) : null;

  if (data.portrait_original) saveData_(subfolder_(folder, 'Originaux'), data.portrait_original, slug_(name) + '-portrait-original.jpg', 'image/jpeg', false);

  const row = {

    submission_id: data.submission_id,

    category: 'Bénévole',

    name: name,

    first_name: clean_(data.first_name),

    last_name: clean_(data.last_name),

    email: clean_(data.email),

    phone: clean_(data.phone),

    timestamp: timestamp_(),

    volunteer_team_1: clean_(teams[0]),

    volunteer_team_2: clean_(teams[1]),
    birth_date: clean_(data.birth_date),
    conditions_acceptees: preuveEngagements_('Bénévoles'),

    volunteer_motivation: clean_(data.motivation),
    volunteer_fallback: vol.fallback, volunteer_gender: vol.genre, volunteer_languages: vol.langues, volunteer_first_aid: vol.premiers_secours,
    volunteer_mantra_past: vol.mantra, volunteer_mantra_detail: vol.mantra_detail, volunteer_other_festivals: vol.autres_festivals,
    volunteer_dates: vol.dates, volunteer_lodging: vol.hebergement, volunteer_license: vol.permis, volunteer_vehicle: vol.vehicule,

    volunteer_portrait: portrait ? portrait.link : '',

    drive_folder: folder.getUrl()

  };



  if (replaceExisting) {

    updateExisting_(sheet, 'Bénévoles', row);

    updateExisting_(sheet, 'Toutes les inscriptions', row);

  } else {

    append_(sheet, 'Bénévoles', row);

    append_(sheet, 'Toutes les inscriptions', row);

  }

  const documentUrl = createVolunteerSummary_(folder, row, portrait ? portrait.id : findVolunteerPortraitId_(folder));

  if (documentUrl) {

    updateExisting_(sheet, 'Bénévoles', { submission_id: row.submission_id, document_url: documentUrl });

    updateExisting_(sheet, 'Toutes les inscriptions', { submission_id: row.submission_id, document_url: documentUrl });

  }

  try { ajouterSuiviBenevole_(row, folder.getUrl()); } catch (errSuiviBenevole) { Logger.log('Suivi bénévole : ' + errSuiviBenevole.message); }

  return { ok: !!documentUrl, name: name, version: VERSION, folder_url: folder.getUrl(), document_url: documentUrl,

    error: documentUrl ? undefined : docErrorMessage_('Fiche bénévole') };

}

// =====================================================================

// 05. ÉCRITURE DANS LES ONGLETS

// Même ordre au début de chaque onglet. Les colonnes inutiles sont omises.

// =====================================================================

// Un téléphone français déjà perdu son 0 dans le Sheet (782474438) : on le remet à l'affichage.
function telFr_(v) { const t = String(v === undefined || v === null ? '' : v).trim(); return /^[1-9]\d{8}$/.test(t) ? '0' + t : t; }
// Présentation : minimum de caractères obligatoire par pôle (les autres pôles gardent un minimum conseillé, sans blocage).
const PRESENTATION_MIN = { 'Atelier': 300 };
function columnsFor_(tab) {

  const byKey = key => COLUMNS.find(column => column.key === key);

  const select = keys => keys.map(byKey);

  // Dossier Drive et fiche participant juste après le nom, dans TOUS les onglets.

  // La référence d'inscription reste en dernière colonne, masquée : c'est la clé

  // technique qui évite les doublons après une coupure réseau.

  const front = ['category', 'name', 'drive_folder', 'document_url'];

  const contact = front.concat(['phone', 'email', 'first_name', 'last_name']);
  // v3.95 : « Dossier Médias » juste après « Dossier Drive », dans les onglets des pôles (pas Bénévoles, pas le récapitulatif)
  const contactPole = ['category', 'name', 'drive_folder', 'media_folder', 'document_url', 'phone', 'email', 'first_name', 'last_name'];

  const tail = ['submission_id'];

  if (tab === 'Toutes les inscriptions')

    return select(front.concat(['phone', 'email', 'timestamp'], tail));

  if (tab === 'Bénévoles')

    return select(contact.concat(['volunteer_team_1', 'volunteer_team_2', 'volunteer_final_team', 'volunteer_fallback', 'birth_date', 'volunteer_gender', 'volunteer_languages', 'volunteer_first_aid', 'volunteer_mantra_past', 'volunteer_mantra_detail', 'volunteer_other_festivals', 'volunteer_dates', 'volunteer_lodging', 'volunteer_license', 'volunteer_vehicle', 'conditions_acceptees', 'volunteer_motivation', 'timestamp'], tail));



  const presentation = ['post_title', 'subtitle', 'post_content', 'bio'];

  if (tab === 'Artistes') presentation.splice(1, 0, 'artist_type');

  else presentation.splice(1, 0, 'title_pro');

  const members = ['Artistes', 'Ateliers', 'Antre deux mondes'].includes(tab)

    ? [1, 2, 3, 4, 5, 6, 7, 8].flatMap(i => ['member_' + i + '_name', 'member_' + i + '_bio']) : [];

  const profiles = ['instagram', 'facebook', 'website', 'other_link', 'video_url'];

  const technical = tab === 'Artistes' ? ['duration', 'people_on_stage', 'sound_connections', 'flying_musicians', 'artist_lodging']

    : tab === 'Ateliers' ? ['duration', 'people_on_stage', 'sound_connections', 'technical_sheet', 'workshop_duration', 'workshop_capacity', 'workshop_audio', 'workshop_electricity', 'workshop_kw']

    : ['Bien-être', 'Artisanat', 'Antre deux mondes', 'Miam Miam', 'Autres'].includes(tab) ? ['stand_width_m', 'stand_depth_m', 'stand_electricity', 'stand_kw'] : [];

  const seo = ['seo_title', 'post_excerpt', 'slug'];

  return select(contactPole.concat(presentation, members, profiles, technical,

    ['other_needs'], seo, ['contract_file', 'payment_proof', 'insurance_file', 'insurance_note', 'hygiene_file', 'hygiene_note', 'accueil', 'accueil_data', 'consent', 'timestamp'], tail));

}



function ensureSheet_(book, tab) {

  const sheet = book.getSheetByName(tab) || book.insertSheet(tab);

  const columns = columnsFor_(tab);

  const labels = columns.map(column => column.label);



  if (sheet.getMaxColumns() < labels.length) {

    sheet.insertColumnsAfter(sheet.getMaxColumns(), labels.length - sheet.getMaxColumns());

  }



  if (sheet.getLastRow() <= 1) {

    sheet.getRange(1, 1, 1, sheet.getMaxColumns()).clearContent();

    sheet.getRange(1, 1, 1, labels.length).setValues([labels]);

    styleSheet_(sheet, columns, tab);

  } else {

    const current = sheet.getRange(1, 1, 1, labels.length).getValues()[0];

    if (JSON.stringify(current) === JSON.stringify(labels)) return sheet;

    const previous = sheet.getRange(1, 1, 1, Math.min(sheet.getLastColumn(), labels.length)).getValues()[0];

    if (JSON.stringify(previous) === JSON.stringify(labels.slice(0, previous.length))) {

      sheet.getRange(1, 1, 1, labels.length).setValues([labels]);

      styleSheet_(sheet, columns, tab);

    } else if (JSON.stringify(current) !== JSON.stringify(labels)) {

      return migrateSheet_(book, sheet, columns, tab);

    }

  }

  return sheet;

}



function migrateSheet_(book, previousSheet, columns, tab) {

  const oldRows = previousSheet.getDataRange().getValues();

  const oldLabels = oldRows[0];

  if (!['Catégorie', 'Email', 'Référence d’inscription'].every(label => oldLabels.includes(label))) {

    throw new Error('Onglet « ' + tab + ' » : colonnes inconnues. Vérifie les titres avant de migrer.');

  }

  const labels = columns.map(column => column.label);

  const records = oldRows.slice(1).map(values => labels.map(label => {

    const index = oldLabels.indexOf(label) >= 0
      ? oldLabels.indexOf(label)
      : label === 'Fiche de présentation'
        ? oldLabels.indexOf('Fiche récapitulative')
        : -1;

    return index < 0 ? '' : values[index];

  }));

  const prepared = book.insertSheet();

  try {

    if (prepared.getMaxColumns() < labels.length) {

      prepared.insertColumnsAfter(prepared.getMaxColumns(), labels.length - prepared.getMaxColumns());

    }

    if (records.length >= prepared.getMaxRows()) {

      prepared.insertRowsAfter(prepared.getMaxRows(), records.length - prepared.getMaxRows() + 1);

    }

    prepared.getRange(1, 1, 1, labels.length).setValues([labels]);

    if (records.length) {

      const range = prepared.getRange(2, 1, records.length, labels.length);

      range.setNumberFormat('@');

      range.setValues(records);

    }

    const backupName = tab + ' sauvegarde ' + Utilities.formatDate(new Date(), 'Europe/Paris', 'dd-MM-yyyy HH-mm-ss');

    previousSheet.setName(backupName);

    prepared.setName(tab);

    previousSheet.hideSheet();

    styleSheet_(prepared, columns, tab);

    console.log('Onglet « ' + tab + ' » converti : ' + records.length + ' inscriptions conservées, ancien onglet archivé.');

    return prepared;

  } catch (error) {

    if (prepared.getName() !== tab) book.deleteSheet(prepared);

    throw error;

  }

}



function append_(book, tab, row) {

  if (existingRow_(book, tab, row.submission_id)) return;



  const sheet = ensureSheet_(book, tab);

  const referenceColumn = columnsFor_(tab).findIndex(column => column.key === 'submission_id') + 1;

  if (referenceColumn) sheet.hideColumns(referenceColumn);

  ['first_name_2', 'last_name_2'].forEach(key => {

    const legacyColumn = columnsFor_(tab).findIndex(column => column.key === key) + 1;

    if (legacyColumn) sheet.hideColumns(legacyColumn);

  });

  const columns = columnsFor_(tab);

  const nextRow = sheet.getLastRow() + 1;

  if (nextRow > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 100);



  // Format texte : conserve notamment le zéro initial des téléphones.

  const target = sheet.getRange(nextRow, 1, 1, columns.length);

  target.setNumberFormat('@');

  target.setValues([columns.map(column => safeCell_(row[column.key]))]);

  target.setBackground(nextRow % 2 === 0 ? '#FFFDF9' : '#F5EFF8');

  target.setFontFamily('Arial').setFontSize(11).setFontColor('#30283C');

  target.setVerticalAlignment('top').setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);

  sheet.setRowHeight(nextRow, 42);

}



function updateExisting_(book, tab, row) {

  const sheet = ensureSheet_(book, tab);

  const columns = columnsFor_(tab);

  const referenceColumn = columns.findIndex(column => column.key === 'submission_id') + 1;

  const ids = sheet.getLastRow() > 1

    ? sheet.getRange(2, referenceColumn, sheet.getLastRow() - 1, 1).getValues()

    : [];

  const found = ids.findIndex(values => values[0] === row.submission_id);

  if (found < 0) return append_(book, tab, row);

  const target = sheet.getRange(found + 2, 1, 1, columns.length);

  const oldValues = target.getValues()[0];

  target.setNumberFormat('@');

  target.setValues([columns.map((column, index) =>

    Object.prototype.hasOwnProperty.call(row, column.key) ? safeCell_(row[column.key]) : oldValues[index]

  )]);

  sheet.hideColumns(referenceColumn);

}



// =====================================================================

// 06. PRÉSENTATION : couleurs du festival et navigation

// =====================================================================

const GROUP_COLORS = {

  contact: '#863368',

  presentation: '#715185',

  members: '#715185',

  photos: '#247A79',

  second: '#863368',

  links: '#247A79',

  lodging: '#863368',

  artisttech: '#A34D32',

  workshoptech: '#A34D32',

  standtech: '#A34D32',

  technical: '#A34D32',

  volunteer: '#8B671C',

  seo: '#5C667D',

  admin: '#5C667D'

};

const TAB_COLORS = {

  'Toutes les inscriptions': '#863368',

  'Artistes': '#A267AC',

  'Ateliers': '#319B9A',

  'Bien-être': '#709A71',

  'Artisanat': '#C68A47',

  'Antre deux mondes': '#79609C',

  'Miam Miam': '#CC795B',

  'Autres': '#8A8794',

  'Bénévoles': '#B08A35'

};



function styleSheet_(sheet, columns, tab) {

  sheet.setTabColor(TAB_COLORS[tab]);

  sheet.setHiddenGridlines(true);

  sheet.setFrozenRows(1);

  sheet.setFrozenColumns(2);



  const header = sheet.getRange(1, 1, 1, columns.length);

  header.setBackgrounds([columns.map(column => GROUP_COLORS[column.group])]);

  header.setFontFamily('Arial').setFontSize(11).setFontWeight('bold');

  header.setFontColor('#FFFFFF').setWrap(true).setVerticalAlignment('middle');

  sheet.setRowHeight(1, 58);

  columns.forEach((column, index) => sheet.setColumnWidth(index + 1, column.width));



  // Le filtre couvre aussi les prochaines lignes de réponses.

  const filter = sheet.getFilter();

  if (!filter) sheet.getRange(1, 1, sheet.getMaxRows(), columns.length).createFilter();

}



function safeCell_(value) {

  const s = clean_(value);

  return /^[=+@\t\r]/.test(s) ? "'" + s : s;

}

// =====================================================================

// 07. DOSSIERS ET PIÈCES JOINTES

// =====================================================================

function subfolder_(parent, name) {

  const found = parent.getFoldersByName(name);

  return found.hasNext() ? found.next() : parent.createFolder(name);

}



function categoryFolder_(root, category) {

  const name = TABS[category];

  const found = root.getFoldersByName(name);

  return found.hasNext() ? found.next() : root.createFolder(name);

}



function folderName_(category, name) {

  return category + ' - ' + name.replace(/[\\/:*?"<>|]/g, '-') + ' - ' + Utilities.formatDate(new Date(), 'Europe/Paris', 'dd-MM-yyyy');

}



// Document privé (contrat signé, preuve de paiement) : PDF ou image, jamais partagé publiquement.
// Le fichier est nommé « personne_date_document », par exemple ana-roche_2026-10-12_preuve-de-paiement.pdf
function saveDocument_(folder, input, personne, document, libelle, maxMo) {
  const text = String(input || '');
  const m = text.match(/^data:([a-z\/+.-]+);base64,/i);
  const types = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const mime = m ? m[1].toLowerCase() : '';
  if (!types[mime]) throw new Error(libelle + ' doit être un PDF ou une image (JPG, PNG, WebP).');
  const bytes = Utilities.base64Decode(text.substring(text.indexOf(',') + 1));
  if (bytes.length > maxMo * 1024 * 1024) throw new Error(libelle + ' dépasse ' + maxMo + ' Mo.');
  const jour = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd');
  const nom = (slug_(personne).substring(0, 40) || 'participant') + '_' + jour + '_' + document + '.' + types[mime];
  const file = folder.createFile(Utilities.newBlob(bytes, mime, nom));
  return 'https://drive.google.com/file/d/' + file.getId() + '/view';
}

function saveData_(folder, input, filename, mime, publicImage) {

  const text = String(input || '');

  const encoded = text.indexOf(',') < 0 ? text : text.substring(text.indexOf(',') + 1);

  const bytes = Utilities.base64Decode(encoded);

  if (mime === 'application/pdf' && bytes.length > 5 * 1024 * 1024) throw new Error('PDF supérieur à 5 Mo.');

  const file = folder.createFile(Utilities.newBlob(bytes, mime, filename));

  try {

    if (mime === 'image/jpeg' && publicImage !== false) {

      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    }

  } catch (error) {

    console.log('Partage photo restreint par Google Drive : ' + error.message);

  }

  return {

    id: file.getId(),

    link: 'https\://drive.google.com/uc?export=view&id=' + file.getId()

  };

}

// =====================================================================

// 08. FICHES RÉCAPITULATIVES PRIVÉES, AVEC PHOTOS INTÉGRÉES

// =====================================================================

function folderFromUrl_(url) {

  const match = String(url || '').match(/\/folders\/([^/?#]+)/);

  if (!match) throw new Error('Lien du dossier Drive invalide.');

  return DriveApp.getFolderById(match[1]);

}



function filesIn_(folder, subfolder) {

  const found = subfolder ? folder.getFoldersByName(subfolder) : null;

  const source = subfolder ? (found.hasNext() ? found.next() : null) : folder;

  if (!source) return [];

  const iterator = source.getFiles(), files = [];

  while (iterator.hasNext()) files.push(iterator.next());

  return files;

}



function findVolunteerPortraitId_(folder) {

  const portrait = filesIn_(folder).find(file => /-portrait\.jpe?g$/i.test(file.getName()));

  return portrait ? portrait.getId() : '';

}



function findPhotos_(folder) {

  const photos = folder.getFoldersByName('Photos');

  if (!photos.hasNext()) return { featured: '', gallery: [], portraits: [] };

  const photoFolder = photos.next();

  const featured = filesIn_(photoFolder).find(file => /-principale\.jpe?g$/i.test(file.getName()));

  const gallery = filesIn_(photoFolder, 'Galerie').filter(file => /\.jpe?g$/i.test(file.getName()))

    .sort((a, b) => a.getName().localeCompare(b.getName(), 'fr', { numeric: true }));

  const portraits = filesIn_(photoFolder, 'Portraits').filter(file => /-portrait-\d+\.jpe?g$/i.test(file.getName()))

    .sort((a, b) => Number(a.getName().match(/-(\d+)\.jpe?g$/i)[1]) - Number(b.getName().match(/-(\d+)\.jpe?g$/i)[1]));

  return { featured: featured ? featured.getId() : '', gallery: gallery.map(file => file.getId()), portraits: portraits.map(file => file.getId()) };

}



function existingDoc_(folder, prefix, title) {

  const docs = filesIn_(folder).filter(file => file.getMimeType() === 'application/vnd.google-apps.document' && file.getName().indexOf(prefix) === 0);

  const doc = docs.length ? DocumentApp.openById(docs[0].getId()) : DocumentApp.create(title);

  if (docs.length) doc.getBody().clear();

  return { doc: doc, isNew: !docs.length };

}



// ---------- Mise en page des fiches (A4, couleurs du festival) ----------

const DOC_COLORS = {

  violet: '#6E5BD0', purple: '#8F7BDB', teal: '#2F7F86', ink: '#30283C',
  grey: '#5C667D', cream: '#FFFDF9', lilac: '#F1ECFA', white: '#FFFFFF', banner: '#E4DAF6'

};

const DOC_WIDTH = 515;



function docSetup_(body) {

  body.setPageWidth(595.28);

  body.setPageHeight(841.89);

  body.setMarginTop(36);

  body.setMarginBottom(36);

  body.setMarginLeft(40);

  body.setMarginRight(40);

}



function docSpacer_(body, size) {

  const p = body.appendParagraph(' ');

  p.editAsText().setFontSize(size || 6);

  p.setSpacingBefore(0);

  p.setSpacingAfter(0);

  return p;

}



function docCellStyle_(cell, background, padding) {

  if (background) cell.setBackgroundColor(background);

  cell.setPaddingTop(padding);

  cell.setPaddingBottom(padding);

  cell.setPaddingLeft(padding);

  cell.setPaddingRight(padding);

}



function docCellText_(cell, value, size, color, bold) {

  const first = cell.getChild(0).asParagraph();

  const reuse = cell.getNumChildren() === 1 && first.getText() === '' &&

    !first.findElement(DocumentApp.ElementType.INLINE_IMAGE);

  const p = reuse ? first : cell.appendParagraph('');

  p.setText(String(value));

  const text = p.editAsText();

  text.setFontFamily('Arial');

  text.setFontSize(size || 10);

  text.setForegroundColor(color || DOC_COLORS.ink);

  text.setBold(!!bold);

  p.setLineSpacing(1.25);

  p.setSpacingBefore(0);

  p.setSpacingAfter(3);

  return p;

}



function docTable_(body, columns, widths, borderWidth, borderColor) {

  const table = body.appendTable([columns.map(() => '')]);

  table.setBorderWidth(borderWidth || 0);

  if (borderColor) table.setBorderColor(borderColor);

  widths.forEach((width, index) => table.setColumnWidth(index, width));

  return table;

}



function docPutImage_(paragraph, id, maxWidth, maxHeight) {

  try {

    const image = paragraph.appendInlineImage(DriveApp.getFileById(id).getBlob());

    const w = image.getWidth(), h = image.getHeight();

    if (w > 0 && h > 0) {

      const scale = Math.min(maxWidth / w, maxHeight / h, 1);

      image.setWidth(Math.max(1, Math.round(w * scale)));

      image.setHeight(Math.max(1, Math.round(h * scale)));

    }

    return true;

  } catch (error) {

    console.log('Photo non insérée : ' + error.message);

    return false;

  }

}



// ---------- Habillage aquarelle des documents ----------
// Les images viennent du dossier ASSETS du Drive (noms exacts des fichiers). Si une image manque, le document reste beau sans elle.
// Facultatif : une image large nommée « DOC BANNER.png » (environ 1030 x 240) s'affiche en bandeau tout en haut.
const DOC_ASSETS_FOLDER_ID = '1dhgjjb7ZN1d2WTGzEm_BXABWWAGHEqVq';
const DOC_ICONES_POLES = {
  'Artiste': 'ICON ARTISTE.png', 'Atelier': 'ICON ATELIER.png', 'Bien-être': 'ICON BIEN-ETRE.png', 'Artisan': 'ICON ARTISAN.png',
  "L'Antre deux mondes": 'ICON MOON AND START - ENTRE DEUX MONDES.png', 'Stand / Miam Miam': 'ICON FOOD TRUCK.png', 'Autre': 'ICON STAND.png', 'Bénévole': 'BENEVOLES.png'
};
const DOC_POLE_COULEURS = {
  'Artiste': ['#FFE3F2', '#7A0F52'], 'Atelier': ['#D6F4F6', '#06505E'], 'Bien-être': ['#DDF2E4', '#1F5E3A'], 'Artisan': ['#FBEFD2', '#6B4A08'],
  "L'Antre deux mondes": ['#E9DDF5', '#4B1E6B'], 'Stand / Miam Miam': ['#FFE1D6', '#8A3012'], 'Autre': ['#ECE8F4', '#43296F'], 'Bénévole': ['#D3EEF1', '#07505E']
};
const DOC_ASSET_CACHE_ = {};

// ---------- PDF de la fiche, à côté du Google Doc (s'ouvre bien partout, y compris sur téléphone) ----------
// Ne bloque jamais la création de la fiche : en cas d'erreur, on garde seulement le Doc.
// v3.119 : le PDF garde le même fichier (donc le même lien) : seul son contenu est remplacé (service avancé Drive).
// Si le Doc a changé de nom, l'ancien PDF (nom de l'ancien Doc) est repris et renommé. Si le remplacement échoue, on revient à l'ancienne façon.
function exporterFichePdf_(docId, folder) {
  try {
    const source = DriveApp.getFileById(docId);
    const nom = source.getName() + '.pdf';
    const blob = source.getAs('application/pdf').setName(nom);
    const props = PropertiesService.getScriptProperties(), cle = 'pdf_fiche_' + docId;
    let pdf = null;
    try { const id = props.getProperty(cle); if (id) { const f = DriveApp.getFileById(id); if (!f.isTrashed()) pdf = f; } } catch (errId) { pdf = null; }
    if (!pdf) { const it = folder.getFilesByName(nom); if (it.hasNext()) pdf = it.next(); }
    if (pdf) {
      try {
        Drive.Files.update({ name: nom }, pdf.getId(), blob);
        props.setProperty(cle, pdf.getId());
        const doublons = folder.getFilesByName(nom);
        while (doublons.hasNext()) { const x = doublons.next(); if (x.getId() !== pdf.getId()) x.setTrashed(true); }
        return pdf.getUrl();
      } catch (errMaj) {
        console.log('PDF non remplacé sur place, nouveau fichier : ' + (errMaj && errMaj.message ? errMaj.message : errMaj));
      }
    }
    const anciens = folder.getFilesByName(nom);
    while (anciens.hasNext()) anciens.next().setTrashed(true);   // une fiche reconstruite remplace son ancien PDF
    const neuf = folder.createFile(blob);
    try { props.setProperty(cle, neuf.getId()); } catch (errP) { /* sans effet */ }
    return neuf.getUrl();
  } catch (err) {
    console.log('PDF de la fiche non créé : ' + (err && err.message ? err.message : err));
    return '';
  }
}

// Retrouve le PDF d'une fiche (même nom que le Doc, dans le même dossier). Vide si aucun.
// L'identifiant d'un Doc se lit dans plusieurs formes d'adresse : .../d/ID/edit ou ...open?id=ID.
function idDocDepuisUrl_(url) {
  const t = String(url || '');
  const m = t.match(/\/d\/([a-zA-Z0-9_-]{5,})/) || t.match(/[?&]id=([a-zA-Z0-9_-]{5,})/);
  return m ? m[1] : '';
}
function lienPdfFiche_(urlFiche, urlDossier) {
  try {
    const idDoc = idDocDepuisUrl_(urlFiche);
    if (!idDoc || !urlDossier) return '';
    const nom = DriveApp.getFileById(idDoc).getName() + '.pdf';
    const it = folderFromUrl_(urlDossier).getFilesByName(nom);
    return it.hasNext() ? it.next().getUrl() : '';
  } catch (err) {
    return '';
  }
}


function docAssetId_(nom) {
  if (nom in DOC_ASSET_CACHE_) return DOC_ASSET_CACHE_[nom];
  let id = '';
  try {
    const it = DriveApp.getFolderById(DOC_ASSETS_FOLDER_ID).getFilesByName(nom);
    if (it.hasNext()) id = it.next().getId();
  } catch (err) { id = ''; }
  DOC_ASSET_CACHE_[nom] = id;
  return id;
}

function docHero_(body, kicker, title, subtitle, pole) {
  const banniere = docAssetId_('DOC BANNER.png');
  if (banniere) {
    const b = body.appendParagraph('');
    b.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    b.setSpacingBefore(0);
    b.setSpacingAfter(0);
    docPutImage_(b, banniere, DOC_WIDTH, 150);
  }
  const table = docTable_(body, ['', ''], [92, DOC_WIDTH - 92]);
  const left = table.getRow(0).getCell(0), right = table.getRow(0).getCell(1);
  docCellStyle_(left, DOC_COLORS.banner, 14);
  docCellStyle_(right, DOC_COLORS.banner, 18);
  left.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER);
  right.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER);
  const lotus = docAssetId_('LOTUS PORTAL LOGO.png');
  if (lotus) docPutImage_(left.getChild(0).asParagraph(), lotus, 64, 46);
  docCellText_(right, kicker, 9, DOC_COLORS.violet, true);
  docCellText_(right, title, 24, DOC_COLORS.ink, true);
  if (subtitle) docCellText_(right, subtitle, 13, DOC_COLORS.grey, false);
  docPole_(body, pole);
}

// Étiquette de catégorie : l'icône aquarelle + le nom sur fond pastel.
function docPole_(body, pole) {
  if (!pole) return;
  docSpacer_(body, 6);
  const table = docTable_(body, ['', ''], [42, 190]);
  const icone = table.getRow(0).getCell(0), etiquette = table.getRow(0).getCell(1);
  const couleurs = DOC_POLE_COULEURS[pole] || DOC_POLE_COULEURS['Autre'];
  docCellStyle_(icone, null, 3);
  docCellStyle_(etiquette, couleurs[0], 7);
  etiquette.setPaddingLeft(14);
  icone.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER);
  etiquette.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER);
  const fichier = docAssetId_(DOC_ICONES_POLES[pole] || '');
  if (fichier) docPutImage_(icone.getChild(0).asParagraph(), fichier, 34, 34);
  docCellText_(etiquette, pole, 11, couleurs[1], true);
  docSpacer_(body, 4);
}

function docSection_(body, label, color) {
  docSpacer_(body, 8);
  const table = docTable_(body, [''], [DOC_WIDTH]);
  const cell = table.getRow(0).getCell(0);
  docCellStyle_(cell, DOC_COLORS.lilac, 8);
  cell.setPaddingLeft(14);
  docCellText_(cell, label, 11, color || DOC_COLORS.violet, true);
  docSpacer_(body, 4);
}

// Cases pastel en deux colonnes (besoins techniques).
function docTiles_(body, rows) {
  const filled = rows.filter(pair => String(pair[1] == null ? '' : pair[1]).trim() !== '');
  if (!filled.length) return;
  const grille = [];
  for (let i = 0; i < filled.length; i += 2) grille.push(['', '']);
  const table = body.appendTable(grille);
  table.setBorderWidth(6);
  table.setBorderColor(DOC_COLORS.white);
  const moitie = Math.floor(DOC_WIDTH / 2);
  table.setColumnWidth(0, moitie);
  table.setColumnWidth(1, DOC_WIDTH - moitie);
  const palettes = [['#E6DEF6', '#43296F'], ['#D3EEF1', '#07505E'], ['#FBEFD2', '#6B4A08'], ['#DDF2E4', '#1F5E3A']];
  filled.forEach((pair, k) => {
    const cell = table.getRow(Math.floor(k / 2)).getCell(k % 2);
    const pal = palettes[k % palettes.length];
    docCellStyle_(cell, pal[0], 9);
    docCellText_(cell, String(pair[0]), 8, pal[1], false);
    docCellText_(cell, String(pair[1]), 11, pal[1], true);
  });
}

// Petites feuilles en fin de document.
function docFeuilles_(body) {
  const id = docAssetId_('BACKGROUND OVERLAY 1.png');
  if (!id) return;
  const p = body.appendParagraph('');
  p.setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
  p.setSpacingBefore(6);
  p.setSpacingAfter(0);
  docPutImage_(p, id, 110, 118);
}

function docBodyText_(body, value) {

  const p = body.appendParagraph(String(value || '').trim() || '-');

  const text = p.editAsText();

  text.setFontFamily('Arial');

  text.setFontSize(11);

  text.setForegroundColor(DOC_COLORS.ink);

  text.setBold(false);

  p.setLineSpacing(1.4);

  p.setSpacingBefore(0);

  p.setSpacingAfter(8);

  return p;

}



function docInfo_(body, rows) {

  const filled = rows.filter(pair => String(pair[1] == null ? '' : pair[1]).trim() !== '');

  if (!filled.length) return;

  const table = body.appendTable(filled.map(pair => [String(pair[0]), String(pair[1])]));

  table.setBorderWidth(0);

  table.setColumnWidth(0, 160);

  table.setColumnWidth(1, DOC_WIDTH - 160);

  for (let i = 0; i < filled.length; i++) {

    for (let j = 0; j < 2; j++) {

      const cell = table.getRow(i).getCell(j);

      docCellStyle_(cell, i % 2 === 0 ? DOC_COLORS.cream : DOC_COLORS.lilac, 7);

      const text = cell.editAsText();

      text.setFontFamily('Arial');

      text.setFontSize(10);

      text.setForegroundColor(j === 0 ? DOC_COLORS.grey : DOC_COLORS.ink);

      text.setBold(j === 0);

    }

  }

}



function docLinkLine_(body, label, url) {

  if (!url) return;

  const p = body.appendParagraph(label + ' : ' + url);

  const text = p.editAsText();

  text.setFontFamily('Arial');

  text.setFontSize(10);

  text.setBold(false);

  text.setForegroundColor(DOC_COLORS.teal);

  text.setLinkUrl(String(url));

  p.setSpacingBefore(0);

  p.setSpacingAfter(4);

}



function docFeatured_(body, id) {

  const p = body.appendParagraph('');

  p.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

  p.setSpacingBefore(0);

  p.setSpacingAfter(0);

  docPutImage_(p, id, DOC_WIDTH, 300);

}



function docPersonCard_(body, index, name, bio, portraitId) {

  docSpacer_(body, 6);

  const table = docTable_(body, ['', ''], [170, DOC_WIDTH - 170]);

  const left = table.getRow(0).getCell(0), right = table.getRow(0).getCell(1);

  docCellStyle_(left, DOC_COLORS.lilac, 12);

  docCellStyle_(right, DOC_COLORS.lilac, 14);

  left.setVerticalAlignment(DocumentApp.VerticalAlignment.TOP);

  right.setVerticalAlignment(DocumentApp.VerticalAlignment.TOP);

  const p = left.getChild(0).asParagraph();

  p.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

  if (portraitId) docPutImage_(p, portraitId, 146, 190);

  docCellText_(right, 'PERSONNE ' + index, 8, DOC_COLORS.purple, true);

  docCellText_(right, name, 15, DOC_COLORS.ink, true);

  docCellText_(right, bio || '-', 10, DOC_COLORS.ink, false);

}



function docGallery_(body, ids) {

  if (!ids.length) return;

  const perRow = 2, width = Math.floor(DOC_WIDTH / perRow);

  const rows = [];

  for (let i = 0; i < ids.length; i += perRow) rows.push(['', '']);

  const table = body.appendTable(rows);

  table.setBorderColor(DOC_COLORS.white);

  table.setBorderWidth(4);

  table.setColumnWidth(0, width);

  table.setColumnWidth(1, DOC_WIDTH - width);

  ids.forEach((id, i) => {

    const cell = table.getRow(Math.floor(i / perRow)).getCell(i % perRow);

    docCellStyle_(cell, DOC_COLORS.cream, 4);

    const p = cell.getChild(0).asParagraph();

    p.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

    docPutImage_(p, id, width - 14, 280);

  });

}



function createVolunteerSummary_(folder, row, portraitId) {

  try {

    const title = 'Bénévole - ' + row.name;

    const result = existingDoc_(folder, title, title + ' - ' + FESTIVAL);

    const doc = result.doc, body = doc.getBody();

    docSetup_(body);

    docHero_(body, FESTIVAL.toUpperCase() + '  ·  CANDIDATURE BÉNÉVOLE', row.name, '', 'Bénévole');

    docSpacer_(body, 8);



    const card = docTable_(body, ['', ''], [200, DOC_WIDTH - 200]);

    const left = card.getRow(0).getCell(0), right = card.getRow(0).getCell(1);

    docCellStyle_(left, DOC_COLORS.lilac, 14);

    docCellStyle_(right, DOC_COLORS.lilac, 18);

    left.setVerticalAlignment(DocumentApp.VerticalAlignment.TOP);

    right.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER);

    const portraitParagraph = left.getChild(0).asParagraph();

    portraitParagraph.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

    if (!portraitId || !docPutImage_(portraitParagraph, portraitId, 172, 230)) {

      docCellText_(left, 'Portrait non reçu', 10, DOC_COLORS.grey, false);

    }

    docCellText_(right, 'CONTACT', 8, DOC_COLORS.purple, true);

    docCellText_(right, row.name, 16, DOC_COLORS.ink, true);

    if (row.email) docCellText_(right, row.email, 11, DOC_COLORS.ink, false);

    if (row.phone) docCellText_(right, row.phone, 11, DOC_COLORS.ink, false);

    if (row.timestamp) docCellText_(right, 'Reçu le ' + row.timestamp, 9, DOC_COLORS.grey, false);



    docSection_(body, 'PÔLES PRÉFÉRÉS');

    const poles = docTable_(body, ['', ''], [Math.floor(DOC_WIDTH / 2), DOC_WIDTH - Math.floor(DOC_WIDTH / 2)], 4, DOC_COLORS.white);

    [[row.volunteer_team_1, ['#E6DEF6', '#43296F']], [row.volunteer_team_2, ['#D3EEF1', '#07505E']]].forEach((pole, i) => {
      const cell = poles.getRow(0).getCell(i);
      docCellStyle_(cell, pole[1][0], 14);
      cell.setVerticalAlignment(DocumentApp.VerticalAlignment.CENTER);
      docCellText_(cell, pole[0] || '-', 11, pole[1][1], true);

    });



    docSection_(body, 'INFORMATIONS DE LA CANDIDATURE');
    docInfo_(body, [
      ['Si pôles complets', row.volunteer_fallback], ['Disponibilités', row.volunteer_dates], ['Hébergement', row.volunteer_lodging],
      ['Genre', row.volunteer_gender], ['Langues', row.volunteer_languages], ['Premiers secours', row.volunteer_first_aid],
      ['A déjà participé au Mantra Joie', [row.volunteer_mantra_past, row.volunteer_mantra_detail].filter(Boolean).join(' : ')],
      ['Autres festivals', row.volunteer_other_festivals], ['Permis B', row.volunteer_license], ['Véhicule personnel', row.volunteer_vehicle]
    ]);

    docSection_(body, 'MOTIVATION ET COMPÉTENCES');

    docBodyText_(body, row.volunteer_motivation);

    docSpacer_(body, 6);

    docLinkLine_(body, 'Ouvrir le dossier Drive', folder.getUrl());

    docFeuilles_(body);
    doc.saveAndClose();

    if (result.isNew) DriveApp.getFileById(doc.getId()).moveTo(folder);

    exporterFichePdf_(doc.getId(), folder);   // copie PDF à côté du Doc

    return doc.getUrl();

  } catch (error) {

    LAST_DOC_ERROR = error.message;

    console.log('Fiche bénévole non créée : ' + error.message);

    return '';

  }

}



function createSummary_(folder, row, assets, book, tab) {

  try {

    assets = assets || findPhotos_(folder);

    if (!assets.featured) throw new Error('Photo principale introuvable dans le dossier.');

    const title = row.category + ' - ' + row.name;

    const result = existingDoc_(folder, title, title + ' - ' + FESTIVAL);

    const doc = result.doc, body = doc.getBody();

    docSetup_(body);



    const kicker = FESTIVAL.toUpperCase() + '  ·  DOSSIER FINAL' +
      (row.artist_type ? '  ·  ' + String(row.artist_type).toUpperCase() : '');
    docHero_(body, kicker, row.post_title || row.name, row.subtitle, row.category);

    docFeatured_(body, assets.featured);

    docSpacer_(body, 6);

    docInfo_(body, [

      ['Contact', [row.first_name, row.last_name].filter(Boolean).join(' ')],

      ['Email', row.email],

      ['Téléphone', row.phone]

    ]);



    docSection_(body, 'INFORMATIONS SEO / RÉFÉRENCEMENT', DOC_COLORS.teal);

    docInfo_(body, [

      ['Mot-clé principal', row.category === 'Artiste' ? row.name : row.title_pro || row.name],

      ['Mot-clé secondaire', row.artist_type],

      ['Titre SEO', row.seo_title],

      ['Slug', row.slug],

      ['Méta description', row.post_excerpt],

      ['Texte alternatif de la photo principale', row.alt_text || row.name + ' au ' + FESTIVAL]

    ]);



    if (String(row.artist_lodging || '').trim()) {
      docSection_(body, 'HÉBERGEMENT', DOC_COLORS.violet || '#863368');
      docTiles_(body, [['Hébergement', row.artist_lodging]]);
    }

    docSection_(body, 'PRÉSENTATION');

    docBodyText_(body, row.post_content);

    if (row.bio) {

      docSection_(body, 'BIO');

      docBodyText_(body, row.bio);

    }



    for (let i = 1; i <= 8; i++) {

      if (!row['member_' + i + '_name']) continue;

      if (i === 1 || !row['member_' + (i - 1) + '_name']) docSection_(body, 'PERSONNES');

      docPersonCard_(body, i, row['member_' + i + '_name'], row['member_' + i + '_bio'], assets.portraits[i - 1]);

    }



    if (assets.gallery.length) {

      docSection_(body, 'GALERIE');

      docGallery_(body, assets.gallery.slice(0, 6));

    }



    const links = [['Instagram', 'instagram'], ['Facebook', 'facebook'], ['Site web', 'website'], ['Autre lien', 'other_link'], ['Vidéo', 'video_url']]

      .filter(pair => row[pair[1]]);

    if (links.length) {

      docSection_(body, 'LIENS');

      links.forEach(pair => docLinkLine_(body, pair[0], row[pair[1]]));

    }



    const techKeys = ['duration', 'people_on_stage', 'sound_connections', 'flying_musicians', 'workshop_duration', 'workshop_capacity',

      'workshop_audio', 'workshop_electricity', 'workshop_kw', 'stand_width_m', 'stand_depth_m', 'stand_electricity', 'stand_kw', 'other_needs'];

    const techRows = techKeys

      .map(key => [COLUMNS.find(item => item.key === key).label, row[key]])

      .filter(pair => String(pair[1] == null ? '' : pair[1]).trim() !== '');

    const pdf = filesIn_(folder).find(file => file.getName() === 'fiche-technique.pdf');

    if (techRows.length || pdf) {

      docSection_(body, 'BESOINS TECHNIQUES', '#9A6B2F');
      docTiles_(body, techRows);

      if (pdf) {

        docSpacer_(body, 4);

        docLinkLine_(body, 'Fiche technique PDF', pdf.getUrl());

      }

    }



    docSection_(body, 'LIENS DU DOSSIER');

    const categorySheet = book.getSheetByName(tab);

    const reference = columnsFor_(tab).findIndex(column => column.key === 'submission_id') + 1;

    const rows = categorySheet.getLastRow() > 1 ? categorySheet.getRange(2, reference, categorySheet.getLastRow() - 1, 1).getValues() : [];

    const rowNumber = rows.findIndex(values => values[0] === row.submission_id) + 2;

    if (rowNumber > 1) docLinkLine_(body, 'Ouvrir la ligne du Google Sheet', book.getUrl() + '#gid=' + categorySheet.getSheetId() + '&range=A' + rowNumber);

    docLinkLine_(body, 'Ouvrir le dossier Drive', folder.getUrl());

    if (row.timestamp) docBodyText_(body, 'Reçu le ' + row.timestamp);

    docFeuilles_(body);
    doc.saveAndClose();

    if (result.isNew) DriveApp.getFileById(doc.getId()).moveTo(folder);

    exporterFichePdf_(doc.getId(), folder);   // copie PDF à côté du Doc

    return doc.getUrl();

  } catch (error) {

    LAST_DOC_ERROR = error.message;

    console.log('Fiche de présentation non créée : ' + error.message);

    return '';

  }

}



function clean_(value) {

  return (value == null ? '' : String(value)).trim().replace(/[\u2013\u2014]/g, '-');

}



function roleByCategory_(category) {

  const roles = {

    'Atelier': 'atelier', 'Bien-être': 'bien-etre', 'Artisan': 'stand artisan',

    "L'Antre deux mondes": "l'Antre deux mondes", 'Stand / Miam Miam': 'stand'

  };

  return roles[category] || 'participant';

}



function slug_(value) {

  return clean_(value)

    .toLowerCase()

    .normalize('NFD')

    .replace(/[\u0300-\u036f]/g, '')

    .replace(/[^a-z0-9]+/g, '-')

    .replace(/^-+|-+$/g, '')

    .substring(0, 70)

    .replace(/-+$/, '');

}



function timestamp_() {

  return Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd HH:mm');

}



function json_(value) {

  return ContentService.createTextOutput(JSON.stringify(value))

    .setMimeType(ContentService.MimeType.JSON);

}



// =====================================================================

// 09. NOUVEL ENVOI OU NOUVELLE TENTATIVE ?

// Réutilise la référence pour éviter les doublons après une coupure réseau.

// =====================================================================

function existingRow_(book, tab, id) {

  if (!tab || !id) return null;

  const sheet = book.getSheetByName(tab);

  if (!sheet || sheet.getLastRow() < 2) return null;



  const rows = sheet.getDataRange().getValues();

  const columns = columnsFor_(tab);

  const reference = rows[0].indexOf('Référence d’inscription');

  if (reference < 0) return null;



  const found = rows.slice(1).find(row => row[reference] === id);

  if (!found) return null;



  const result = {};

  columns.forEach(column => {

    const index = rows[0].indexOf(column.label);

    if (index >= 0) result[column.key] = found[index];

  });

  return result;

}



// =====================================================================

// 10. INITIALISATION : à exécuter une fois depuis l’éditeur Apps Script

// Crée les onglets, conserve les lignes et répare les dossiers bénévoles manquants.

// =====================================================================

function initialiser2027() {

  const book = classeur_();

  racineEdition_().getName();



  ['Toutes les inscriptions'].concat(Object.values(TABS)).forEach(tab => {

    const sheet = ensureSheet_(book, tab);

    styleSheet_(sheet, columnsFor_(tab), tab);

    const referenceColumn = columnsFor_(tab).findIndex(column => column.key === 'submission_id') + 1;

    if (referenceColumn) sheet.hideColumns(referenceColumn);

    ['first_name_2', 'last_name_2'].forEach(key => {

      const legacyColumn = columnsFor_(tab).findIndex(column => column.key === key) + 1;

      if (legacyColumn) sheet.hideColumns(legacyColumn);

    });

  });

  reparerDossiersBenevoles_(book);

  reconstruireFichesExistantes_(book);

  console.log('Mantra Joie 2027 prêt : ' + book.getUrl());

}



// Refait le Google Doc d'une seule ligne (participant ou bénévole) et met à jour son lien dans le Sheet. Retourne l'adresse du document, ou '' si le document n'a pas pu être créé.
function reconstruireUneFiche_(book, tab, row) {
  const folder = folderFromUrl_(row.drive_folder);
  const url = tab === 'Bénévoles'
    ? createVolunteerSummary_(folder, row, findVolunteerPortraitId_(folder))
    : createSummary_(folder, row, findPhotos_(folder), book, tab);
  if (!url) return '';
  updateExisting_(book, tab, { submission_id: row.submission_id, document_url: url });
  updateExisting_(book, 'Toutes les inscriptions', { submission_id: row.submission_id, document_url: url });
  return url;
}

function reconstruireFichesExistantes_(book) {
  let repaired = 0, missing = 0;
  Object.values(TABS).forEach(tab => {
    const sheet = book.getSheetByName(tab);
    if (!sheet || sheet.getLastRow() < 2) return;
    const columns = columnsFor_(tab);
    const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, columns.length).getValues();
    values.forEach(cells => {
      const row = {};
      columns.forEach((column, index) => row[column.key] = cells[index]);
      if (!row.submission_id || !row.drive_folder) return;
      try {
        const url = reconstruireUneFiche_(book, tab, row);
        if (!url) { missing++; return; }
        repaired++;
      } catch (error) {
        missing++;
        console.log('Fiche non reconstruite (' + row.name + ') : ' + error.message);
      }
    });
  });
  console.log('Fiches reconstruites : ' + repaired + ' ; à vérifier : ' + missing + '.');
}

function reparerDossiersBenevoles_(book) {

  const sheet = ensureSheet_(book, 'Bénévoles');

  if (sheet.getLastRow() < 2) return;

  const columns = columnsFor_('Bénévoles');

  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, columns.length).getValues();

  const root = racineEdition_();

  let repaired = 0;

  data.forEach(values => {

    const row = {};

    columns.forEach((column, index) => row[column.key] = values[index]);

    if (!row.submission_id || !row.name || !row.email || row.drive_folder) return;

    const folder = categoryFolder_(root, 'Bénévole').createFolder(folderName_('Bénévole', row.name));

    row.drive_folder = folder.getUrl();

    row.document_url = createVolunteerSummary_(folder, row, null);

    updateExisting_(book, 'Bénévoles', { submission_id: row.submission_id, drive_folder: row.drive_folder, document_url: row.document_url });

    updateExisting_(book, 'Toutes les inscriptions', { submission_id: row.submission_id, drive_folder: row.drive_folder, document_url: row.document_url });

    repaired++;

  });

  if (repaired) console.log(repaired + ' dossier(s) bénévole(s) ajoutés. Les portraits non reçus doivent être envoyés de nouveau.');

}