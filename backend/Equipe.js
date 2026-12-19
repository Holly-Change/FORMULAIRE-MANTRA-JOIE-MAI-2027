/**
 * PORTAIL FESTIVAL : connexion par mot de passe partagé + liste des candidatures.
 *
 * - Le mot de passe est la ligne « mot_de_passe_equipe » de l'onglet Réglages.
 * - Vide = l'espace équipe est fermé. Le changer déconnecte tout le monde.
 * - 5 essais ratés = connexion bloquée 15 minutes pour tout le monde
 *   (impossible de savoir qui essaie, donc le blocage est global).
 * - Le mode TEST/REEL n'est jamais modifiable depuis l'espace équipe.
 */
const EQ_SESSION_SECONDES = 21600; // 6 h, maximum de CacheService
const EQ_MAX_ECHECS = 5;
const EQ_BLOCAGE_SECONDES = 900;   // 15 min

function eqHash_(texte) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'mantra-equipe|' + String(texte)));
}

function eqMotDePasse_() {
  return String(lireReglages_().mot_de_passe_equipe || '').trim();
}

// =====================================================================
// COMPTES ET RÔLES
// - Administrateur : toi. Mot de passe à part (menu Portail du Sheet), ouvre Administration, les sauvegardes et la restauration.
// - Organisatrice principale (rôle « maitre ») : voit et fait tout, IBAN compris, sauf Administration.
// - Référente : ne voit que son ou ses pôles (listes, fiches, emails, photos, statistiques, réglages de son pôle). Pas d'IBAN.
// Chaque compte a son propre code. Le code de départ est tiré au hasard, montré une seule fois à l'administrateur, et la personne doit
// le remplacer par le sien dès sa première connexion. Les codes ne sont jamais écrits en clair : seule leur empreinte est gardée
// (dans les propriétés du script, pas dans le Sheet). Le serveur refuse ce qu'un compte n'a pas le droit de faire : cacher un bouton ne suffit pas.
// Le mot de passe commun d'avant (« mot_de_passe_equipe ») reste valable comme compte « Équipe » avec tous les droits, jusqu'à ce
// que l'administrateur le vide une fois les comptes créés.
// =====================================================================
let EQ_AUTEUR = '';
const EQ_OPS_ADMIN = ['expediteur_lire', 'expediteur_ecrire', 'expediteur_tester', 'options_lire', 'options_ecrire', 'licence_lire', 'licence_ecrire', 'edition_creer', 'edition_statut', 'admin_lire', 'admin_ecrire', 'nouvelle_edition_apercu', 'nouvelle_edition', 'sauvegardes_lire', 'sauvegarde_faire', 'sauvegarde_detail', 'sauvegarde_restaurer', 'sauvegarde_supprimer', 'sauvegarde_auto', 'iban_lire', 'comptes_lire', 'compte_creer', 'compte_modifier', 'compte_reinitialiser', 'compte_supprimer', 'compte_inviter', 'profil_supprimer', 'corbeille_lire', 'profil_restaurer'];   // ces opérations ont leur propre mot de passe (administrateur)
const EQ_ROLES = ['maitre', 'referente'];
const EQ_POLE_PLANNING_BEN = 'Planning bénévoles';   // v3.103 : sous-référente d'une équipe de bénévoles (planning de ses équipes seulement)
function eqPolesAssignables_() { return CATEGORIES.concat(['Bénévoles', EQ_POLE_PLANNING_BEN]); }
function eqComptesLire_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('comptes') || '[]'); } catch (err) { return []; }
}
function eqComptesEcrire_(liste) {
  const texte = JSON.stringify(liste);
  if (texte.length > 8500) throw new Error('Trop de comptes pour la mémoire du Portail (limite de Google : 9 Ko). Supprime les comptes qui ne servent plus.');
  PropertiesService.getScriptProperties().setProperty('comptes', texte);
}
function eqCompteHash_(code, sel) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'mantra-compte|' + sel + '|' + String(code)));
}
function eqCodeAleatoire_() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // sans 0/O ni 1/I/L : pas de confusion à la lecture
  const source = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  let code = '';
  for (let i = 0; i < 10; i++) code += alphabet.charAt(parseInt(source.substr(i * 3, 3), 16) % alphabet.length);
  return code;
}
function eqCompteAdminHash_() { return PropertiesService.getScriptProperties().getProperty('admin_hash') || ''; }
function eqCompteVue_(c) { return { id: c.id, nom: c.nom, role: c.role, poles: c.role === 'maitre' ? [] : (c.poles || []), equipes: c.role === 'maitre' ? [] : (c.equipes || []), parent: c.parent || '', doit_changer: !!c.doit_changer }; }
function eqComptePublic_(sess) { return { nom: sess.nom, role: sess.role, poles: sess.poles, equipes: sess.equipes || [], doit_changer: !!sess.doit_changer }; }

// La session d'un jeton : le compte (relu à chaque fois, donc un changement de droits ou de code agit tout de suite), ou null.
function eqSessionLire_(jeton) {
  if (!/^[a-f0-9]{64}$/.test(jeton || '')) return null;
  const brut = CacheService.getScriptCache().get('eq_jeton_' + jeton);
  if (!brut) return null;
  let s = null;
  try { s = JSON.parse(brut); } catch (err) { s = null; }
  const commun = eqMotDePasse_();
  const equipe = { id: 'commun', nom: 'Équipe', role: 'maitre', poles: [], doit_changer: false };
  if (!s || typeof s !== 'object') return (commun && brut === eqHash_(commun)) ? equipe : null;   // jeton d'avant les comptes
  if (s.c === 'commun') return (commun && s.h === eqHash_(commun)) ? equipe : null;
  const compte = eqComptesLire_().filter(function (c) { return c.id === s.c; })[0];
  if (!compte || compte.hash !== s.h) return null;
  return eqCompteVue_(compte);
}
function eqSessionValide_(jeton) { return !!eqSessionLire_(jeton); }
function eqNouveauJeton_() { return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''); }

function eqConnexion_(code) {
  const comptes = eqComptesLire_();
  const commun = eqMotDePasse_();
  if (!commun && !comptes.length) return { ok: false, error: "Le Portail Festival est fermé : aucun mot de passe n'est défini dans Réglages." };
  const cache = CacheService.getScriptCache();
  if (cache.get('eq_bloque')) return { ok: false, bloque: true, error: 'Trop d\'essais. Réessaie dans 15 minutes.' };
  let compte = null, estCommun = false;
  if (code) {
    compte = comptes.filter(function (c) { return eqCompteHash_(code, c.sel) === c.hash; })[0] || null;
    if (!compte && commun && eqHash_(code) === eqHash_(commun)) estCommun = true;
  }
  if (compte && compte.role !== 'maitre' && !optionActive_('connexion_pole')) return { ok: false, error: 'La connexion par pôle n’est pas activée pour ce Portail. Utilise le compte de l’organisatrice principale.' };
  if (compte || estCommun) {
    cache.remove('eq_echecs');
    const jeton = eqNouveauJeton_();
    cache.put('eq_jeton_' + jeton, JSON.stringify(compte ? { c: compte.id, h: compte.hash } : { c: 'commun', h: eqHash_(commun) }), EQ_SESSION_SECONDES);
    eqJournaliserConnexion_(jeton);
    return { ok: true, token: jeton, compte: compte ? eqCompteVue_(compte) : { nom: 'Équipe', role: 'maitre', poles: [], doit_changer: false } };
  }
  Utilities.sleep(1000);
  const echecs = Number(cache.get('eq_echecs') || 0) + 1;
  if (echecs >= EQ_MAX_ECHECS) {
    cache.put('eq_bloque', '1', EQ_BLOCAGE_SECONDES);
    cache.remove('eq_echecs');
    return { ok: false, bloque: true, error: 'Trop d\'essais. Réessaie dans 15 minutes.' };
  }
  cache.put('eq_echecs', String(echecs), EQ_BLOCAGE_SECONDES);
  return { ok: false, error: 'Mot de passe incorrect.' };
}

// Un code ne peut servir qu'à un seul compte (sinon on ne saurait pas qui se connecte). On ne dit jamais QUEL compte l'utilise.
function eqCodeLibre_(code, sauf) {
  if (eqComptesLire_().some(function (c) { return c.id !== sauf && eqCompteHash_(code, c.sel) === c.hash; })) return false;
  const commun = eqMotDePasse_();
  if (commun && eqHash_(code) === eqHash_(commun)) return false;
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('admin_hash') && eqAdminHash_(code, props.getProperty('admin_sel') || '') === props.getProperty('admin_hash')) return false;
  return true;
}
// Choisir son propre code. Le code de départ cesse de marcher, les autres sessions du compte aussi, et la session en cours reçoit un nouveau jeton.
function eqMonCodeChanger_(sess, jeton, ancien, nouveau) {
  if (sess.id === 'commun') return { ok: false, error: "Le mot de passe commun se change dans Administration. Crée plutôt un compte pour chaque personne." };
  const cache = CacheService.getScriptCache();
  const cle = 'eq_cc_' + sess.id;
  if (Number(cache.get(cle) || 0) >= EQ_MAX_ECHECS) return { ok: false, error: "Trop d'essais. Réessaie dans 15 minutes." };
  const faute = function (msg) { cache.put(cle, String(Number(cache.get(cle) || 0) + 1), EQ_BLOCAGE_SECONDES); return { ok: false, error: msg }; };
  const comptes = eqComptesLire_();
  const i = comptes.map(function (c) { return c.id; }).indexOf(sess.id);
  if (i < 0) return { ok: false, error: 'Compte introuvable.' };
  if (eqCompteHash_(String(ancien || ''), comptes[i].sel) !== comptes[i].hash) return faute('Le code actuel est incorrect.');
  const v = String(nouveau || '').trim();
  if (v.length < 8) return { ok: false, error: 'Ton nouveau code doit avoir au moins 8 caractères.' };
  if (v.length > 64) return { ok: false, error: 'Ton nouveau code est trop long (64 caractères au maximum).' };
  if (v === String(ancien || '').trim()) return { ok: false, error: 'Choisis un code différent de l\'actuel.' };
  if (!eqCodeLibre_(v, sess.id)) return faute("Ce code ne peut pas être utilisé. Choisis-en un autre.");
  const sel = Utilities.getUuid();
  comptes[i].sel = sel; comptes[i].hash = eqCompteHash_(v, sel); comptes[i].doit_changer = false;
  eqComptesEcrire_(comptes);
  cache.remove('eq_jeton_' + jeton);
  const neuf = eqNouveauJeton_();
  cache.put('eq_jeton_' + neuf, JSON.stringify({ c: comptes[i].id, h: comptes[i].hash }), EQ_SESSION_SECONDES);
  eqJournalReglage_(sess.nom, 'Code personnel changé', '', sess.nom);
  return { ok: true, token: neuf, compte: eqCompteVue_(comptes[i]) };
}

// ---- Gestion des comptes (administrateur seulement)
function eqComptesAdminLire_() {
  return { ok: true, comptes: eqComptesLire_().map(function (c) { return Object.assign(eqCompteVue_(c), { cree: c.cree || '', email: c.email || '', invite_le: c.invite_le || '' }); }), poles_possibles: eqPolesAssignables_(), equipes_possibles: bplanEquipes_(), mot_de_passe_commun: !!eqMotDePasse_() };
}
function eqCompteEmailOk_(m) { const v = String(m || '').trim(); return v === '' || (v.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)); }
function eqComptesValider_(nom, role, poles, email, equipes) {
  if (!eqCompteEmailOk_(email)) return { ok: false, error: 'Cette adresse email ne semble pas valide.' };
  const n = String(nom || '').replace(/\s+/g, ' ').trim();
  if (!n || n.length > 40) return { ok: false, error: 'Le nom du compte est obligatoire (40 caractères au maximum).' };
  if (EQ_ROLES.indexOf(role) < 0) return { ok: false, error: 'Rôle inconnu.' };
  let p = [];
  if (role === 'referente') {
    p = (Array.isArray(poles) ? poles : []).map(String).filter(function (x, k, a) { return eqPolesAssignables_().indexOf(x) >= 0 && a.indexOf(x) === k; });
    if (!p.length) return { ok: false, error: 'Choisis au moins un pôle pour une référente.' };
  }
  // v3.103 : « Planning bénévoles » = sous-référente, limitée à ses équipes (sans équipe cochée, elle ne verrait rien : on le demande)
  let eq = [];
  if (role === 'referente' && p.indexOf(EQ_POLE_PLANNING_BEN) >= 0 && p.indexOf('Bénévoles') < 0) {
    eq = (Array.isArray(equipes) ? equipes : []).map(function (x) { return String(x).trim().slice(0, 80); }).filter(function (x, k, a) { return x && a.indexOf(x) === k; }).slice(0, 12);
    if (!eq.length) return { ok: false, error: 'Choisis au moins une équipe pour une sous-référente du planning des bénévoles.' };
  }
  return { ok: true, nom: n, role: role, poles: p, email: String(email || '').trim(), equipes: eq };
}
function eqCompteCreer_(nom, role, poles, email, equipes) {
  const v = eqComptesValider_(nom, role, poles, email, equipes);
  if (!v.ok) return v;
  if (v.role !== 'maitre' && !optionActive_('connexion_pole')) return { ok: false, error: 'La connexion par pôle n’est pas activée pour ce Portail (option premium).' };
  const comptes = eqComptesLire_();
  if (comptes.length >= 30) return { ok: false, error: 'Trop de comptes (30 au maximum).' };
  let id = String(v.nom).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'compte';
  while (comptes.some(function (c) { return c.id === id; })) id += '-' + Math.floor(Math.random() * 90 + 10);
  let code = eqCodeAleatoire_();
  while (!eqCodeLibre_(code, '')) code = eqCodeAleatoire_();
  const sel = Utilities.getUuid();
  const compte = { id: id, nom: v.nom, role: v.role, poles: v.poles, equipes: v.equipes, email: v.email, sel: sel, hash: eqCompteHash_(code, sel), doit_changer: true, cree: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm') };
  comptes.push(compte);
  eqComptesEcrire_(comptes);
  eqJournalReglage_('Administrateur', 'Compte créé', '', v.nom + ' (' + (v.role === 'maitre' ? 'organisatrice principale' : 'référente : ' + v.poles.join(', ')) + ')');
  return Object.assign(eqComptesAdminLire_(), { code_initial: code, compte_id: id });
}
function eqCompteModifier_(id, nom, role, poles, email, equipes) {
  const comptes = eqComptesLire_();
  const i = comptes.map(function (c) { return c.id; }).indexOf(id);
  if (i < 0) return { ok: false, error: 'Compte introuvable.' };
  const v = eqComptesValider_(nom, role, poles, email, equipes);
  if (!v.ok) return v;
  const avant = comptes[i].nom + ' (' + comptes[i].role + ' : ' + (comptes[i].poles || []).join(', ') + ')';
  comptes[i].nom = v.nom; comptes[i].role = v.role; comptes[i].poles = v.poles; comptes[i].equipes = v.equipes; comptes[i].email = v.email;
  eqComptesEcrire_(comptes);
  eqJournalReglage_('Administrateur', 'Compte modifié', avant, v.nom + ' (' + v.role + ' : ' + v.poles.join(', ') + ')');
  return eqComptesAdminLire_();
}
function eqCompteReinitialiser_(id) {
  const comptes = eqComptesLire_();
  const i = comptes.map(function (c) { return c.id; }).indexOf(id);
  if (i < 0) return { ok: false, error: 'Compte introuvable.' };
  let code = eqCodeAleatoire_();
  while (!eqCodeLibre_(code, id)) code = eqCodeAleatoire_();
  const sel = Utilities.getUuid();
  comptes[i].sel = sel; comptes[i].hash = eqCompteHash_(code, sel); comptes[i].doit_changer = true;
  eqComptesEcrire_(comptes);
  eqJournalReglage_('Administrateur', 'Code réinitialisé', '', comptes[i].nom);
  return Object.assign(eqComptesAdminLire_(), { code_initial: code, compte_id: id });
}
// Invitation : l'email contient le lien du Portail et un NOUVEAU code de départ (il ne sert qu'une fois : la personne choisit le sien à la première connexion).
function eqCompteInviter_(id) {
  const comptes = eqComptesLire_();
  const i = comptes.map(function (c) { return c.id; }).indexOf(id);
  if (i < 0) return { ok: false, error: 'Compte introuvable.' };
  if (!comptes[i].email) return { ok: false, error: "Ajoute d'abord l'adresse email de cette personne (bouton Modifier)." };
  const r = lireReglages_();
  const base = String(r.lien_formulaire_final || '').trim();
  if (!/^https:\/\//.test(base) || /script\.google\.com/.test(base)) return { ok: false, error: "Le lien du formulaire public n'est pas bien renseigné (Réglages, Dates et liens) : le lien du Portail s'en déduit." };
  const portail = base.replace(/index\.html$/, '').replace(/\/?$/, '/') + 'equipe.html';
  let code = eqCodeAleatoire_();
  while (!eqCodeLibre_(code, id)) code = eqCodeAleatoire_();
  const reel = String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL';
  const destinataire = reel ? comptes[i].email : (r.email_test || Session.getEffectiveUser().getEmail());
  const edition = r.edition || FESTIVAL;
  const dossierBase = portail.replace(/equipe\.html$/, '');
  const poles = comptes[i].role === 'maitre' ? 'tous les pôles' : (comptes[i].poles || []).map(nomAffiche_).join(', ');
  const corps = '![Festival Mantra Joie](' + dossierBase + 'assets/LOTUS%20PORTAL%20LOGO.png)\nBonjour ' + comptes[i].nom + ',\n\nTon accès au Portail du ' + edition + ' est prêt.\n' + (poles ? 'Tes pôles : **' + poles + '**.\n' : '') + '\n[Ouvrir le Portail](' + portail + ')\n\nTon code de départ : **' + code + '**\nIl ne sert qu’une fois : à ta première connexion, tu choisis ton propre code (8 caractères au moins).\n\n**📱 Installer le Portail comme une application**\n**Android (Chrome) :** ouvre le Portail, puis touche « Installer l’application ».\n**iPhone (Safari) :** touche le bouton Partager, puis « Sur l’écran d’accueil ».\n[Voir le mode d’emploi]('+ dossierBase + 'manual.html#installer)\n\nÀ bientôt,\nL’équipe ' + edition;
  try {
    envoyerMail_({ to: destinataire, subject: (reel ? '' : '[TEST pour ' + comptes[i].email + '] ') + 'Ton accès au Portail ' + edition, body: enleverGras_(corps), htmlBody: versHtml_(corps), name: r.nom_expediteur || FESTIVAL });
  } catch (err) { return { ok: false, error: "L'email n'a pas pu partir : " + String(err && err.message ? err.message : err).slice(0, 140) }; }
  const sel = Utilities.getUuid();
  comptes[i].sel = sel; comptes[i].hash = eqCompteHash_(code, sel); comptes[i].doit_changer = true;
  comptes[i].invite_le = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  eqComptesEcrire_(comptes);
  eqJournalReglage_('Administrateur', 'Invitation envoyée', '', comptes[i].nom + (reel ? '' : ' (mode TEST)'));
  return Object.assign(eqComptesAdminLire_(), { code_initial: code, compte_id: id, envoye_a: destinataire, reel: reel });
}
function eqCompteSupprimer_(id) {
  const comptes = eqComptesLire_();
  const c = comptes.filter(function (x) { return x.id === id; })[0];
  if (!c) return { ok: false, error: 'Compte introuvable.' };
  eqComptesEcrire_(comptes.filter(function (x) { return x.id !== id; }));
  eqJournalReglage_('Administrateur', 'Compte supprimé', c.nom, '');
  return eqComptesAdminLire_();
}

// ---- Supprimer un profil (administrateur) : sert surtout à nettoyer les essais.
// Efface la personne partout où elle apparaît, puis met son dossier Drive et ses fichiers privés à la corbeille du Drive (récupérables environ 30 jours).
// Une sauvegarde du Sheet est faite juste avant (une seule par tranche de 10 minutes, pour pouvoir nettoyer plusieurs essais de suite).
// Fonction et non constante : les noms d'onglets sont définis dans d'autres fichiers, lus plus tard.
function eqProfilOnglets_() {   // [onglet, colonne de l'identifiant (1 = première)]
  return [
    [P_TABS.CANDIDATURES, 2], [P_TABS.SUIVI, 1], [P_TABS.JOURNAL, 2], [P_TABS.CONTRATS, 1], [P_TABS.IBAN, 1], [P_TABS.LIENS, 2],
    [ONGLET_INTERVENTIONS, 1], [ONGLET_CONTRATS_BENEVOLES, 1], [ONGLET_BROUILLONS, 1], [ONGLET_PLANNING, 2]
  ];
}
function eqProfilLignes_(feuille, colonne, id) {
  if (!feuille || feuille.getLastRow() < 2) return [];
  const v = feuille.getRange(2, colonne, feuille.getLastRow() - 1, 1).getValues();
  const lignes = [];
  for (let i = 0; i < v.length; i++) if (String(v[i][0]) === String(id)) lignes.push(i + 2);
  return lignes;
}
function eqProfilIdDrive_(texte) {
  const m = /[-\w]{25,}/.exec(String(texte || ''));
  return m ? m[0] : '';
}
function eqProfilSupprimer_(id, confirmation, opts) {
  const corbeille = !!(opts && opts.corbeille);
  if (!eqIdValide_(id)) return { ok: false, error: 'Profil inconnu.' };
  if (confirmation !== 'SUPPRIMER') return { ok: false, error: 'Suppression non confirmée.' };
  const classeur = classeur_();
  // 1. Où se trouve la personne ? (rien n'est effacé tant qu'on ne l'a pas retrouvée)
  const trouves = [];   // { feuille, nom, lignes }
  eqProfilOnglets_().forEach(function (o) {
    const f = classeur.getSheetByName(o[0]);
    const l = eqProfilLignes_(f, o[1], id);
    if (l.length) trouves.push({ feuille: f, nom: o[0], lignes: l });
  });
  const ongletsPersonnes = Object.keys(TABS).map(function (k) { return TABS[k]; }).concat(['Toutes les inscriptions']);
  ongletsPersonnes.forEach(function (nom) {
    const f = classeur.getSheetByName(nom);
    if (!f || f.getLastRow() < 2) return;
    const col = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].indexOf('Référence d’inscription');
    if (col < 0) return;
    const l = eqProfilLignes_(f, col + 1, id);
    if (l.length) trouves.push({ feuille: f, nom: nom, lignes: l });
  });
  const dansLeSuivi = trouves.some(function (t) { return t.nom === P_TABS.SUIVI || t.nom === P_TABS.CANDIDATURES; });
  const dansUnOnglet = trouves.some(function (t) { return ongletsPersonnes.indexOf(t.nom) >= 0; });
  if (!dansLeSuivi && !dansUnOnglet) return { ok: false, error: 'Profil introuvable : il a peut-être déjà été supprimé.' };

  // 2. Ce qui ira à la corbeille du Drive : le dossier de la personne et ses fichiers privés (contrats)
  const drive = [];
  const candidature = eqCandidature_(id);
  if (candidature && candidature.dossier) { const m = /\/folders\/([^/?#]+)/.exec(candidature.dossier); if (m) drive.push(m[1]); }
  trouves.forEach(function (t) {
    if (t.nom === P_TABS.CONTRATS) t.lignes.forEach(function (r) { drive.push(eqProfilIdDrive_(t.feuille.getRange(r, 4).getValue())); });
    if (t.nom === ONGLET_CONTRATS_BENEVOLES) t.lignes.forEach(function (r) { drive.push(eqProfilIdDrive_(t.feuille.getRange(r, 3).getValue())); });
    if (ongletsPersonnes.indexOf(t.nom) >= 0) {
      const col = t.feuille.getRange(1, 1, 1, t.feuille.getLastColumn()).getValues()[0].indexOf('Dossier Drive');
      if (col >= 0) t.lignes.forEach(function (r) { const m = /\/folders\/([^/?#]+)/.exec(String(t.feuille.getRange(r, col + 1).getValue())); if (m) drive.push(m[1]); });
    }
  });
  const aTrasher = drive.filter(function (x, i) { return x && drive.indexOf(x) === i; });
  // v3.75 : la copie « Médias » de la personne part aussi (le dossier d'origine reste la référence)
  trouves.forEach(function (t) {
    const cat = Object.keys(TABS).filter(function (k) { return TABS[k] === t.nom; })[0];
    if (!cat) return;
    const col = t.feuille.getRange(1, 1, 1, t.feuille.getLastColumn()).getValues()[0].indexOf('Dossier Drive');
    if (col < 0) return;
    t.lignes.forEach(function (r) {
      try {
        const m = /\/folders\/([^/?#]+)/.exec(String(t.feuille.getRange(r, col + 1).getValue()));
        if (!m) return;
        const idMedia = mediaDossierTrouver_(DriveApp.getFolderById(m[1]).getName(), cat);
        if (idMedia && aTrasher.indexOf(idMedia) < 0) aTrasher.push(idMedia);
      } catch (errMedia) { Logger.log('Médias (corbeille) : ' + errMedia.message); }
    });
  });

  // 3. Sauvegarde du Sheet juste avant (sauf si une vient d'être faite)
  const cache = CacheService.getScriptCache();
  if (!cache.get('eq_sauvegarde_avant_suppression')) {
    try { eqSauvegardeCreer_('avant suppression'); cache.put('eq_sauvegarde_avant_suppression', '1', 600); }
    catch (err) { return { ok: false, error: 'La sauvegarde de sécurité a échoué, rien n\'a été supprimé : ' + (err && err.message ? err.message : err) }; }
  }

  // 4. Effacer les lignes (de bas en haut, pour ne pas décaler les suivantes)
  let nbLignes = 0;
  const nom = candidature ? (candidature.projet || candidature.nom || '') : '';
  if (corbeille) {   // la copie complète des lignes est gardée dans l'onglet « Corbeille » AVANT d'effacer : rien n'est perdu
    try { eqCorbeilleArchiver_(id, nom, trouves, aTrasher); }
    catch (err) { return { ok: false, error: 'La mise à la corbeille a échoué, rien n\'a été effacé : ' + (err && err.message ? err.message : err) }; }
  }
  trouves.forEach(function (t) {
    t.lignes.slice().sort(function (a, b) { return b - a; }).forEach(function (r) { t.feuille.deleteRow(r); nbLignes++; });
  });

  // 5. Corbeille du Drive (un fichier déjà parti n'arrête rien). Mode corbeille : on DÉPLACE dans le dossier « Corbeille », on ne met rien à la corbeille de Google.
  let nbDrive = 0;
  aTrasher.forEach(function (idDrive) {
    try {
      if (corbeille) { eqCorbeilleDeplacer_(idDrive); nbDrive++; }
      else { DriveApp.getFileById(idDrive).setTrashed(true); nbDrive++; }
    } catch (err) { /* déjà supprimé ou plus accessible */ }
  });

  try { memoVider_(); } catch (err) { /* le cache se reconstruit tout seul */ }
  eqJournalReglage_(corbeille ? 'Équipe' : 'Administrateur', corbeille ? 'Profil mis à la corbeille' : 'Profil supprimé', id, nom + ' (' + nbLignes + ' lignes, ' + nbDrive + ' éléments Drive)');
  return { ok: true, lignes: nbLignes, drive: nbDrive };
}

// ---- Droits : de quel pôle parle une demande, et qu'a le droit de faire un compte ?
function eqPoleNom_(nom) { return nom === 'Bénévole' ? 'Bénévoles' : String(nom || ''); }
function eqPoleDeOnglet_(tab) {
  const k = Object.keys(TABS).filter(function (c) { return TABS[c] === tab; })[0];
  return k ? eqPoleNom_(k) : '';
}
// Pôle de la personne dont le dossier Drive est ce lien ('' si introuvable : refusé pour une référente).
function eqPoleDuDossier_(urlDossier) {
  const m = /\/folders\/([^/?#]+)/.exec(String(urlDossier || ''));
  if (!m) return '';
  const classeur = classeur_();
  const tabs = Object.keys(TABS).map(function (k) { return TABS[k]; });
  for (let i = 0; i < tabs.length; i++) {
    const f = classeur.getSheetByName(tabs[i]);
    if (!f || f.getLastRow() < 2) continue;
    const col = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].indexOf('Dossier Drive');
    if (col < 0) continue;
    const valeurs = f.getRange(2, col + 1, f.getLastRow() - 1, 1).getValues();
    for (let r = 0; r < valeurs.length; r++) if (String(valeurs[r][0]).indexOf(m[1]) >= 0) return eqPoleDeOnglet_(tabs[i]);
  }
  return '';
}
function eqPoleDe_(op, data) {
  const id = clean_(data.id), tab = clean_(data.tab), type = clean_(data.type), genre = clean_(data.genre);
  if (op === 'detail_participant' || (op === 'fichier_ouvrir' && tab)) return eqPoleDeOnglet_(tab);
  if (op === 'personne_ajouter') return eqPoleNom_(clean_(data.pole));
  if (op === 'detail_benevole' || op === 'benevole_contrat_relancer' || op === 'benevole_pole_definitif') return 'Bénévoles';
  if ((op === 'photos_list' || op === 'photo' || op === 'photo_hd') && type === 'participant') return eqPoleDeOnglet_(tab);
  if ((op === 'photos_list' || op === 'photo' || op === 'photo_hd') && type === 'benevole') return 'Bénévoles';
  if (op === 'creer_suivi' && genre === 'participant') return eqPoleDeOnglet_(tab);
  if (op === 'creer_suivi' && genre === 'benevole') return 'Bénévoles';
  if (op === 'accueil_modifier' || op === 'profil_corbeille' || op === 'dossier_lien_equipe' || op === 'pole_changer' || op === 'pole_apercu' || op === 'dossier_modifier_equipe' || op === 'fiche_refaire') return eqPoleDePersonne_(id);
  if (!eqIdValide_(id)) return '';
  const s = trouverSuivi_(id);
  if (s) return eqPoleNom_(s['Pôle']);
  try {   // candidature sans ligne de suivi
    const f = classeur_().getSheetByName(P_TABS.CANDIDATURES);
    if (f && f.getLastRow() >= 2) {
      const H = CANDIDATURES_HEADERS, l = f.getRange(2, 1, f.getLastRow() - 1, H.length).getValues();
      for (let i = 0; i < l.length; i++) if (String(l[i][H.indexOf('id')]) === id) return String(l[i][H.indexOf('Pôle')]);
    }
  } catch (err) { /* inconnu : refusé pour une référente */ }
  return '';
}
// Le pôle d'une personne d'après son id : suivi, candidature, puis les onglets des participants et des bénévoles. Vide si inconnue (refusé pour une référente).
// v3.82 : « Remplir le dossier à sa place » : le lien personnel de la personne (avec ?par=equipe), pour que la référente remplisse le formulaire des artistes qui envoient un dossier au lieu du formulaire.
// Le droit suit la règle du pôle (eqPermission_). Le lien ne marche que pour une candidature acceptée.
// v3.116 : « Changer de pôle » sur une fiche de candidature OU de participant. Les infos communes passent telles quelles ; celles qui n'existent pas dans le
// nouveau pôle vont dans une note (Suivi) ; le Suivi et le dossier Drive suivent. Rien n'est supprimé (la ligne d'origine est gardée dans « Changements de pôle »).
// Si des infos manquent pour le nouveau pôle : un email est PRÉPARÉ (jamais envoyé seul) et le lien personnel montre les questions manquantes.
// Permission : l'organisatrice principale, ou une référente du pôle d'origine (eqPermission_ regarde le pôle d'origine).
function eqPoleContexte_(id, nouveau) {
  if (!eqIdValide_(id)) return { erreur: 'Personne inconnue.' };
  nouveau = String(nouveau || '').trim();
  if (CATEGORIES.indexOf(nouveau) < 0) return { erreur: 'Choisis le nouveau pôle dans la liste.' };
  const suivi = trouverSuivi_(id);
  if (!suivi) return { erreur: 'Cette fiche est absente de Suivi. Menu Portail du Sheet : Créer les lignes Suivi manquantes.' };
  const classeur = classeur_();
  let ongletAvant = '', ligne = null;
  const onglets = eqOngletsParticipants_();
  for (let k = 0; k < onglets.length && !ligne; k++) {
    const l = existingRow_(classeur, onglets[k], id);
    if (l) { ongletAvant = onglets[k]; ligne = l; }
  }
  const genre = ligne ? 'participant' : 'candidature';
  const avant = ligne ? Object.keys(TABS).filter(function (c) { return TABS[c] === ongletAvant; })[0] : String(suivi['Pôle'] || '');
  if (CATEGORIES.indexOf(avant) < 0) return { erreur: 'Cette fiche n’est pas celle d’un pôle de candidature : le pôle ne se change pas ici.' };
  if (avant === nouveau) return { erreur: 'Cette personne est déjà dans le pôle « ' + nouveau + ' ».' };
  if (genre === 'candidature' && ['', 'Non reçu'].indexOf(String(suivi['Dossier final'] || '')) < 0) return { erreur: 'Le dossier final est déjà reçu, mais sa ligne est introuvable dans les onglets des pôles. Écris à l’organisatrice principale.' };
  return { id: id, nouveau: nouveau, avant: avant, genre: genre, suivi: suivi, ligne: ligne, ongletAvant: ongletAvant, ongletApres: TABS[nouveau], classeur: classeur };
}
// Ce qui passe, ce qui va dans la note, ce qui manquera dans le nouveau pôle (pour un participant). Une candidature n'a pas encore de dossier final : rien ne manque.
function eqPoleApercu_(id, nouveau) {
  const c = eqPoleContexte_(id, nouveau);
  if (c.erreur) return { ok: false, error: c.erreur };
  const r = { ok: true, genre: c.genre, avant: c.avant, nouveau: c.nouveau, manque: [], perdus: [], email: false };
  if (c.genre === 'participant') {
    const ap = apercuChangementPole_(c.ligne, c.avant, c.nouveau);
    r.manque = ap.manque.map(function (m) { return { cle: m.cle, label: m.label }; });
    r.perdus = ap.perdus.map(function (p) { return { label: p.label, valeur: String(p.valeur).length > 160 ? String(p.valeur).slice(0, 160) + '…' : String(p.valeur) }; });
    r.email = r.manque.length > 0;
  }
  return r;
}
function eqPoleChanger_(id, nouveau, sess) {
  const c = eqPoleContexte_(id, nouveau);
  if (c.erreur) return { ok: false, error: c.erreur };
  nouveau = c.nouveau; const avant = c.avant, classeur = c.classeur, suivi = c.suivi;
  const par = String((sess && sess.nom) || 'Équipe');
  const quand = Utilisateurs_formatDate_();
  const verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  let manque = [], perdus = [], avertissement = '', dossierDeplace = false, email = '';
  try {
    const feuilleS = feuilleSuivi_();
    // ---- participant : la ligne passe d'un onglet à l'autre, la ligne d'origine est gardée dans « Changements de pôle »
    if (c.genre === 'participant') {
      const ap = apercuChangementPole_(c.ligne, avant, nouveau);
      manque = ap.manque; perdus = ap.perdus;
      const archive = creerOnglet_(classeur, 'Changements de pôle', ['Date', 'Id', 'Ancien pôle', 'Nouveau pôle', 'Par', 'Ligne d’origine (JSON)'], []);
      archive.appendRow([quand, String(id), avant, nouveau, par, JSON.stringify(c.ligne).slice(0, 45000)]);
      const neuf = {}; Object.keys(ap.passe).forEach(function (k) { neuf[k] = ap.passe[k]; });
      neuf.category = nouveau; neuf.submission_id = id;
      updateExisting_(classeur, c.ongletApres, neuf);
      const ancien = classeur.getSheetByName(c.ongletAvant);
      const colRef = columnsFor_(c.ongletAvant).findIndex(function (k) { return k.key === 'submission_id'; }) + 1;
      const refs = ancien.getRange(2, colRef, Math.max(1, ancien.getLastRow() - 1), 1).getValues();
      for (let i = refs.length - 1; i >= 0; i--) if (refs[i][0] === id) { ancien.deleteRow(i + 2); break; }
      try { updateExisting_(classeur, 'Toutes les inscriptions', { submission_id: id, category: nouveau }); } catch (errToutes) { Logger.log('Changer de pôle : Toutes les inscriptions : ' + errToutes.message); }
    }
    // ---- Suivi : pôle, note, « Dossier final » à compléter s'il manque des infos
    feuilleS.getRange(suivi._row, SUIVI_HEADERS.indexOf('Pôle') + 1).setValue(nouveau);
    let note = 'Changement de pôle : ' + avant + ' → ' + nouveau + ' (' + quand + ', par ' + par + ').';
    if (perdus.length) note += ' Infos sans équivalent dans le nouveau pôle : ' + perdus.map(function (p) { return p.label + ' : ' + String(p.valeur).replace(/\s+/g, ' ').slice(0, 300); }).join(' ; ') + '.';
    if (manque.length) note += ' À compléter : ' + manque.map(function (m) { return m.label; }).join(', ') + '.';
    const notes = String(suivi['Notes'] || '');
    feuilleS.getRange(suivi._row, SUIVI_HEADERS.indexOf('Notes') + 1).setValue((notes ? notes + '\n' : '') + note);
    if (manque.length) feuilleS.getRange(suivi._row, SUIVI_HEADERS.indexOf('Dossier final') + 1).setValue('À compléter');
    // ---- Candidatures + dossier de candidature
    const cand = classeur.getSheetByName(P_TABS.CANDIDATURES);
    let urlCandidature = '';
    if (cand && cand.getLastRow() >= 2) {
      const H = CANDIDATURES_HEADERS, l = cand.getRange(2, 1, cand.getLastRow() - 1, H.length).getValues();
      for (let i = 0; i < l.length; i++) {
        if (String(l[i][H.indexOf('id')]) !== id) continue;
        cand.getRange(i + 2, H.indexOf('Pôle') + 1).setValue(nouveau);
        urlCandidature = String(l[i][H.indexOf('Dossier Drive')] || '');
        break;
      }
    }
    // ---- Drive : rien n'est supprimé, les dossiers sont déplacés (et leur nom, qui commence par le pôle, mis à jour)
    const nomSur = function (p) { return p.replace(/[\\\/:*?"<>|]/g, '-'); };
    const deplacer = function (url, parent) {
      const m = /\/folders\/([^/?#]+)/.exec(String(url || ''));
      if (!m) return false;
      const dossier = DriveApp.getFolderById(m[1]);
      dossier.moveTo(parent);
      const nom = dossier.getName(), pref1 = nomSur(avant) + ' - ', pref2 = avant + ' - ';
      if (nom.indexOf(pref1) === 0) dossier.setName(nomSur(nouveau) + ' - ' + nom.slice(pref1.length));
      else if (nom.indexOf(pref2) === 0) dossier.setName(nomSur(nouveau) + ' - ' + nom.slice(pref2.length));
      return true;
    };
    try {
      if (c.genre === 'participant') {
        const ligneNeuve = existingRow_(classeur, c.ongletApres, id);
        dossierDeplace = deplacer(ligneNeuve && ligneNeuve.drive_folder, categoryFolder_(racineEdition_(), nouveau));
        if (urlCandidature) deplacer(urlCandidature, subfolder_(subfolder_(racineEdition_(), 'Candidatures'), nomSur(nouveau)));
      } else {
        const m = /\/folders\/([^/?#]+)/.exec(urlCandidature) ? urlCandidature : String(suivi['Notes'] || '');
        dossierDeplace = deplacer(m, subfolder_(subfolder_(racineEdition_(), 'Candidatures'), nomSur(nouveau)));
        if (!dossierDeplace) avertissement = 'Aucun dossier Drive trouvé : Candidatures et Suivi sont changés, pas de dossier à déplacer.';
      }
    } catch (errDrive) { avertissement = 'Pôle changé dans les onglets, mais un dossier Drive n’a pas pu être déplacé : ' + errDrive.message; }
    // ---- fiche Google Doc du participant refaite (le pôle a changé)
    if (c.genre === 'participant') {
      try {
        const fraiche = existingRow_(classeur, c.ongletApres, id), dossierP = folderFromUrl_(fraiche.drive_folder);
        const url = createSummary_(dossierP, fraiche, null, classeur, c.ongletApres);
        if (url && url !== String(fraiche.document_url || '')) {
          updateExisting_(classeur, c.ongletApres, { submission_id: id, document_url: url });
          try { updateExisting_(classeur, 'Toutes les inscriptions', { submission_id: id, document_url: url }); } catch (errD) { /* rien */ }
        }
      } catch (errFiche) { avertissement = (avertissement ? avertissement + ' ' : '') + 'La fiche n’a pas pu être refaite : ' + errFiche.message; }
    }
    // ---- journal des modifications : Champ = Pôle, avant, après, qui, date
    const modifs = creerOnglet_(classeur, ONGLET_MODIFS, ['Date', 'Id', 'Pôle', 'Projet', 'Champ', 'Avant', 'Après', 'Par'], []);
    modifs.appendRow([quand, String(id), nouveau, String(suivi['Projet'] || ''), 'Pôle', avant, nouveau, par]);
    if (perdus.length) modifs.appendRow([quand, String(id), nouveau, String(suivi['Projet'] || ''), 'Infos passées en note', perdus.map(function (p) { return p.label; }).join(', '), 'Note dans Suivi', par]);
    if (manque.length) modifs.appendRow([quand, String(id), nouveau, String(suivi['Projet'] || ''), 'Infos à compléter', '', manque.map(function (m) { return m.label; }).join(', '), par]);
  } finally { verrou.releaseLock(); }
  memoVider_();
  // ---- email PRÉPARÉ (jamais envoyé seul) pour demander de compléter avec le lien personnel ; rien s'il ne manque rien
  if (manque.length) {
    try {
      const apres = trouverSuivi_(id);
      const prep = preparerEmail_('completer_pole', apres, false);
      email = (prep && prep.erreur) ? ('Email non préparé : ' + prep.erreur) : 'préparé';
      if (prep && prep.erreur) avertissement = (avertissement ? avertissement + ' ' : '') + 'Email non préparé : ' + prep.erreur;
    } catch (errMail) { avertissement = (avertissement ? avertissement + ' ' : '') + 'Email non préparé : ' + errMail.message; }
  }
  return { ok: true, pole: nouveau, avant: avant, genre: c.genre, dossier_deplace: dossierDeplace, manque: manque.map(function (m) { return m.label; }), perdus: perdus.map(function (p) { return p.label; }), email_prepare: email === 'préparé', avertissement: avertissement };
}
function Utilisateurs_formatDate_() { return Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'); }
function eqDossierLienEquipe_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Personne inconnue.' };
  const base = String(lireReglages_().lien_formulaire_final || '').trim();
  if (!base) return { ok: false, error: "Le lien du formulaire final n'est pas réglé (Réglages)." };
  const lien = lienFinalPour_(id, base);
  const m = /[?&]d=([a-f0-9]{40})/.exec(lien);
  if (!m || !dossierPourJeton_(m[1])) return { ok: false, error: "Cette personne n'a pas de lien personnel : sa candidature doit être « Accepté »." };
  return { ok: true, url: lien + (lien.indexOf('?') >= 0 ? '&' : '?') + 'par=equipe' };
}
function eqPoleDePersonne_(id) {
  if (!eqIdValide_(id)) return '';
  const s = trouverSuivi_(id);
  if (s) return eqPoleNom_(s['Pôle']);
  try {
    const classeur = classeur_();
    const onglets = eqOngletsParticipants_().concat([TABS['Bénévole']]);
    for (let i = 0; i < onglets.length; i++) {
      const f = classeur.getSheetByName(onglets[i]);
      if (!f || f.getLastRow() < 2) continue;
      const col = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].indexOf('Référence d’inscription');
      if (col >= 0 && eqProfilLignes_(f, col + 1, id).length) return eqPoleDeOnglet_(onglets[i]);
    }
    const c = classeur.getSheetByName(P_TABS.CANDIDATURES);
    if (c && c.getLastRow() >= 2) {
      const H = CANDIDATURES_HEADERS, l = c.getRange(2, 1, c.getLastRow() - 1, H.length).getValues();
      for (let i = 0; i < l.length; i++) if (String(l[i][H.indexOf('id')]) === id) return eqPoleNom_(String(l[i][H.indexOf('Pôle')]));
    }
  } catch (err) { /* inconnue : refusé pour une référente */ }
  return '';
}
const EQ_REGLAGES_REFERENTE_BENEV = ['liste_doree', 'liste_noire', 'email_benevoles', 'lien_whatsapp_benevoles', 'benevoles_ouverts', 'message_ferme_benevoles'];
function eqPeutPole_(sess, pole) { return sess.role === 'maitre' || (!!pole && sess.poles.indexOf(pole) >= 0); }
// Retourne null si c'est permis, sinon la réponse d'erreur à renvoyer.
function eqPermission_(sess, op, data) {
  if (sess.role === 'maitre') return null;
  const interdit = function (msg) { return { ok: false, interdit: true, error: msg || "Ton compte n'a pas accès à cette partie." }; };
  if (op === 'fiche_pdf') return eqPeutPole_(sess, eqPoleDuDossier_(clean_(data.dossier))) ? null : interdit("Cette fiche n'est pas dans ton pôle.");   // v3.78 : la fiche PDF suit la règle du pôle comme le reste
  if (['list', 'demarrage', 'list_participants', 'list_benevoles', 'stats', 'reglages_lire', 'mon_code_changer', 'admin_login', 'editions_lire', 'quota_lire'].indexOf(op) >= 0) return null;
  // v3.101 : une référente du pôle Bénévoles règle SES réglages (listes dorée/noire, email des réponses, groupe WhatsApp, ouverture, 4 emails) ; rien d'autre.
  if (op === 'reglages_ecrire' && data.valeurs && typeof data.valeurs === 'object' && Object.keys(data.valeurs).length && Object.keys(data.valeurs).every(function (k) { return k === 'liste_doree' || k === 'liste_noire'; })) return null;   // v3.105 : la liste dorée / noire, pour toutes les référentes
  if (op === 'reglages_ecrire' && sess.poles.indexOf('Bénévoles') >= 0 && data.valeurs && typeof data.valeurs === 'object' && Object.keys(data.valeurs).length && Object.keys(data.valeurs).every(function (k) { return EQ_REGLAGES_REFERENTE_BENEV.indexOf(k) >= 0; })) return null;
  if (op === 'texte_ecrire' && !data.pole && /^benevole_/.test(clean_(data.cle)) && sess.poles.indexOf('Bénévoles') >= 0) return null;
  if (['stats_detail', 'reglages_ecrire', 'donnees_ecrire', 'valeurs_validees_apercu', 'valeurs_validees_appliquer', 'volants_apercu', 'volants_copier'].indexOf(op) >= 0) return interdit('Cette partie est réservée aux organisatrices principales.');
  if (EQ_OPS_SOUSREF.indexOf(op) >= 0) return eqAccesPeut_(sess) ? null : interdit('Ton compte ne peut pas créer d’accès.');
  if (EQ_OPS_BPLAN.indexOf(op) >= 0) return (sess.poles.indexOf('Bénévoles') >= 0 || sess.poles.indexOf(EQ_POLE_PLANNING_BEN) >= 0) ? null : interdit('Le planning des bénévoles est réservé à la référente des bénévoles, aux sous-référentes d’équipe et aux organisatrices principales.');
  if (op === 'pole_ecrire') return eqPeutPole_(sess, clean_(data.nom)) && CATEGORIES.indexOf(clean_(data.nom)) >= 0 ? null : interdit('Tu ne peux modifier que les réglages de ton pôle.');
  if (op === 'email_exemple' || op === 'email_test_moi' || op === 'formulaires_verifier') return CATEGORIES.indexOf(clean_(data.pole)) >= 0 && eqPeutPole_(sess, clean_(data.pole)) ? null : interdit('Tu ne peux voir que les formulaires de ton pôle.');
  if (op === 'texte_ecrire') return data.pole && CATEGORIES.indexOf(clean_(data.pole)) >= 0 && eqPeutPole_(sess, clean_(data.pole)) ? null : interdit('Tu ne peux modifier que les textes de ton pôle.');
  if (op === 'iban_lire') return null;   // la porte de l'IBAN est plus bas : administrateur uniquement pour une référente
  const concernes = ['dossier_modifier_equipe', 'fiche_refaire', 'pole_changer', 'pole_apercu', 'accueil_modifier', 'profil_corbeille', 'dossier_lien_equipe', 'detail', 'status', 'detail_participant', 'detail_benevole', 'benevole_contrat_relancer', 'benevole_pole_definitif', 'intervention_decider', 'creer_suivi', 'photos_list', 'photo', 'photo_hd', 'send_email', 'email_reessayer', 'send_libre', 'fichier_ouvrir', 'contrat_envoyer', 'personne_ajouter', 'contrat_personne_televerser', 'contrat_personne_retirer'];
  if (concernes.indexOf(op) >= 0) return eqPeutPole_(sess, eqPoleDe_(op, data)) ? null : interdit("Cette personne n'est pas dans ton pôle.");
  if (EQ_OPS_ADMIN.indexOf(op) >= 0) return null;   // l'administration a son propre mot de passe
  return interdit();   // tout ce qui n'est pas prévu pour une référente lui est refusé
}
function eqFiltrerListe_(sess, r) {
  if (r && r.ok) r.compte = eqComptePublic_(sess);
  if (!r || !r.ok || sess.role === 'maitre') return r;
  r.items = (r.items || []).filter(function (it) { return sess.poles.indexOf(it.pole) >= 0; });
  return r;
}
function eqFiltrerBenevoles_(sess, r) {
  if (!r || !r.ok || sess.role === 'maitre') return r;
  if (sess.poles.indexOf('Bénévoles') < 0) { r.items = []; }
  return r;
}
function eqStatsPour_(sess) {
  const r = eqStats_();
  if (sess.role === 'maitre') return r;
  const par = {}; let participants = 0;
  Object.keys(r.participants_par_pole || {}).forEach(function (p) { if (sess.poles.indexOf(p) >= 0) { par[p] = r.participants_par_pole[p]; participants += r.participants_par_pole[p]; } });
  let emails = 0;
  emailsEnAttente_().forEach(function (m) { const s = trouverSuivi_(m.id); if (s && sess.poles.indexOf(eqPoleNom_(s['Pôle'])) >= 0) emails++; });
  return { ok: true, participants: participants, participants_par_pole: par, benevoles: sess.poles.indexOf('Bénévoles') >= 0 ? r.benevoles : 0, emails_a_envoyer: emails };
}
// Pourquoi c'est fermé alors que l'interrupteur est sur « ouvert » : une date (premier ou dernier jour) le ferme encore.
function eqRaisonFenetre_(raison, debut, fin, ou) {
  if (raison === 'termine') return 'Fermé par une date : le dernier jour (' + dateFr_(dateIso_(fin)) + ') est passé. Change ou efface cette date ' + ou + '.';
  if (raison === 'pas_encore') return 'Fermé par une date : le premier jour (' + dateFr_(dateIso_(debut)) + ') n’est pas encore arrivé. Change ou efface cette date ' + ou + '.';
  return '';
}
function eqRaisonPole_(p) { const r = raisonFermeturePole_(p || {}); return r === 'manuel' ? '' : eqRaisonFenetre_(r, (p || {}).ouverture, (p || {}).fermeture, 'dans Réglages, le pôle, onglet Infos'); }
function eqRaisonPoleNom_(nom) { return eqRaisonPole_(lirePolesTous_()[normaliserNom_(nom)] || {}); }
function eqRaisonsGlobales_() {
  const r = lireReglages_(), sortie = {};
  Object.keys(CLES_FENETRE).forEach(function (cle) {
    const pre = CLES_FENETRE[cle];
    sortie[pre] = String(r[cle] || 'OUI').trim().toUpperCase() === 'NON' ? '' : eqRaisonFenetre_(fenetreFermee_(r[pre + '_debut'], r[pre + '_fin']), r[pre + '_debut'], r[pre + '_fin'], 'dans Réglages, Général, Dates et liens');
  });
  return sortie;
}
// v3.101 : après une écriture, une référente ne reçoit que sa version réduite des réglages (jamais tous les réglages).
function eqPourSess_(sess, r) {
  if (!r || !r.ok || sess.role === 'maitre' || !r.poles) return r;
  const reduit = eqReglagesPour_(sess);
  if (!reduit || !reduit.ok) return r;
  ['enregistre', 'pole_raison', 'ouvertures_raisons', 'avertissement'].forEach(function (k) { if (r[k] !== undefined) reduit[k] = r[k]; });
  return reduit;
}
function eqReglagesPour_(sess) {
  const r = eqReglagesLire_();
  if (!r || !r.ok) return r;
  r.compte = eqComptePublic_(sess);
  if (sess.role === 'maitre') return r;
  const benev = sess.poles.indexOf('Bénévoles') >= 0;   // v3.101
  const restreinte = { ok: true, restreint: true, compte: r.compte, ouvertures: r.ouvertures, messages: {}, messages_defaut: {}, message_pole_defaut: r.message_pole_defaut, poles: (r.poles || []).filter(function (p) { return sess.poles.indexOf(p.nom) >= 0; }), mots: r.mots || [],
    textes: [], dates: {}, liens: {}, listes: {}, contrat: { obligatoire: true }, dossier_final: { code_partage: true }, emails: {}, donnees: { texte: '', defaut: '' }, admin_defini: false };
  restreinte.listes = { doree: r.listes.doree, noire: r.listes.noire };   // v3.105 : toutes les référentes
  if (benev) {
    restreinte.benevoles = true;
    restreinte.textes = (r.textes || []).filter(function (t) { return /^benevole_/.test(t.cle); });
    restreinte.emails = { email_benevoles: r.emails.email_benevoles };
    restreinte.liens = { lien_whatsapp_benevoles: r.liens.lien_whatsapp_benevoles };
    restreinte.messages = { benevoles: (r.messages || {}).benevoles };
    restreinte.messages_defaut = { benevoles: (r.messages_defaut || {}).benevoles };
  }
  return restreinte;
}

// =====================================================================
// v3.103 : PLANNING DES BÉNÉVOLES (repris du modèle Lez'Arts m2.6) : créneaux par équipe, affectation, un email par bénévole avec son agenda (.ics).
// La référente des bénévoles et les organisatrices principales voient toutes les équipes ; une sous-référente (pôle « Planning bénévoles ») ne voit que ses équipes.
// =====================================================================
let EQ_EQUIPES = null;   // null = toutes les équipes ; sinon la liste des équipes de la sous-référente connectée
const BPLAN_ONGLET = 'Créneaux bénévoles';
const BPLAN_ENTETES = ['id', 'Jour', 'Début', 'Fin', 'Équipe', 'Lieu', 'Places', 'Bénévoles', 'Chantier', 'Notes'];
const BPLAN_ENVOIS = 'Plannings envoyés';
const BPLAN_ENVOIS_ENTETES = ['id', 'Bénévole', 'Envoyé le', 'Empreinte'];
const EQ_OPS_BPLAN = ['bplan_lire', 'bplan_creneau_ecrire', 'bplan_creneau_supprimer', 'bplan_affecter', 'bplan_envoyer'];
function bplanFeuille_() { return creerOnglet_(classeur_(), BPLAN_ONGLET, BPLAN_ENTETES, []); }
function bplanHeure_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Paris', 'HH:mm');
  const m = /^(\d{1,2})(?:[:h](\d{2})?)?$/.exec(String(v || '').trim().toLowerCase());
  if (!m || +m[1] > 23 || +(m[2] || 0) > 59) return '';
  return ('0' + m[1]).slice(-2) + ':' + (m[2] || '00');
}
function bplanJour_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd');
  const s = String(v || '').trim(), m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  return m ? m[3] + '-' + m[2] + '-' + m[1] : (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '');
}
function bplanCreneaux_() {
  const f = classeur_().getSheetByName(BPLAN_ONGLET);
  if (!f || f.getLastRow() < 2) return [];
  return f.getRange(2, 1, f.getLastRow() - 1, BPLAN_ENTETES.length).getValues().map(function (l, i) {
    return { id: String(l[0]), jour: bplanJour_(l[1]), debut: bplanHeure_(l[2]), fin: bplanHeure_(l[3]), equipe: String(l[4] || ''), lieu: String(l[5] || ''),
      places: Math.max(0, parseInt(l[6], 10) || 0), benevoles: String(l[7] || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean),
      chantier: String(l[8] || '').trim().toUpperCase() === 'OUI', notes: String(l[9] || ''), _ligne: i + 2 };
  }).filter(function (c) { return c.id && c.jour; }).sort(function (a, b) { return (a.jour + a.debut + a.equipe).localeCompare(b.jour + b.debut + b.equipe); });
}
// Les bénévoles retenus (Accepté ou Confirmé), avec leurs jours de disponibilité (jj/mm) et leurs équipes.
function bplanBenevoles_() {
  const suivi = {};
  eqSuiviLignes_().forEach(function (s) { if (s['Pôle'] === POLE_BENEVOLE) suivi[String(s.id)] = s; });
  return eqLireOnglet_('Bénévoles').map(function (o) {
    const id = String(o.submission_id), s = suivi[id];
    if (!s || ['Accepté', 'Confirmé'].indexOf(String(s['Sélection'])) < 0) return null;
    return { id: id, prenom: String(o.first_name || s['Prénom'] || ''), nom: String(o.last_name || s['Nom'] || ''), email: String(o.email || s['Email'] || ''),
      equipes: [o.volunteer_final_team, o.volunteer_team_1, o.volunteer_team_2].map(function (t) { return String(t || ''); }).filter(function (t, i, a) { return t && a.indexOf(t) === i; }),
      pole_definitif: String(o.volunteer_final_team || ''), jours: eqJoursDispo_(o.volunteer_dates) };
  }).filter(Boolean).sort(function (a, b) { return (a.prenom + a.nom).localeCompare(b.prenom + b.nom); });
}
// Les équipes : celles que les bénévoles ont choisies (pôles 1 et 2, pôle définitif) et celles déjà utilisées dans un créneau.
function bplanEquipes_() {
  const vues = {};
  eqLireOnglet_('Bénévoles').forEach(function (o) { [o.volunteer_final_team, o.volunteer_team_1, o.volunteer_team_2].forEach(function (t) { t = String(t || '').trim(); if (t) vues[t] = true; }); });
  bplanCreneaux_().forEach(function (c) { if (c.equipe) vues[c.equipe] = true; });
  return Object.keys(vues).sort(function (a, b) { return a.localeCompare(b); });
}
function bplanEnvois_() {
  const f = classeur_().getSheetByName(BPLAN_ENVOIS), sortie = {};
  if (!f || f.getLastRow() < 2) return sortie;
  f.getRange(2, 1, f.getLastRow() - 1, 4).getValues().forEach(function (l, i) { if (l[0]) sortie[String(l[0])] = { date: String(l[2] || ''), empreinte: String(l[3] || ''), ligne: i + 2 }; });
  return sortie;
}
// Les créneaux d'un bénévole, triés, et l'empreinte qui dit si son planning a changé depuis le dernier envoi.
function bplanDe_(id, creneaux) {
  const siens = (creneaux || bplanCreneaux_()).filter(function (c) { return c.benevoles.indexOf(String(id)) >= 0; });
  const empreinte = siens.map(function (c) { return [c.id, c.jour, c.debut, c.fin, c.equipe, c.lieu].join('|'); }).join(';');
  return { creneaux: siens, empreinte: empreinte };
}
function bplanDansMesEquipes_(equipe) { return EQ_EQUIPES === null || EQ_EQUIPES.indexOf(String(equipe)) >= 0; }
function bplanVue_(pre) {   // v3.105 : pre = { creneaux, benevoles } déjà lus (évite de relire le Sheet à chaque clic)
  pre = pre || {};
  const restreint = EQ_EQUIPES !== null;   // une sous-référente ne voit que les créneaux de ses équipes, et pas les emails des bénévoles
  const tous = pre.creneaux || bplanCreneaux_();
  const creneaux = tous.filter(function (c) { return bplanDansMesEquipes_(c.equipe); }), benevoles = pre.benevoles || bplanBenevoles_(), envois = bplanEnvois_();
  if (restreint) benevoles.forEach(function (b) { delete b.email; });
  const etat = {};
  benevoles.forEach(function (b) {
    const d = bplanDe_(b.id, tous), e = envois[b.id];
    b.nb = d.creneaux.length;
    b.mien = d.creneaux.some(function (c) { return bplanDansMesEquipes_(c.equipe); });   // v3.105 : une sous-référente envoie les plannings des bénévoles de ses équipes
    etat[b.id] = !d.creneaux.length ? 'aucun' : (!e ? 'a_envoyer' : (e.empreinte === d.empreinte ? 'envoye' : 'change'));
    b.envoi = etat[b.id]; b.envoye_le = e ? e.date : '';
  });
  let r = {}; try { r = lireReglages_(); } catch (err) { r = {}; }
  return { ok: true, creneaux: creneaux.map(function (c) { const x = Object.assign({}, c); delete x._ligne; return x; }), benevoles: benevoles, equipes: bplanEquipes_().filter(bplanDansMesEquipes_), restreint: restreint,
    jours: volJoursFestival_(), chantier: [], contact: String(r.email_benevoles || ''), edition: String(r.edition || FESTIVAL),
    a_envoyer: benevoles.filter(function (b) { return b.mien && (etat[b.id] === 'a_envoyer' || etat[b.id] === 'change'); }).length, quota: quotaEmails_() };
}
function bplanCreneauEcrire_(d) {
  const jour = bplanJour_(d.jour), debut = bplanHeure_(d.debut), fin = bplanHeure_(d.fin);
  if (!jour) return { ok: false, error: 'Choisis le jour du créneau.' };
  if (!debut || !fin) return { ok: false, error: 'Indique l’heure de début et de fin (par exemple 10:00 et 14:00).' };
  const equipe = clean_(d.equipe).slice(0, 80);
  if (!equipe) return { ok: false, error: 'Choisis l’équipe du créneau.' };
  if (!bplanDansMesEquipes_(equipe)) return { ok: false, error: 'Tu ne peux modifier que les créneaux de ton équipe.' };
  const places = parseInt(d.places, 10);
  if (!(places >= 1 && places <= 200)) return { ok: false, error: 'Le nombre de places doit aller de 1 à 200.' };
  const f = bplanFeuille_(), existants = bplanCreneaux_();
  const id = clean_(d.id) || ('cr-' + Utilities.getUuid().slice(0, 8));
  const avant = existants.filter(function (c) { return c.id === id; })[0];
  if (avant && !bplanDansMesEquipes_(avant.equipe)) return { ok: false, error: 'Tu ne peux modifier que les créneaux de ton équipe.' };
  if (avant && avant.benevoles.length > places) return { ok: false, error: 'Il y a déjà ' + avant.benevoles.length + ' bénévoles sur ce créneau : retire-en avant de baisser le nombre de places.' };
  const chantier = d.chantier === true || String(d.chantier).toUpperCase() === 'OUI' || false;
  const ligne = [id, jour, debut, fin, equipe, clean_(d.lieu).slice(0, 120), places, avant ? avant.benevoles.join(', ') : '', chantier ? 'OUI' : 'NON', clean_(d.notes).slice(0, 400)];
  if (avant) f.getRange(avant._ligne, 1, 1, BPLAN_ENTETES.length).setNumberFormat('@').setValues([ligne.map(String)]);
  else f.getRange(f.getLastRow() + 1, 1, 1, BPLAN_ENTETES.length).setNumberFormat('@').setValues([ligne.map(String)]);
  eqJournalReglage_('Équipe', 'Planning bénévoles', avant ? 'créneau modifié' : 'créneau ajouté', equipe + ' ' + jour + ' ' + debut + '-' + fin);
  return Object.assign(bplanVue_(), { id: id });
}
function bplanCreneauSupprimer_(id) {
  const c = bplanCreneaux_().filter(function (x) { return x.id === String(id); })[0];
  if (!c || !bplanDansMesEquipes_(c.equipe)) return { ok: false, error: 'Créneau introuvable.' };
  bplanFeuille_().deleteRow(c._ligne);
  eqJournalReglage_('Équipe', 'Planning bénévoles', 'créneau supprimé', c.equipe + ' ' + c.jour + ' ' + c.debut + '-' + c.fin + (c.benevoles.length ? ' (' + c.benevoles.length + ' bénévole(s) retiré(s))' : ''));
  return bplanVue_();
}
// Ajouter ou retirer quelqu'un. Pas disponible ce jour-là, ou déjà pris à la même heure : on prévient, et on n'ajoute qu'avec « confirmer ».
function bplanAffecter_(d) {
  const creneaux = bplanCreneaux_(), c = creneaux.filter(function (x) { return x.id === clean_(d.creneau); })[0];
  if (!c || !bplanDansMesEquipes_(c.equipe)) return { ok: false, error: 'Créneau introuvable.' };
  const tousBen = bplanBenevoles_();
  const id = clean_(d.benevole), b = tousBen.filter(function (x) { return x.id === id; })[0];
  if (!b) return { ok: false, error: 'Bénévole introuvable ou pas encore accepté.' };
  let liste = c.benevoles.slice();
  if (d.retirer === true) liste = liste.filter(function (x) { return x !== id; });
  else {
    if (liste.indexOf(id) >= 0) return { ok: false, error: b.prenom + ' est déjà sur ce créneau.' };
    if (liste.length >= c.places) return { ok: false, complet: true, error: 'Ce créneau est complet (' + c.places + ' places). Ajoute une place d’abord.' };
    const avertissements = [];
    const jj = c.jour.slice(8, 10) + '/' + c.jour.slice(5, 7);
    if (b.jours.length && b.jours.indexOf(jj) < 0) avertissements.push(b.prenom + ' n’a pas dit être disponible le ' + jj + '.');
    const chevauche = creneaux.filter(function (x) { return x.id !== c.id && x.jour === c.jour && x.benevoles.indexOf(id) >= 0 && x.debut < (c.fin > c.debut ? c.fin : '24:00') && c.debut < (x.fin > x.debut ? x.fin : '24:00'); })[0];
    if (chevauche) avertissements.push(b.prenom + ' est déjà sur le créneau ' + chevauche.equipe + ' de ' + chevauche.debut + ' à ' + chevauche.fin + '.');
    if (avertissements.length && d.confirmer !== true) return { ok: false, a_confirmer: true, avertissements: avertissements, error: avertissements.join(' ') };
    liste.push(id);
  }
  bplanFeuille_().getRange(c._ligne, 8).setNumberFormat('@').setValue(liste.join(', '));
  c.benevoles = liste;
  return bplanVue_({ creneaux: creneaux, benevoles: tousBen });
}
// ---- L'agenda : un fichier .ics avec un rappel une heure avant chaque créneau (le téléphone rappelle, pas besoin d'emails de rappel).
function bplanIcsTexte_(t) { return String(t || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function bplanIcsPlier_(ligne) {   // lignes de 75 caractères au plus (règle du format)
  const sortie = []; let reste = ligne;
  while (reste.length > 74) { sortie.push(reste.slice(0, 74)); reste = ' ' + reste.slice(74); }
  sortie.push(reste);
  return sortie.join('\r\n');
}
function bplanIcs_(creneaux, prenom, contact) {
  let r = {}; try { r = lireReglages_(); } catch (err) { r = {}; }
  const nomFestival = String(r.edition || FESTIVAL);
  const stamp = Utilities.formatDate(new Date(), 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const l = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Portail Festival//Planning benevoles//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + bplanIcsTexte_(nomFestival + ' · bénévole')];
  creneaux.forEach(function (c) {
    const d = c.jour.replace(/-/g, ''), deb = c.debut.replace(':', '') + '00';
    let finJour = d;
    if (c.fin <= c.debut) { const x = new Date(c.jour + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); finJour = x.toISOString().slice(0, 10).replace(/-/g, ''); }   // créneau de nuit
    l.push('BEGIN:VEVENT', 'UID:' + c.id + '-' + String(prenom || '').replace(/[^A-Za-z0-9]/g, '').toLowerCase() + '@portail-festival', 'DTSTAMP:' + stamp,
      'DTSTART:' + d + 'T' + deb, 'DTEND:' + finJour + 'T' + c.fin.replace(':', '') + '00',
      'SUMMARY:' + bplanIcsTexte_((c.chantier ? 'Chantier · ' : 'Bénévole · ') + c.equipe + ' · ' + nomFestival),
      'LOCATION:' + bplanIcsTexte_(c.lieu || nomFestival),
      'DESCRIPTION:' + bplanIcsTexte_((contact ? 'Une question, un souci ? ' + contact + '\n' : '') + (c.lieu ? 'Rendez-vous : ' + c.lieu + ', 15 minutes avant.\n' : '') + (c.notes ? c.notes : '')),
      'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:' + bplanIcsTexte_('Dans une heure : ' + c.equipe), 'END:VALARM', 'END:VEVENT');
  });
  l.push('END:VCALENDAR');
  return l.map(bplanIcsPlier_).join('\r\n') + '\r\n';
}
function bplanJourLong_(iso) {
  const j = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'], m = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const d = new Date(iso + 'T12:00:00Z');
  return j[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + m[d.getUTCMonth()];
}
function bplanHeureFr_(h) { return String(h || '').replace(/^0(\d)/, '$1').replace(':00', 'h').replace(':', 'h'); }
// Le texte d'un planning, pour l'email (une ligne par créneau).
function bplanTexte_(creneaux) {
  return creneaux.map(function (c) { return '• ' + bplanJourLong_(c.jour).replace(/^./, function (x) { return x.toUpperCase(); }) + ', ' + bplanHeureFr_(c.debut) + ' à ' + bplanHeureFr_(c.fin) + ' : ' + c.equipe + (c.chantier ? ' (chantier)' : '') + (c.lieu ? ', rendez-vous ' + c.lieu : ''); }).join('\n');
}
// Un email par bénévole : la liste de ses créneaux, son lien personnel, et le fichier agenda joint.
// Par défaut, seulement ceux dont le planning est nouveau ou a changé ; « tous » renvoie à tout le monde. On s'arrête avant la limite d'emails de Google.
function bplanEnvoyer_(d) {
  const vue = bplanVue_(), creneaux = bplanCreneaux_(), envois = bplanEnvois_();
  const modele = lireTextes_()['benevole_planning'] || { objet: TEXTES_DEFAUT.filter(function (t) { return t[0] === 'benevole_planning'; })[0][1], corps: TEXTES_DEFAUT.filter(function (t) { return t[0] === 'benevole_planning'; })[0][2] };
  const cibles = vue.benevoles.filter(function (b) { return b.mien; }).filter(function (b) { return Array.isArray(d.ids) && d.ids.length ? d.ids.indexOf(b.id) >= 0 && b.nb > 0 : (d.tous === true ? b.nb > 0 : (b.envoi === 'a_envoyer' || b.envoi === 'change')); });
  let r = {}; try { r = lireReglages_(); } catch (err) { r = {}; }
  const f = creerOnglet_(classeur_(), BPLAN_ENVOIS, BPLAN_ENVOIS_ENTETES, []);
  let envoyes = 0, erreurs = 0, restants = 0;
  const details = [];
  cibles.forEach(function (b) {
    if (MailApp.getRemainingDailyQuota() < 3) { restants++; return; }
    const ligne = trouverSuivi_(b.id);
    if (!ligne) { erreurs++; details.push(b.prenom + ' : pas de ligne de suivi.'); return; }
    const sien = bplanDe_(b.id, creneaux);
    const vars = { prenom: b.prenom, edition: String(r.edition || FESTIVAL), planning: bplanTexte_(sien.creneaux), contact_benevoles: String(r.email_benevoles || ''), lien_whatsapp: String(r.lien_whatsapp_benevoles || '') };
    const objet = remplirTexte_(modele.objet, vars, false, false).texte, corps = remplirTexte_(modele.corps, vars, false, false).texte;
    const ics = Utilities.newBlob(bplanIcs_(sien.creneaux, b.prenom, vars.contact_benevoles), 'text/calendar', 'mon-planning-benevole.ics');
    const res = envoyerLibre_(ligne, objet, corps, ics, 'Planning bénévoles');
    if (res.statut !== 'Envoyé') { erreurs++; details.push(b.prenom + ' : ' + res.detail); return; }
    envoyes++;
    const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
    const e = envois[b.id];
    const valeurs = [[b.id, (b.prenom + ' ' + b.nom).trim(), quand, sien.empreinte]];
    if (e) f.getRange(e.ligne, 1, 1, 4).setNumberFormat('@').setValues(valeurs);
    else { f.getRange(f.getLastRow() + 1, 1, 1, 4).setNumberFormat('@').setValues(valeurs); envois[b.id] = { ligne: f.getLastRow() }; }
  });
  eqJournalReglage_('Équipe', 'Planning bénévoles', 'plannings envoyés', envoyes + ' envoyé(s), ' + erreurs + ' erreur(s), ' + restants + ' restant(s)');
  return Object.assign(bplanVue_(), { envoyes: envoyes, erreurs: erreurs, restants: restants, details: details.slice(0, 10), mode: String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST' });
}

// ---- v3.104/105 : chaque référente gère elle-même ses accès.
// • Un accès « pôle » : un autre compte avec les mêmes droits qu'elle, sur ses pôles seulement (ou une partie).
// • Pour la référente des bénévoles : un accès « équipe » = sous-référente du planning, limitée à ses équipes.
// Elle ne touche qu'aux comptes qu'elle a créés (champ parent) et, pour les bénévoles, aux sous-référentes d'équipe. Jamais aux autres comptes.
const EQ_OPS_SOUSREF = ['sousref_lire', 'sousref_creer', 'sousref_modifier', 'sousref_inviter', 'sousref_reinitialiser', 'sousref_supprimer'];
function eqEstSousRef_(c) { return !!c && c.role === 'referente' && (c.poles || []).length === 1 && c.poles[0] === EQ_POLE_PLANNING_BEN; }
function eqAccesPeut_(sess) {   // qui peut gérer des accès : organisatrice principale, ou référente de pôle qui n'est pas elle-même un accès créé par une autre
  return sess.role === 'maitre' || ((sess.poles || []).length > 0 && !sess.parent && !eqEstSousRef_(sess));
}
function eqAccesBenev_(sess) { return sess.role === 'maitre' || (sess.poles || []).indexOf('Bénévoles') >= 0; }
function eqAccesGere_(sess, c) { return !!c && c.role === 'referente' && ((!!sess.id && c.parent === sess.id) || (eqAccesBenev_(sess) && eqEstSousRef_(c))); }
function eqSousRefVue_(sess) {
  const polesDispo = sess.role === 'maitre' ? CATEGORIES.concat(['Bénévoles']) : (sess.poles || []);
  return { ok: true, equipes_possibles: eqAccesBenev_(sess) ? bplanEquipes_() : [], poles_possibles: polesDispo, peut_equipe: eqAccesBenev_(sess),
    comptes: eqComptesLire_().filter(function (c) { return eqAccesGere_(sess, c); }).map(function (c) { return { id: c.id, nom: c.nom, email: c.email || '', poles: eqEstSousRef_(c) ? [] : (c.poles || []), equipes: c.equipes || [], equipe: eqEstSousRef_(c), invite_le: c.invite_le || '', doit_changer: !!c.doit_changer }; }) };
}
function eqSousRefSuite_(sess, r) {
  if (!r || r.ok === false) return r;
  const sortie = eqSousRefVue_(sess);
  if (r.code_initial) { sortie.code_initial = r.code_initial; sortie.compte_id = r.compte_id; }
  if (r.envoye_a !== undefined) { sortie.envoye_a = r.envoye_a; sortie.reel = r.reel; }
  return sortie;
}
// Les pôles d'un accès « pôle » : au moins un, tous parmi ceux de la référente.
function eqAccesPoles_(sess, poles) {
  const permis = sess.role === 'maitre' ? CATEGORIES.concat(['Bénévoles']) : (sess.poles || []);
  const p = (Array.isArray(poles) ? poles : []).map(function (x) { return String(x).trim(); }).filter(function (x, k, a) { return x && a.indexOf(x) === k && permis.indexOf(x) >= 0; });
  return p;
}
function eqSousRef_(sess, op, data) {
  if (!eqAccesPeut_(sess)) return { ok: false, interdit: true, error: 'Ton compte ne peut pas créer d’accès.' };
  if (op === 'sousref_lire') return eqSousRefVue_(sess);
  const equipe = clean_(data.type) === 'equipe';
  if (op === 'sousref_creer') {
    if (equipe && !eqAccesBenev_(sess)) return { ok: false, error: 'Les sous-référentes d’équipe sont réservées à la référente des bénévoles.' };
    const poles = equipe ? [EQ_POLE_PLANNING_BEN] : eqAccesPoles_(sess, data.poles);
    if (!poles.length) return { ok: false, error: 'Choisis au moins un de tes pôles.' };
    const r = eqCompteCreer_(data.nom, 'referente', poles, data.email, data.equipes);
    if (!r || r.ok === false) return r;
    const comptes = eqComptesLire_(), i = comptes.map(function (c) { return c.id; }).indexOf(r.compte_id);
    if (i >= 0 && sess.id && sess.role !== 'maitre') { comptes[i].parent = sess.id; eqComptesEcrire_(comptes); }
    return eqSousRefSuite_(sess, r);
  }
  const id = clean_(data.id), c = eqComptesLire_().filter(function (x) { return x.id === id; })[0];
  if (!eqAccesGere_(sess, c)) return { ok: false, error: 'Ce compte n’est pas un de tes accès.' };
  if (op === 'sousref_modifier') {
    const poles = eqEstSousRef_(c) ? [EQ_POLE_PLANNING_BEN] : eqAccesPoles_(sess, data.poles);
    if (!poles.length) return { ok: false, error: 'Choisis au moins un de tes pôles.' };
    const r = eqCompteModifier_(id, data.nom, 'referente', poles, data.email, data.equipes);
    if (r && r.ok !== false) { const cs = eqComptesLire_(), k = cs.map(function (x) { return x.id; }).indexOf(id); if (k >= 0 && c.parent) { cs[k].parent = c.parent; eqComptesEcrire_(cs); } }
    return eqSousRefSuite_(sess, r);
  }
  if (op === 'sousref_inviter') return eqSousRefSuite_(sess, eqCompteInviter_(id));
  if (op === 'sousref_reinitialiser') return eqSousRefSuite_(sess, eqCompteReinitialiser_(id));
  if (op === 'sousref_supprimer') return eqSousRefSuite_(sess, eqCompteSupprimer_(id));
  return { ok: false, error: 'Opération inconnue.' };
}

// =====================================================================
// v3.90 : page « Formulaires » (assistant par pôle) : un email tel que la personne le reçoit, et ce qu'il manque pour ce pôle.
// Lecture seule : rien n'est envoyé, rien n'est enregistré.
// =====================================================================
// Envoie l'email d'exemple (avec le prénom Léa) à l'adresse donnée, pour le voir dans une vraie boîte. Rien n'est enregistré.
function eqEmailTestMoi_(pole, cle, vers) {
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(vers)) return { ok: false, error: 'Indique ton adresse email pour recevoir le test.' };
  const ex = eqEmailExemple_(pole, cle);
  if (!ex.ok) return ex;
  try {
    GmailApp.sendEmail(vers, '[TEST] ' + ex.objet, ex.corps, { name: String(lireReglages_().nom_expediteur || FESTIVAL) });
  } catch (err) { return { ok: false, error: 'Gmail a refusé l’envoi : ' + String(err && err.message ? err.message : err).slice(0, 200) }; }
  return { ok: true, vers: vers };
}

function eqEmailExemple_(pole, cle) {
  if (CATEGORIES.indexOf(pole) < 0) return { ok: false, error: 'Pôle inconnu.' };
  if (EQ_TEXTES_ORDRE.slice(0, 6).indexOf(cle) < 0) return { ok: false, error: 'Email inconnu.' };
  const reglages = lireReglages_();
  const defaut = TEXTES_DEFAUT.filter(function (l) { return l[0] === cle; })[0];
  const propre = lireTextesPole_()[pole + '|' + cle];
  const modele = propre || lireTextes_()[cle] || (defaut ? { objet: defaut[1], corps: defaut[2] } : null);
  if (!modele) return { ok: false, error: 'Modèle introuvable : ' + cle };
  const p = lirePole_(pole);
  const payant = String(p.payant || '').toUpperCase() === 'OUI';
  const lienFinal = String(reglages.lien_formulaire_final || '');
  const vars = {
    prenom: 'Léa', projet: 'ton projet', pole: nomAffiche_(pole), email: 'lea@exemple.fr',
    montant: formaterMontant_(p.montant), lien_hello_asso: p.lien, conditions_pole: p.conditions,
    contact_referent: p.referent ? p.referent + (p.email_referent ? ' (' + p.email_referent + ')' : '') : '',
    edition: reglages.edition || FESTIVAL, lien_final: lienFinal, code_acces: '',
    date_limite: reglages.date_limite_dossier, date_reponses: reglages.date_reponses, interventions_retenues: '',
    lien_modif_invite: (cle === 'final_recu' && ['Artiste', 'Atelier'].indexOf(pole) >= 0) ? lienFinal : '',
    lien_contrat_benevole: '', lien_faq: reglages.lien_faq, lien_infos_pratiques: reglages.lien_infos_pratiques,
    lien_whatsapp: p.whatsapp || reglages.lien_whatsapp, a_preparer: texteAPreparer_(pole, p, payant), nb_etapes: payant ? '3' : '2',
    __contrat: cle === 'acceptee' && contratObligatoire_(), __invitee: false
  };
  const artiste = pole === 'Artiste';
  const objet = remplirTexte_(modele.objet, vars, payant, artiste);
  const corps = remplirTexte_(modele.corps, vars, payant, artiste);
  const manquants = objet.manquants.concat(corps.manquants.filter(function (m) { return objet.manquants.indexOf(m) < 0; }));
  return { ok: true, pole: pole, cle: cle, libelle: EQ_LIBELLES_TEXTES[cle], objet: objet.texte, corps: corps.texte, personnalise: !!propre,
    manquants: manquants.map(function (m) { return EMPLACEMENT_CHAMP[m] || m; }) };
}

function eqFormulairesVerifier_(pole) {
  if (CATEGORIES.indexOf(pole) < 0) return { ok: false, error: 'Pôle inconnu.' };
  const r = lireReglages_();
  const non = function (cle) { return String(r[cle] || 'OUI').trim().toUpperCase() !== 'NON'; };
  const p = lirePole_(pole);
  const payant = String(p.payant || '').toUpperCase() === 'OUI';
  const c = [];
  const ajouter = function (ok, libelle, ou) { c.push({ ok: !!ok, libelle: libelle, ou: ok ? '' : ou }); };
  ajouter(poleOuvert_(p), 'Le pôle est ouvert', 'Réglages du pôle : « Ouvert »');
  ajouter(non('candidatures_ouvertes'), 'Le formulaire de candidature est ouvert', 'Réglages généraux : candidatures ouvertes');
  ajouter(non('formulaire_final_ouvert'), 'Le dossier final est ouvert', 'Réglages généraux : formulaire final ouvert');
  ajouter(String(r.lien_formulaire_final || '').trim(), 'Le lien du dossier final est réglé', 'Réglages généraux : lien du formulaire final');
  ajouter(String(p.referent || '').trim() && String(p.email_referent || '').trim(), 'La référente et son email sont renseignés', 'Réglages du pôle : référente et email');
  ajouter(String(p.conditions || '').trim(), 'Le texte des conditions est écrit', 'Réglages du pôle : conditions');
  if (payant) {
    ajouter(String(p.montant == null ? '' : p.montant).trim(), 'Le montant est renseigné', 'Réglages du pôle : montant');
    ajouter(String(p.lien || '').trim(), 'Le lien HelloAsso est renseigné', 'Réglages du pôle : lien HelloAsso');
  }
  ajouter(String(p.whatsapp || r.lien_whatsapp || '').trim(), 'Le groupe WhatsApp est renseigné', 'Réglages du pôle, Infos : lien du groupe WhatsApp');
  EQ_TEXTES_ORDRE.slice(0, 6).forEach(function (cle) {
    const e = eqEmailExemple_(pole, cle);
    ajouter(e.ok && !e.manquants.length, 'Email « ' + (EQ_LIBELLES_TEXTES[cle] || cle) + ' » complet', e.ok ? 'À compléter : ' + e.manquants.join(' ; ') : e.error);
  });
  return { ok: true, pole: pole, controles: c, nb_manquants: c.filter(function (x) { return !x.ok; }).length };
}

// Appelée par doPost quand kind === 'team'
function equipe_(data) {
  const op = clean_(data.op);
  if (op === 'login') return eqConnexion_(String(data.password || '').trim());
  if (op === 'version') return { ok: true, version: VERSION };   // v3.83 : sans connexion, pour que la page repère qu'elle est restée en mémoire (aucune donnée)
  if (op === 'logout') { const c = CacheService.getScriptCache(); if (/^[a-f0-9]{64}$/.test(clean_(data.token))) c.remove('eq_jeton_' + clean_(data.token)); if (/^[a-f0-9]{64}$/.test(clean_(data.admin_token))) c.remove('eq_admin_' + clean_(data.admin_token)); return { ok: true }; }
  const sess = eqSessionLire_(clean_(data.token));
  if (!sess) return { ok: false, auth: false, error: 'Session expirée. Reconnecte-toi.' };
  EQ_AUTEUR = sess.nom;
  EQ_EQUIPES = (sess.role === 'maitre' || (sess.poles || []).indexOf('Bénévoles') >= 0) ? null : (sess.equipes || []);
  eqToucherSession_(clean_(data.token));
  // Un code de départ doit d'abord être remplacé par un code personnel.
  if (sess.doit_changer && op !== 'mon_code_changer') return { ok: false, doit_changer: true, compte: eqComptePublic_(sess), error: 'Choisis d\'abord ton code personnel.' };
  if (op === 'mon_code_changer') return eqMonCodeChanger_(sess, clean_(data.token), data.ancien, data.nouveau);
  const refus = eqPermission_(sess, op, data);
  if (refus) return refus;
  if (op === 'editions_lire') return eqEditionsLire_();
  // Les gardes de lecture seule passent AVANT toutes les opérations qui écrivent (planning, invitations, réglages...).
  if (portailEnPause_() && EQ_OPS_ECRITURE.indexOf(op) >= 0) return { ok: false, pause: true, error: 'Ce Portail est en pause (licence) : il se lit, il ne se modifie plus. Contacte Holly.' };
  if (edition_().statut === 'archivee' && EQ_OPS_ECRITURE.indexOf(op) >= 0) return { ok: false, archivee: true, error: 'Cette édition est archivée : elle se lit, elle ne se modifie plus.' };
  if (EQ_OPS_SOUSREF.indexOf(op) >= 0) return eqVerrouille_(function () { return eqSousRef_(sess, op, data); });
  if (op === 'bplan_lire') return bplanVue_();
  if (op === 'bplan_creneau_ecrire') return eqVerrouille_(function () { return bplanCreneauEcrire_(data); });
  if (op === 'bplan_creneau_supprimer') return eqVerrouille_(function () { return bplanCreneauSupprimer_(clean_(data.id)); });
  if (op === 'bplan_affecter') return eqVerrouille_(function () { return bplanAffecter_(data); });
  if (op === 'bplan_envoyer') return eqVerrouille_(function () { return bplanEnvoyer_(data); });
  if (op === 'planning_lire') return progPlanningVue_();
  if (op === 'lieux_lire') return progLieuxVue_();
  if (op === 'creneau_ecrire') return eqVerrouille_(function () { return progCreneauEcrire_(data); });
  if (op === 'creneau_supprimer') return eqVerrouille_(function () { return progSupprimer_(ONGLET_PLANNING, PLANNING_ENTETES, clean_(data.id), progPlanningVue_); });
  if (op === 'lieu_ecrire') return eqVerrouille_(function () { return progLieuEcrire_(data); });
  if (op === 'lieu_supprimer') return eqVerrouille_(function () { return progLieuSupprimer_(clean_(data.id)); });
  if (op === 'info_ecrire') return eqVerrouille_(function () { return progInfoEcrire_(data); });
  if (op === 'info_supprimer') return eqVerrouille_(function () { return progSupprimer_(ONGLET_INFOS, INFOS_ENTETES, clean_(data.id), progLieuxVue_); });
  if (op === 'contact_ecrire') return eqVerrouille_(function () { return progContactEcrire_(data); });
  if (op === 'contact_supprimer') return eqVerrouille_(function () { return progSupprimer_(ONGLET_CONTACTS, CONTACTS_ENTETES, clean_(data.id), progLieuxVue_); });
  if (op === 'programme_publier') return eqVerrouille_(function () { return progPublier_(); });
  if (op === 'invitations_lister') return invitationsLister_(clean_(data.source));
  if (op === 'invitations_envoyer') return eqVerrouille_(function () { return invitationsEnvoyer_(clean_(data.source), data.ids); });
  if (op === 'quota_lire') return { ok: true, quota: quotaEmails_() };
  if (op === 'list') return eqAvecMode_(eqFiltrerListe_(sess, eqListe_()));
  if (op === 'demarrage') {   // v3.109 : tout ce que la page demande à l'ouverture, en une seule requête
    MEMO_EXEC.lecture = true;
    try {
      const r = eqAvecMode_(eqFiltrerListe_(sess, eqListe_()));
      r.participants = eqAvecMode_(eqFiltrerListe_(sess, eqListeParticipants_())).items;
      r.benevoles = eqAvecMode_(eqFiltrerBenevoles_(sess, eqListeBenevoles_())).items;
      r.stats = eqStatsPour_(sess);
      return r;
    } finally { MEMO_EXEC.lecture = false; MEMO_EXEC.onglets = null; MEMO_EXEC.suiviLignes = null; }
  }
  if (op === 'detail') return eqDetail_(clean_(data.id));
  if (op === 'fichier_ouvrir') return eqFichierOuvrir_(data);
  if (op === 'fiche_pdf') return eqFichePdf_(data.fiche, data.dossier);
  if (op === 'dossier_lien_equipe') return eqDossierLienEquipe_(clean_(data.id));
  if (op === 'pole_apercu') return eqPoleApercu_(clean_(data.id), clean_(data.pole));
  if (op === 'pole_changer') return eqVerrouille_(function () { return eqPoleChanger_(clean_(data.id), clean_(data.pole), sess); });
  if (op === 'accueil_modifier') return eqVerrouille_(function () { return eqAccueilModifier_(clean_(data.id), data.accueil); });
  if (op === 'dossier_modifier_equipe') return eqDossierModifier_(clean_(data.id), data.textes, sess);   // v3.119 (verrou pris dans modifierContenuDossier_)
  if (op === 'fiche_refaire') return eqVerrouille_(function () { return eqFicheRefaire_(clean_(data.id)); });   // v3.119
  if (op === 'profil_corbeille') return eqVerrouille_(function () { return eqProfilSupprimer_(clean_(data.id), data.confirmation, { corbeille: true }); });
  if (op === 'benevole_pole_definitif') return eqVerrouille_(function () { return eqPoleDefinitif_(clean_(data.id), data.pole); });
  if (op === 'personne_ajouter') return eqVerrouille_(function () { return eqPersonneAjouter_(data); });
  if (op === 'contrat_envoyer') return eqVerrouille_(function () { return eqContratEnvoyer_(clean_(data.id)); });
  if (op === 'status') return eqVerrouille_(function () { return eqStatut_(clean_(data.id), clean_(data.piste), clean_(data.valeur)); });
  if (op === 'list_participants') return eqAvecMode_(eqFiltrerListe_(sess, eqListeParticipants_()));
  if (op === 'detail_participant') return eqDetailParticipant_(clean_(data.id), clean_(data.tab));
  if (op === 'list_benevoles') return eqAvecMode_(eqFiltrerBenevoles_(sess, eqListeBenevoles_()));
  if (op === 'detail_benevole') return eqDetailBenevole_(clean_(data.id));
  if (op === 'benevole_contrat_relancer') return eqVerrouille_(function () { return benevoleContratRelancer_(clean_(data.id)); });
  if (op === 'intervention_decider') return eqVerrouille_(function () { return eqInterventionDecider_(clean_(data.id), data.num, clean_(data.valeur)); });
  if (op === 'stats') return eqStatsPour_(sess);
  if (op === 'stats_detail') return eqStatsDetail_(!!data.frais);
  if (op === 'creer_suivi') return eqVerrouille_(function () { return eqCreerSuivi_(clean_(data.genre), clean_(data.id), clean_(data.tab)); });
  if (op === 'photos_list') return eqPhotosListe_(clean_(data.id), clean_(data.type), clean_(data.tab));
  if (op === 'photo') return eqPhoto_(clean_(data.id), clean_(data.fid), false, clean_(data.type), clean_(data.tab));
  if (op === 'photo_hd') return eqPhoto_(clean_(data.id), clean_(data.fid), true, clean_(data.type), clean_(data.tab));
  if (op === 'send_email') return eqVerrouilleSouple_(function (verrou) { return eqEnvoyer_(clean_(data.id), data.edit, clean_(data.envoi_id), verrou); });
 if (op === 'send_libre') return eqVerrouille_(function () { return eqEnvoyerLibre_(clean_(data.id), data.objet, data.corps, Number(data.groupe) || 0); });
  if (op === 'reglages_lire') return eqReglagesPour_(sess);
  if (op === 'reglages_ecrire') return eqPourSess_(sess, eqVerrouille_(function () { const r = eqAvecRelance_(eqReglagesEcrire_(data.valeurs)); if (r && r.ok) r.ouvertures_raisons = eqRaisonsGlobales_(); return r; }));
  if (op === 'pole_ecrire') return eqPourSess_(sess, eqVerrouille_(function () { const r = eqAvecRelance_(eqEcrirePole_(clean_(data.nom), data.champs)); if (r && r.ok) r.pole_raison = eqRaisonPoleNom_(clean_(data.nom)); return r; }));
  if (op === 'email_reessayer') return eqVerrouille_(function () { return eqReessayerEmail_(clean_(data.id)); });
  if (op === 'valeurs_validees_apercu') return eqValeursValideesApercu_();
  if (op === 'volants_apercu') return eqVolantsApercu_();
  if (op === 'volants_copier') return eqVerrouille_(function () { return eqVolantsCopier_(); });
  if (op === 'valeurs_validees_appliquer') return eqVerrouille_(function () { return eqAvecRelance_(eqValeursValideesAppliquer_()); });
  if (op === 'email_exemple') return eqEmailExemple_(clean_(data.pole), clean_(data.cle));
  if (op === 'email_test_moi') return eqEmailTestMoi_(clean_(data.pole), clean_(data.cle), clean_(data.vers));
  if (op === 'formulaires_verifier') return eqFormulairesVerifier_(clean_(data.pole));
  if (op === 'texte_ecrire') return eqPourSess_(sess, eqVerrouille_(function () { return data.pole ? eqEcrireTextePole_(clean_(data.pole), clean_(data.cle), data.objet, data.corps, !!data.remettre) : eqEcrireTexte_(clean_(data.cle), data.objet, data.corps, !!data.remettre); }));
  if (op === 'donnees_ecrire') return eqVerrouille_(function () { return eqEcrireDonnees_(data.texte); });
  if (op === 'contrat_personne_televerser') return eqVerrouille_(function () { return eqContratPersonneTeleverser_(clean_(data.id), data.nom, data.contenu); });
  if (op === 'contrat_personne_retirer') return eqVerrouille_(function () { return eqContratPersonneRetirer_(clean_(data.id)); });
  if (op === 'admin_login') return eqAdminLogin_(String(data.password || ''));
  const OPS_ADMIN = EQ_OPS_ADMIN;
  if (OPS_ADMIN.indexOf(op) >= 0) {
    if (op === 'iban_lire' && sess.role === 'maitre' && sess.id !== 'commun') return eqIbanLire_(clean_(data.id), sess.nom);   // organisatrice principale (compte nommé) : IBAN sans le mot de passe administrateur. Jamais avec le mot de passe commun.
    if (!eqAdminValide_(clean_(data.admin_token))) return { ok: false, admin: false, error: "L'accès administrateur a expiré. Entre à nouveau ton mot de passe administrateur." };
    if (op === 'admin_lire') return eqAdminLire_();
    if (op === 'sauvegardes_lire') return eqSauvegardesLire_();
    if (op === 'iban_lire') return eqIbanLire_(clean_(data.id));
    if (op === 'comptes_lire') return eqComptesAdminLire_();
    if (op === 'compte_creer') return eqVerrouille_(function () { return eqCompteCreer_(data.nom, clean_(data.role), data.poles, data.email, data.equipes); });
    if (op === 'compte_modifier') return eqVerrouille_(function () { return eqCompteModifier_(clean_(data.id), data.nom, clean_(data.role), data.poles, data.email, data.equipes); });
  if (op === 'compte_inviter') return eqVerrouille_(function () { return eqCompteInviter_(clean_(data.id)); });
    if (op === 'compte_reinitialiser') return eqVerrouille_(function () { return eqCompteReinitialiser_(clean_(data.id)); });
    if (op === 'compte_supprimer') return eqVerrouille_(function () { return eqCompteSupprimer_(clean_(data.id)); });
    if (op === 'corbeille_lire') return eqCorbeilleLire_();
    if (op === 'profil_restaurer') return eqVerrouille_(function () { return eqProfilRestaurer_(clean_(data.id)); });
    if (op === 'profil_supprimer') return eqVerrouille_(function () { return eqProfilSupprimer_(clean_(data.id), data.confirmation); });
    if (op === 'sauvegarde_detail') return eqSauvegardeDetail_(clean_(data.id));
    if (op === 'sauvegarde_faire') return eqVerrouille_(function () { return eqSauvegardeFaire_(); });
    if (op === 'sauvegarde_restaurer') return eqVerrouille_(function () { return eqSauvegardeRestaurer_(clean_(data.id), data.confirmation, !!data.avec_reglages); });
    if (op === 'sauvegarde_supprimer') return eqVerrouille_(function () { return eqSauvegardeSupprimer_(clean_(data.id)); });
    if (op === 'sauvegarde_auto') return eqVerrouille_(function () { return eqSauvegardeAuto_(!!data.actif); });
    if (op === 'expediteur_lire') return eqExpediteurLire_();
    if (op === 'expediteur_ecrire') return eqVerrouille_(function () { return eqExpediteurEcrire_(clean_(data.adresse)); });
    if (op === 'expediteur_tester') return eqExpediteurTester_(clean_(data.vers));
    if (op === 'options_lire') return { ok: true, options: optionsEtat_() };
    if (op === 'options_ecrire') return eqVerrouille_(function () { return eqOptionEcrire_(clean_(data.cle), !!data.actif); });
    if (op === 'licence_lire') return { ok: true, licence: licenceEtat_() };
    if (op === 'licence_ecrire') return eqVerrouille_(function () { return eqLicenceEcrire_(data); });
    if (op === 'edition_creer') return eqVerrouille_(function () { return eqEditionCreer_(data.nom); });
    if (op === 'edition_statut') return eqVerrouille_(function () { return eqEditionStatut_(clean_(data.id), clean_(data.statut)); });
    if (op === 'nouvelle_edition_apercu') return eqNouvelleEditionApercu_();
    if (op === 'nouvelle_edition') return eqVerrouille_(function () { return eqNouvelleEdition_(data.confirmation, data.edition); });
    return eqVerrouille_(function () { return eqAdminEcrire_(clean_(data.cle), data.valeur); });
  }
  return { ok: false, error: 'Action inconnue.' };
}


// Candidatures + statuts du Suivi, les plus récentes d'abord.
function eqListe_() { return cacheLire_('liste', 30, eqListeBrut_); }   // v3.113 : liste gardée 30 s (vidée à chaque écriture)
function eqListeBrut_() {
  const classeur = classeur_();
  const cand = classeur.getSheetByName(P_TABS.CANDIDATURES);
  const suivi = classeur.getSheetByName(P_TABS.SUIVI);
  const statuts = {};
  if (suivi && suivi.getLastRow() >= 2) {
    suivi.getRange(2, 1, suivi.getLastRow() - 1, SUIVI_HEADERS.length).getValues().forEach(function (v) {
      if (!v[0]) return;
      const l = {};
      SUIVI_HEADERS.forEach(function (h, k) { l[h] = v[k]; });
      statuts[l.id] = l;
    });
  }
  const enAttente = {};
  emailsEnAttente_().forEach(function (m) { enAttente[m.id] = true; });
  const H = CANDIDATURES_HEADERS;
  const listesMarque = eqListesBenevoles_();   // v3.113 : liste dorée et liste noire lues UNE fois, avant la boucle
  const items = [];
  if (cand && cand.getLastRow() >= 2) {
    cand.getRange(2, 1, cand.getLastRow() - 1, H.length).getValues().forEach(function (v) {
      if (!v[H.indexOf('id')]) return;
      const id = v[H.indexOf('id')];
      const s = statuts[id] || {};
      items.push({
        id: id,
        date: eqDate_(v[H.indexOf('Date')]),
        pole: v[H.indexOf('Pôle')], projet: v[H.indexOf('Projet')], formule: v[H.indexOf('Formule')],
        prenom: v[H.indexOf('Prénom')], nom: v[H.indexOf('Nom')], email: v[H.indexOf('Email')], telephone: telFr_(v[H.indexOf('Téléphone')]),
        dossier: String(v[H.indexOf('Dossier Drive')] || ''), fiche: String(v[H.indexOf('Fiche')] || ''),
        selection: s['Sélection'] || '', dossier_final: s['Dossier final'] || '', paiement: s['Paiement'] || '', confirmation: s['Confirmation'] || '',
        alerte: String(s['Alerte'] || ''), email_a_envoyer: !!enAttente[id], origine: String(s['Origine'] || ''),
        marque: eqMarqueBenevole_(v[H.indexOf('Email')], listesMarque.doree, listesMarque.noire, { tel: v[H.indexOf('Téléphone')], prenom: v[H.indexOf('Prénom')], nom: v[H.indexOf('Nom')], nomComplet: '' })
      });
    });
  }
  items.reverse();
  return { ok: true, items: items, config: eqConfig_(), version: VERSION };
}

// Réglages du Portail : logo, grande image, nom de l'édition, dossier Drive principal.
// Une image est soit une adresse https, soit un nom de fichier du dépôt (ex. logo.png).
function eqImageSure_(valeur) {
  const v = String(valeur || '').trim();
  if (/^https:\/\/[^\s"'<>()]+$/i.test(v)) return v;
  if (/^[\w.\-\/]+\.(png|jpe?g|webp|svg|gif)$/i.test(v)) return v;
  return '';
}

function eqConfig_() {
  const r = lireReglages_();
  return {
    logo: optionActive_('personnalisation') ? eqImageSure_(r.logo_portail) : '',
    image: optionActive_('personnalisation') ? eqImageSure_(r.image_accueil) : '',
    options: optionsActives_(),
    licence: (function () { const l = licenceEtat_(); return { pause: l.pause }; })(),
    edition: String(r.edition || FESTIVAL),
    mode: String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST',
    drive: 'https://drive.google.com/drive/folders/' + edition_().folderId,
    fermetures: eqFermetures_(r),
    dossier_images: /^https:\/\/[^\s"'<>]+$/i.test(String(r.lien_dossier_images || '').trim()) ? String(r.lien_dossier_images).trim() : ''
  };
}

// Date lisible : 09/10/2026 15:26 (Google Sheets renvoie un objet Date, pas du texte).
function eqDate_(valeur) {
  if (!valeur) return '';
  if (typeof valeur.getTime === 'function') return Utilities.formatDate(valeur, 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const s = String(valeur);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})$/);
  return m ? m[3] + '/' + m[2] + '/' + m[1] + ' ' + m[4] : s;
}


// =====================================================================
// FICHE D'UNE CANDIDATURE : détail, changement de statut, envoi d'email
// Le mode TEST/REEL se lit ici, il ne se change jamais depuis le Portail.
// =====================================================================
// Questions déjà affichées ailleurs (titre, bloc Contact) : inutile de les répéter dans les réponses.
const EQ_DOUBLON = /^(Nom du projet|Ton prénom|Ton nom de famille|Ton email|Ton téléphone|As-tu déjà participé|Quelle\(s\) année\(s\))/;
const EQ_PISTES = ['Sélection', 'Dossier final', 'Paiement', 'Confirmation'];
const EQ_LIBELLES_EMAIL = {
  recue: 'Accusé de réception', acceptee: 'Candidature acceptée', attente: "Liste d'attente",
  refusee: 'Candidature refusée', final_recu: 'Dossier final reçu', confirmee: 'Participation confirmée', libre: 'Email libre', completer_pole: 'Informations à compléter (changement de pôle)'
};

// ---------- v3.91 : musiciens volants (réponses de la candidature copiées dans le dossier, puis question aux autres) ----------
function eqVolantsCandidatures_() {
  const feuille = classeur_().getSheetByName(P_TABS.CANDIDATURES);
  const par = {};
  if (!feuille || feuille.getLastRow() < 2) return par;
  const v = feuille.getDataRange().getValues();
  const colVol = v[0].map(String).indexOf('Musiciens volants'), colMail = v[0].map(String).indexOf('Email'), colPole = v[0].map(String).indexOf('Pôle');
  if (colVol < 0 || colMail < 0) return par;
  for (let i = 1; i < v.length; i++) {
    const rep = String(v[i][colVol] || '').trim();
    if (!rep || (colPole >= 0 && String(v[i][colPole]) !== 'Artiste')) continue;
    par[String(v[i][colMail]).trim().toLowerCase()] = rep;
  }
  return par;
}
function eqVolantsListes_() {
  const lignes = eqLireOnglet_('Artistes');
  const cands = eqVolantsCandidatures_();
  const copier = [], questionner = [], deja = [];
  lignes.forEach(function (o) {
    const id = String(o.submission_id || '');
    if (!id) return;
    const nom = String(o.name || '').trim() || (String(o.first_name || '') + ' ' + String(o.last_name || '')).trim();
    if (String(o.flying_musicians || '').trim()) { deja.push({ id: id, nom: nom }); return; }
    const rep = cands[String(o.email || '').trim().toLowerCase()];
    if (rep) copier.push({ id: id, nom: nom, valeur: rep });
    else questionner.push({ id: id, nom: nom, email: String(o.email || '') });
  });
  return { copier: copier, questionner: questionner, deja: deja };
}
function eqVolantsApercu_() {
  const l = eqVolantsListes_();
  return { ok: true, copier: l.copier, questionner: l.questionner.map(function (x) { return { id: x.id, nom: x.nom }; }), deja: l.deja.length };
}
function eqVolantsCopier_() {
  const l = eqVolantsListes_();
  const classeur = classeur_();
  const f = creerOnglet_(classeur, ONGLET_MODIFS, ['Date', 'Id', 'Pôle', 'Projet', 'Champ', 'Avant', 'Après', 'Par'], []);
  const date = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  l.copier.forEach(function (x) {
    updateExisting_(classeur, 'Artistes', { submission_id: x.id, flying_musicians: x.valeur });
    f.appendRow([date, x.id, 'Artiste', x.nom, 'Musiciens volants', '', x.valeur, 'Équipe (copie de la candidature)']);
  });
  return { ok: true, copies: l.copier.length };
}
function eqVerrouille_(travail) {
  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(30000)) return { ok: false, error: 'Un autre changement est en cours. Réessaie dans un instant.' };
  try { return travail(); } finally { verrou.releaseLock(); }
}

// Comme eqVerrouille_, mais le travail peut LÂCHER le verrou pendant sa partie lente (envoi d'un email avec pièce jointe), puis le reprendre pour écrire le résultat.
function eqVerrouilleSouple_(travail) {
  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(30000)) return { ok: false, error: 'Un autre changement est en cours. Réessaie dans un instant.' };
  let tenu = true;
  const ctrl = {
    liberer: function () { if (tenu) { verrou.releaseLock(); tenu = false; } },
    reprendre: function () { if (!tenu) { tenu = !!verrou.tryLock(30000); if (!tenu) Logger.log('Verrou non repris : le résultat de l\'envoi est écrit quand même.'); } }
  };
  try { return travail(ctrl); } finally { if (tenu) verrou.releaseLock(); }
}

function eqIdValide_(id) { return /^[a-zA-Z0-9-]{8,100}$/.test(id || ''); }

function eqCandidature_(id) {
  const cand = classeur_().getSheetByName(P_TABS.CANDIDATURES);
  if (!cand || cand.getLastRow() < 2) return null;
  const H = CANDIDATURES_HEADERS;
  const largeur = Math.max(cand.getLastColumn(), H.length);
  const entetes = cand.getRange(1, 1, 1, largeur).getValues()[0];
  const lignes = cand.getRange(2, 1, cand.getLastRow() - 1, largeur).getValues();
  for (let i = 0; i < lignes.length; i++) {
    const v = lignes[i];
    if (v[H.indexOf('id')] !== id) continue;
    const texte = String(v[H.indexOf('Réponses')] || '');
    // Une colonne par question : on les remet dans l'ordre du formulaire (celui du texte de secours).
    const champs = [];
    for (let k = H.length; k < largeur; k++) {
      const valeur = String(v[k] == null ? '' : v[k]).trim();
      if (entetes[k] && valeur !== '' && !EQ_DOUBLON.test(String(entetes[k]))) champs.push({ label: String(entetes[k]), value: valeur });
    }
    champs.sort(function (a, b) {
      const ia = texte.indexOf(a.label + ' : '), ib = texte.indexOf(b.label + ' : ');
      return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
    });
    return {
      id: id, date: eqDate_(v[H.indexOf('Date')]), pole: v[H.indexOf('Pôle')], projet: v[H.indexOf('Projet')], formule: v[H.indexOf('Formule')],
      prenom: v[H.indexOf('Prénom')], nom: v[H.indexOf('Nom')], email: v[H.indexOf('Email')], telephone: telFr_(v[H.indexOf('Téléphone')]),
      passe: String(v[H.indexOf('Déjà participé')] || ''), dossier: String(v[H.indexOf('Dossier Drive')] || ''), fiche: String(v[H.indexOf('Fiche')] || ''),
      champs: champs, reponses: texte
    };
  }
  return null;
}

// Photos : on charge d'abord la liste (rapide), puis chaque photo à part, pour les afficher au fur et à mesure.
// Les petites copies restent 6 h en mémoire : la 2e ouverture est instantanée.
// type : 'candidature' (par défaut), 'participant' (dossier final) ou 'benevole' (portrait).
function eqDossierUrl_(id, type, tab) {
  if (type === 'benevole') {
    const b = eqLireOnglet_('Bénévoles').filter(function (o) { return String(o.submission_id) === id; })[0];
    return b ? String(b.drive_folder || '') : '';
  }
  if (type === 'participant') {
    if (eqOngletsParticipants_().indexOf(tab) < 0) return '';
    const p = eqLireOnglet_(tab).filter(function (o) { return String(o.submission_id) === id; })[0];
    return p ? String(p.drive_folder || '') : '';
  }
  const c = eqCandidature_(id);
  return c ? String(c.dossier || '') : '';
}

function eqFichiersImages_(dossier, motif) {
  const sortie = [];
  const it = dossier.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (motif.test(f.getName())) sortie.push(f);
  }
  sortie.sort(function (a, b) { return a.getName() < b.getName() ? -1 : 1; });
  return sortie;
}

function eqSousDossier_(dossier, nom) {
  const it = dossier.getFoldersByName(nom);
  return it.hasNext() ? it.next() : null;
}

function eqPhotosListe_(id, type, tab) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  type = type === 'benevole' || type === 'participant' ? type : 'candidature';
  const cache = CacheService.getScriptCache();
  const memo = cache.get('eq_phl_' + id);
  if (memo) return { ok: true, photos: JSON.parse(memo) };
  const url = eqDossierUrl_(id, type, tab);
  if (!url) return { ok: false, error: 'Dossier introuvable.' };
  const photos = [];
  try {
    const m = url.match(/folders\/([-\w]{20,})/);
    if (m) {
      const racine = DriveApp.getFolderById(m[1]);
      let fichiers = [];
      if (type === 'benevole') {
        fichiers = eqFichiersImages_(racine, /-portrait\.jpe?g$/i);
      } else if (type === 'participant') {
        const dossierPhotos = eqSousDossier_(racine, 'Photos');
        if (dossierPhotos) {
          fichiers = eqFichiersImages_(dossierPhotos, /\.(jpe?g|png|webp)$/i);
          const galerie = eqSousDossier_(dossierPhotos, 'Galerie');
          if (galerie) fichiers = fichiers.concat(eqFichiersImages_(galerie, /\.(jpe?g|png|webp)$/i));
        }
      } else {
        fichiers = eqFichiersImages_(racine, /^photo-\d+\.jpg$/);
      }
      fichiers.slice(0, 12).forEach(function (f) { photos.push({ fid: f.getId(), url: 'https://drive.google.com/file/d/' + f.getId() + '/view' }); });
    }
  } catch (err) {
    console.log('Photos non listées : ' + (err && err.message ? err.message : err));
  }
  if (photos.length) cache.put('eq_phl_' + id, JSON.stringify(photos), 3600);
  return { ok: true, photos: photos };
}

// hd = true : la grande image de la fiche. On envoie la vraie photo si elle n'est pas trop lourde, sinon la petite copie.
function eqPhoto_(id, fid, hd, type, tab) {
  if (!eqIdValide_(id) || !/^[-\w]{20,}$/.test(fid || '')) return { ok: false, error: 'Photo inconnue.' };
  const liste = eqPhotosListe_(id, type, tab);
  if (!liste.ok || !liste.photos.some(function (p) { return p.fid === fid; })) return { ok: false, error: 'Photo inconnue.' };
  const cache = CacheService.getScriptCache();
  if (hd) {
    try {
      const grand = DriveApp.getFileById(fid).getBlob();
      const octets = grand.getBytes();
      if (octets.length <= 1200000) return { ok: true, src: 'data:' + (grand.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(octets), hd: true };
    } catch (errHd) { /* on retombe sur la petite copie */ }
  }
  const memo = cache.get('eq_ph_' + fid);
  if (memo) return { ok: true, src: memo };
  try {
    const f = DriveApp.getFileById(fid);
    const blob = f.getThumbnail() || f.getBlob();
    const src = 'data:' + (blob.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(blob.getBytes());
    if (src.length < 95000) cache.put('eq_ph_' + fid, src, 21600);
    return { ok: true, src: src };
  } catch (err) {
    return { ok: false, error: 'Photo illisible.' };
  }
}

function eqStatuts_(ligne) {
  const s = {};
  EQ_PISTES.forEach(function (p) { s[p] = ligne ? (ligne[p] || '') : ''; });
  if (!s['Sélection']) s['Sélection'] = 'À étudier';
  s.alerte = ligne ? String(ligne['Alerte'] || '') : '';
  s.dernier_email = ligne ? String(ligne['Dernier email'] || '') : '';
  return s;
}

// Email préparé pour cette personne (prêt à partir), avec son destinataire réel dans le mode actuel.
// Un email « impossible » (réglage manquant) est réessayé tout seul quand un réglage est enregistré : plus besoin de remettre le statut à zéro.
function eqAlerteEmailBloque_(ligne) {
  const m = /^Email « ([a-z_]+) » impossible/.exec(String(ligne['Alerte'] || ''));
  return m ? m[1] : '';
}
function eqReessayerLigne_(feuille, numero) {
  const ligne = lireLigneSuivi_(feuille, numero);
  const cle = eqAlerteEmailBloque_(ligne);
  if (!cle) return { ok: false, message: "Aucun email bloqué sur cette ligne." };
  const prepare = preparerEmail_(cle, ligne, false);
  return { ok: prepare.statut !== 'Erreur', message: messagePrepare_(cle, prepare), cle: cle };
}
function eqReessayerEmail_(id) {
  const feuille = feuilleSuivi_();
  const ligne = trouverSuivi_(id);
  if (!ligne) return { ok: false, error: 'Ligne introuvable.' };
  const r = eqReessayerLigne_(feuille, ligne._row);
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message };
}
function eqAvecRelance_(resultat) {
  if (!resultat || resultat.ok === false) return resultat;
  try {
    const feuille = feuilleSuivi_();
    if (feuille.getLastRow() < 2) return resultat;
    const iA = SUIVI_HEADERS.indexOf('Alerte');
    const alertes = feuille.getRange(2, iA + 1, feuille.getLastRow() - 1, 1).getValues();
    let debloques = 0, essais = 0;
    for (let k = 0; k < alertes.length && essais < 40; k++) {
      if (!/^Email « [a-z_]+ » impossible/.test(String(alertes[k][0] || ''))) continue;
      essais++;
      if (eqReessayerLigne_(feuille, k + 2).ok) debloques++;
    }
    if (debloques) resultat.emails_debloques = debloques;
  } catch (err) { Logger.log('Nouvel essai des emails bloqués : ' + err.message); }
  return resultat;
}
function eqEmailPret_(id) {
  const prets = emailsEnAttente_().filter(function (e) { return e.id === id; });
  if (!prets.length) return null;
  const cle = prets[prets.length - 1].cle;
  const ligne = trouverSuivi_(id);
  const email = ligne ? construireEmail_(cle, ligne) : { erreur: 'Ligne introuvable dans Suivi.' };
  if (email.erreur) return { cle: cle, libelle: EQ_LIBELLES_EMAIL[cle] || cle, erreur: email.erreur };
  // Email d'acceptation : le contrat personnel de la personne est joint. Sans contrat, l'envoi est bloqué (sauf si le contrat n'est pas obligatoire).
  let pieceJointe = null, bloque = '';
  if ((cle === 'acceptee' || cle === 'benevole_acceptee') && ligne && !/@example\.org$/i.test(String(ligne['Email'] || ''))) {
    const ct = lireContratPersonne_(id);
    if (ct) pieceJointe = ct.nom;
    else if (cle === 'acceptee' && contratObligatoire_()) bloque = "Le contrat de cette personne n'est pas encore ajouté. Ajoute-le dans la carte « Contrat à envoyer », puis envoie l'email.";   // v3.99 : les bénévoles sont validés avant que leur contrat soit prêt, rien ne bloque
  }
  return {
    cle: cle, libelle: EQ_LIBELLES_EMAIL[cle] || cle, objet: email.options.subject,
    objet_modifiable: email.options.subject.replace(/^\[TEST pour [^\]]*\]\s*/, ''), corps: email.options.body, corps_html: email.options.htmlBody,
    destinataire: email.options.to, reel: email.reel,
    piece_jointe: pieceJointe, bloque: bloque,
    infos: (email.optionnels || []).map(function (k) { return { cle: k, libelle: LIENS_FACULTATIFS[k], ou: k === 'lien_whatsapp' ? 'pole' : 'general', pole: ligne ? String(ligne['Pôle']) : '' }; })
  };
}

// Tous les emails de cette candidature (accusé de réception compris), du plus récent au plus ancien.
function eqHistorique_(id) {
  const liste = [];
  journalValeurs_().forEach(function (l) {
    if (l[1] !== id || l[6] === 'Annulé') return;
    liste.push({ date: eqDate_(l[0]), libelle: EQ_LIBELLES_EMAIL[l[4]] || String(l[4]), statut: String(l[6]), mode: String(l[5] || ''), detail: String(l[7] || ''), objet: String(l[8] || ''), corps: String(l[9] || '') });
  });
  return liste.reverse().slice(0, 30);
}

// PDF d'une fiche : le renvoie s'il existe, sinon le crée à la demande (fiches d'avant la copie PDF). La fiche doit se trouver dans le dossier indiqué.
function eqFichePdf_(urlFiche, urlDossier) {
  try {
    const idDoc = idDocDepuisUrl_(urlFiche);
    if (!idDoc) return { ok: false, error: 'Adresse de la fiche non reconnue : ' + String(urlFiche || '(vide)').slice(0, 80) };
    if (!urlDossier) return { ok: false, error: 'Cette personne n’a pas de dossier Drive.' };
    const dossier = folderFromUrl_(urlDossier);
    const source = DriveApp.getFileById(idDoc);
    let dedans = false;
    const parents = source.getParents();
    while (parents.hasNext()) { if (parents.next().getId() === dossier.getId()) dedans = true; }
    if (!dedans) return { ok: false, error: 'Cette fiche ne se trouve pas dans ce dossier.' };
    let url = lienPdfFiche_(urlFiche, urlDossier);
    if (!url) url = exporterFichePdf_(idDoc, dossier);
    return url ? { ok: true, url: url } : { ok: false, error: 'Le PDF n’a pas pu être créé. Réessaie dans un instant.' };
  } catch (err) {
    return { ok: false, error: 'Le PDF n’a pas pu être créé : ' + String(err && err.message ? err.message : err).slice(0, 120) };
  }
}

function eqDetail_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  const c = eqCandidature_(id);
  if (!c) return { ok: false, error: 'Candidature introuvable.' };
  const ligne = trouverSuivi_(id);
  c.statuts = eqStatuts_(ligne);
  c.email_pret = eqEmailPret_(id);
  c.emails = eqHistorique_(id);
  c.contrat_joint = eqContratPersonne_(id);
  c.fiche_pdf = lienPdfFiche_(c.fiche, c.dossier);
  c.origine = String((trouverSuivi_(id) || {})['Origine'] || '');
  c.contrat_signe = eqContratSigneDe_(id);
  c.contrat_requis = contratObligatoire_();
  c.envoi_en_cours = envoiEnCoursPour_(id);   // un envoi commencé et pas fini : { statut: 'En cours' | 'Interrompu', depuis, detail }
  c.marque = eqMarquePers_(c.email, c.telephone, c.prenom, c.nom, '');   // v3.105
  c.interventions = interventionsDe_(id, c);   // Workshops : une ou deux interventions et leur décision (null pour les autres pôles)
  return { ok: true, detail: c, listes: SUIVI_LISTES, mode: eqConfig_().mode };
}

// Change un statut du Suivi (les emails se préparent comme dans le Sheet, rien ne part).
function eqStatut_(id, piste, valeur) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  if (EQ_PISTES.indexOf(piste) < 0 || (SUIVI_LISTES[piste] || []).indexOf(valeur) < 0) return { ok: false, error: 'Statut inconnu.' };
  const feuille = feuilleSuivi_();
  const ligne = trouverSuivi_(id);
  if (!ligne) return { ok: false, error: 'Cette candidature est absente de Suivi. Menu Portail du Sheet : Créer les lignes Suivi manquantes.' };
  const r = changerStatut_(feuille, ligne._row, piste, valeur);
  const apres = trouverSuivi_(id);
  return { ok: r.ok !== false, message: r.message, statuts: eqStatuts_(apres), email_pret: eqEmailPret_(id), emails: eqHistorique_(id) };
}

// Envoie l'email préparé. En mode TEST il part vers l'adresse de test, jamais vers le candidat.
// edit (facultatif) : { objet, corps, base } = texte modifié pour cet envoi seulement, le modèle ne change pas.
function eqEnvoyer_(id, edit, envoiId, verrou) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  // Identifiant d'envoi : une même demande répétée (clic en double, page qui a expiré puis réessaie) ne renvoie jamais l'email.
  const cache = CacheService.getScriptCache();
  const cleEnvoi = /^[a-zA-Z0-9-]{8,64}$/.test(envoiId || '') ? 'envoi_' + id + '_' + envoiId : '';
  if (cleEnvoi) {
    const memo = cache.get(cleEnvoi);
    if (memo) {
      let o = {}; try { o = JSON.parse(memo); } catch (err) { /* mémo illisible : traité comme absent */ }
      if (o.etat === 'fini' && o.reponse) return Object.assign({}, o.reponse, { deja: true });
      if (o.etat === 'en_cours') return { ok: false, en_cours: true, statut: 'En cours', error: 'Cet envoi est déjà en cours. Ne le relance pas : vérifie dans une minute.' };
    }
  }
  const ligne = trouverSuivi_(id);
  if (!ligne) return { ok: false, error: 'Cette candidature est absente de Suivi.' };
  let surcharge = null;
  if (edit && typeof edit === 'object') {
    const objet = String(edit.objet || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
    const corps = String(edit.corps || '').replace(/\r\n/g, '\n').trim().slice(0, 20000);
    if (!objet || !corps) return { ok: false, error: "L'objet et le texte de l'email ne peuvent pas être vides." };
    surcharge = { objet: objet, corps: corps, base: String(edit.base || '') };
  }
  if (cleEnvoi) cache.put(cleEnvoi, JSON.stringify({ etat: 'en_cours' }), 21600);
  let r;
  try { r = envoyerPourLigne_(ligne, surcharge, verrou); }
  catch (err) { if (cleEnvoi) cache.remove(cleEnvoi); throw err; }
  if (!r) { if (cleEnvoi) cache.remove(cleEnvoi); return { ok: false, error: "Aucun email prêt pour cette candidature. Change d'abord un statut." }; }
  const apres = trouverSuivi_(id);
  const rep = { ok: r.statut === 'Envoyé', statut: r.statut, detail: r.detail, error: r.statut === 'Envoyé' ? '' : (r.detail || r.statut), statuts: eqStatuts_(apres), email_pret: eqEmailPret_(id), emails: eqHistorique_(id) };
  if (r.statut === 'En cours' || r.statut === 'Interrompu') { rep.en_cours = true; if (cleEnvoi) cache.remove(cleEnvoi); }
  else if (cleEnvoi) cache.put(cleEnvoi, JSON.stringify({ etat: 'fini', reponse: rep }), 21600);
  return rep;
}


// v3.92 : le mode d'envoi (TEST ou REEL) accompagne les listes, pour l'afficher dans le panneau d'email groupé.
function eqAvecMode_(r) { if (r && typeof r === 'object' && !Array.isArray(r)) r.mode = eqConfig_().mode; return r; }

// Email libre : l'objet et le texte sont écrits à la main, la personne est celle de la fiche (jamais une adresse tapée).
function eqEnvoyerLibre_(id, objet, corps, groupe) {
 if (!eqIdValide_(id)) return { ok: false, error: 'Référence inconnue.' };
 const ligne = trouverSuivi_(id);
 if (!ligne) return { ok: false, error: "Cette personne n'a pas encore de ligne de suivi. Crée le suivi d'abord." };
 const sujet = String(objet || '').replace(/[\r\n]+/g, ' ').trim();
 const texte = String(corps || '').replace(/\r\n/g, '\n').trim();
 if (!sujet || !texte) return { ok: false, error: "L'objet et le texte de l'email ne peuvent pas être vides." };
 if (sujet.length > 200) return { ok: false, error: "L'objet est trop long (200 caractères au maximum)." };
 if (texte.length > 20000) return { ok: false, error: 'Le texte est trop long (20 000 caractères au maximum).' };
 // {prenom} et {lien_dossier} (le lien personnel du dossier final, artistes et workshops) sont remplacés pour chaque personne.
 const reg = lireReglages_();
 const perso = function (t) {
  return String(t).replace(/\{prenom\}/g, String(ligne['Prénom'] || '').trim())
   .replace(/\{lien_dossier\}/g, (['Artiste', 'Atelier'].indexOf(String(ligne['Pôle'])) >= 0 && ligne['id']) ? lienFinalPour_(ligne['id'], reg.lien_formulaire_final) : '');
 };
 const r = envoyerLibre_(ligne, perso(sujet), perso(texte), null, groupe > 1 ? Math.min(groupe, 500) : 0);
 return { ok: r.statut === 'Envoyé', statut: r.statut, detail: r.detail, error: r.statut === 'Envoyé' ? '' : (r.detail || 'Envoi impossible.'), emails: eqHistorique_(id) };
}

// =====================================================================
// PARTICIPANTS (dossiers finaux) et BÉNÉVOLES
// Les lignes viennent des onglets de la base ; les statuts, des lignes Suivi.
// Participants : rapprochés de leur candidature par email + projet + pôle.
// Bénévoles : la ligne Suivi porte la même référence d'inscription.
// =====================================================================
// Calculé à l'appel (et non au chargement du fichier) : TABS est défini dans Code.gs, dont l'ordre de chargement n'est pas garanti.
function eqOngletsParticipants_() { return Object.keys(TABS).filter(function (c) { return c !== 'Bénévole'; }).map(function (c) { return TABS[c]; }); }

// Lit un onglet de la base (Artistes, Bénévoles...) : une liste d'objets { clé: valeur }.
// v3.109 : pendant l'opération de lecture « demarrage », un onglet n'est lu qu'une fois (liste, participants, bénévoles et chiffres le partagent).
// Jamais actif pendant une écriture : MEMO_EXEC.lecture n'est levé que par « demarrage ».
function eqLireOnglet_(tab) {
  if (MEMO_EXEC.lecture) { MEMO_EXEC.onglets = MEMO_EXEC.onglets || {}; if (!MEMO_EXEC.onglets[tab]) MEMO_EXEC.onglets[tab] = eqLireOngletBrut_(tab); return MEMO_EXEC.onglets[tab].slice(); }
  return eqLireOngletBrut_(tab);
}
function eqLireOngletBrut_(tab) {
  const feuille = classeur_().getSheetByName(tab);
  if (!feuille || feuille.getLastRow() < 2) return [];
  const colonnes = columnsFor_(tab);
  const largeur = Math.max(feuille.getLastColumn(), colonnes.length);
  const valeurs = feuille.getRange(1, 1, feuille.getLastRow(), largeur).getValues();
  const indices = colonnes.map(function (c) { return valeurs[0].indexOf(c.label); });
  return valeurs.slice(1).map(function (v) {
    const o = {};
    colonnes.forEach(function (c, k) { if (indices[k] >= 0) o[c.key] = v[indices[k]]; });
    return o;
  }).filter(function (o) { return o.submission_id; });
}

function eqSuiviLignes_() {
  if (MEMO_EXEC.lecture) { if (!MEMO_EXEC.suiviLignes) MEMO_EXEC.suiviLignes = eqSuiviLignesBrut_(); return MEMO_EXEC.suiviLignes.slice(); }
  return eqSuiviLignesBrut_();
}
function eqSuiviLignesBrut_() {
  const feuille = feuilleSuivi_();
  const lignes = [];
  if (feuille.getLastRow() < 2) return lignes;
  feuille.getRange(2, 1, feuille.getLastRow() - 1, SUIVI_HEADERS.length).getValues().forEach(function (v) {
    if (!v[0]) return;
    const l = {};
    SUIVI_HEADERS.forEach(function (h, k) { l[h] = v[k]; });
    lignes.push(l);
  });
  return lignes;
}

function eqDateTri_(valeur) { const d = dateCellule_(valeur); return d ? d.getTime() : 0; }

function eqListeParticipants_() { return cacheLire_('participants', 30, eqListeParticipantsBrut_); }
function eqListeParticipantsBrut_() {
  const listesMarque = eqListesBenevoles_();   // v3.113 : lues une seule fois
  const parId = {};
  eqSuiviLignes_().forEach(function (l) { parId[String(l.id)] = l; });
  const enAttente = {};
  emailsEnAttente_().forEach(function (m) { enAttente[m.id] = true; });
  const items = [];
  Object.keys(TABS).forEach(function (categorie) {
    if (categorie === 'Bénévole') return;
    eqLireOnglet_(TABS[categorie]).forEach(function (o) {
      const pole = String(o.category || categorie);
      const s = parId[String(o.submission_id)] || null;
      items.push({
        id: String(o.submission_id), tab: TABS[categorie], pole: pole, nom: String(o.name || ''),
        sous_titre: String(o.subtitle || o.title_pro || o.artist_type || ''), email: String(o.email || ''),
        date: eqDate_(o.timestamp), _t: eqDateTri_(o.timestamp), dossier: String(o.drive_folder || ''), fiche: String(o.document_url || ''),
        suivi_id: s ? String(s.id) : '', sans_suivi: !s, selection: s ? (s['Sélection'] || '') : '', dossier_final: s ? (s['Dossier final'] || '') : '',
        paiement: s ? (s['Paiement'] || '') : '', confirmation: s ? (s['Confirmation'] || '') : '', alerte: s ? String(s['Alerte'] || '') : '',
        email_a_envoyer: !!enAttente[String(o.submission_id)],
        marque: eqMarqueBenevole_(o.email, listesMarque.doree, listesMarque.noire, { tel: o.phone, prenom: o.first_name, nom: o.last_name, nomComplet: o.name })
      });
    });
  });
  items.sort(function (a, b) { return b._t - a._t; });
  items.forEach(function (i) { delete i._t; });
  return { ok: true, items: items };
}

const EQ_GROUPES = {
  lodging: 'Hébergement', presentation: 'Présentation', members: 'Membres', second: 'Deuxième personne', links: 'Liens',
  artisttech: 'Infos techniques', workshoptech: 'Infos techniques', standtech: 'Infos techniques', technical: 'Infos techniques', seo: 'Pour le site (SEO)'
};
const EQ_ORDRE_GROUPES = ['Hébergement', 'Présentation', 'Membres', 'Deuxième personne', 'Infos techniques', 'Liens', 'Pour le site (SEO)'];
// Déjà montrés ailleurs (titre, contact, boutons) ou purement techniques : pas répétés dans les cartes.
const EQ_EXCLUS = ['accueil_data', 'category', 'name', 'phone', 'email', 'first_name', 'last_name', 'drive_folder', 'document_url', 'submission_id', 'timestamp', 'consent',
  'featured_image', 'gallery_folder', 'gallery_formats', 'contract_file', 'payment_proof', 'insurance_file', 'volunteer_portrait', 'volunteer_team_1', 'volunteer_team_2', 'volunteer_motivation'];

// Toutes les informations du dossier final, regroupées en cartes (rien d'oublié : on suit les colonnes de l'onglet).
function eqGroupes_(tab, o) {
  const groupes = {};
  const ajouter = function (titre, champ) { (groupes[titre] = groupes[titre] || []).push(champ); };
  const vus = {};
  columnsFor_(tab).forEach(function (c) {
    if (EQ_EXCLUS.indexOf(c.key) >= 0) return;
    const valeur = String(o[c.key] == null ? '' : o[c.key]).trim();
    if (valeur === '') return;
    const titre = EQ_GROUPES[c.group] || 'Autres informations';
    const membre = c.key.match(/^member_(\d)_(name|bio)$/);
    if (membre) {
      if (vus[membre[1]]) return;
      vus[membre[1]] = true;
      const nom = String(o['member_' + membre[1] + '_name'] || '').trim();
      const bio = String(o['member_' + membre[1] + '_bio'] || '').trim();
      if (nom || bio) ajouter('Membres', { cle: 'member_' + membre[1], label: nom || ('Membre ' + membre[1]), value: bio || '-' });
      return;
    }
    ajouter(titre, { cle: c.key, label: c.label, value: valeur, lien: c.group === 'links' });
  });
  return EQ_ORDRE_GROUPES.concat(Object.keys(groupes).filter(function (t) { return EQ_ORDRE_GROUPES.indexOf(t) < 0; }))
    .filter(function (t) { return groupes[t]; }).map(function (t) { return { titre: t, champs: groupes[t] }; });
}

function eqJsonSur_(t) { try { const x = JSON.parse(String(t || '{}')); return x && typeof x === 'object' ? x : {}; } catch (err) { return {}; } }
// Fiche technique PDF envoyée par la personne : le lien est dans l'onglet s'il existe (Workshops), sinon on la cherche dans son dossier Drive (Artistes : pas de colonne dédiée).
function eqFicheTechnique_(o) {
  const dejaLa = String(o.technical_sheet || '').trim();
  if (dejaLa) return dejaLa;
  try {
    if (!o.drive_folder) return '';
    const it = folderFromUrl_(String(o.drive_folder)).getFilesByName('fiche-technique.pdf');
    return it.hasNext() ? it.next().getUrl() : '';
  } catch (err) { return ''; }
}

function eqLienParticipant_(id, s) {
  try {
    const base = String(lireReglages_().lien_formulaire_final || '').trim();
    return (s && base && selectionAcceptee_(s['Sélection'])) ? lienFinalPour_(id, base) : '';
  } catch (err) { return ''; }
}

function eqDetailParticipant_(id, tab) {
  if (!eqIdValide_(id) || eqOngletsParticipants_().indexOf(tab) < 0) return { ok: false, error: 'Participant inconnu.' };
  const o = eqLireOnglet_(tab).filter(function (x) { return String(x.submission_id) === id; })[0];
  if (!o) return { ok: false, error: 'Participant introuvable.' };
  const pole = String(o.category || '');
  const s = trouverSuivi_(id);
  const suiviId = s ? id : '';
  const detail = {
    genre: 'participant', id: id, tab: tab, pole: pole, projet: String(o.name || ''),
    sous_titre: String(o.subtitle || o.title_pro || o.artist_type || ''),
    prenom: String(o.first_name || ''), nom: String(o.last_name || ''), email: String(o.email || ''), telephone: telFr_(o.phone),
    date: eqDate_(o.timestamp), dossier: String(o.drive_folder || ''), fiche: String(o.document_url || ''), fiche_pdf: lienPdfFiche_(o.document_url, o.drive_folder), fiche_technique: eqFicheTechnique_(o),
    contrat: String(o.contract_file || ''), preuve: String(o.payment_proof || ''), assurance: String(o.insurance_file || ''), assurance_requise: pole !== 'Artiste', hygiene: String(o.hygiene_file || ''), hygiene_note: String(o.hygiene_note || ''), assurance_note: String(o.insurance_note || ''), hygiene_requise: pole === 'Stand / Miam Miam', accueil: String(o.accueil || ''), accueil_requis: pole === 'Artiste' || pole === 'Atelier', iban_possible: IBAN_POLES.indexOf(pole) >= 0, iban_renseigne: IBAN_POLES.indexOf(pole) >= 0 && !!lireIban_(id), payant: String(lirePole_(pole).payant || '').trim().toUpperCase() === 'OUI',
    accueil: String(o.accueil || ''), accueil_data: eqJsonSur_(o.accueil_data), accueil_possible: tab === 'Artistes' || tab === 'Ateliers',
    groupes: eqGroupes_(tab, o), suivi_id: suiviId, statuts: eqStatuts_(s),
    email_pret: suiviId ? eqEmailPret_(suiviId) : null, emails: suiviId ? eqHistorique_(suiviId) : [],
    marque: eqMarquePers_(o.email, o.phone, o.first_name, o.last_name, o.name),
    modif: eqChampsModifiables_(tab, o, pole, suiviId),
    fiche_a_refaire: eqFicheARefaire_(o.document_url, o.drive_folder),
    lien_participant: eqLienParticipant_(id, s)   // v3.120 : même lien que celui de la personne (photos comprises)
  };
  return { ok: true, detail: detail, listes: SUIVI_LISTES, mode: eqConfig_().mode };
}

// Marque d'un bénévole : liste noire (carré noir) avant liste dorée (étoile), sinon rien.
// v3.96 : une ligne des listes peut être un email, un numéro de téléphone ou un nom (prénom et nom, dans n'importe quel ordre).
// perso (facultatif) : { tel, prenom, nom, nomComplet } en plus de l'email.
function eqSansAccents_(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
function eqMotsNom_(t) { return eqSansAccents_(t).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).sort().join(' '); }
function eqChiffresTel_(t) {
  const c = String(t || '').replace(/\D/g, '');
  return c.length >= 9 ? c.slice(-9) : '';   // 06 12 34 56 78, +33 6 12 34 56 78 et 0033612345678 donnent la même clé
}
// Une ligne de liste devient une clé : { email } ou { tel } ou { nom }.
function eqCleListe_(ligne) {
  const l = String(ligne || '').trim();
  if (!l) return null;
  if (l.indexOf('@') >= 0) return { email: l.toLowerCase() };
  if (/\d/.test(l) && !/[a-zA-Z\u00C0-\u017F]/.test(l)) { const t = eqChiffresTel_(l); return t ? { tel: t } : null; }
  const n = eqMotsNom_(l);
  return n && n.split(' ').length >= 2 ? { nom: n } : null;   // un seul mot est trop vague : jamais de marque
}
function eqDansListe_(liste, email, perso) {
  const a = String(email || '').trim().toLowerCase();
  const tel = eqChiffresTel_(perso && perso.tel);
  const noms = {};
  if (perso) {
    [String(perso.prenom || '') + ' ' + String(perso.nom || ''), String(perso.nomComplet || '')].forEach(function (x) { const n = eqMotsNom_(x); if (n && n.split(' ').length >= 2) noms[n] = true; });
  }
  for (let i = 0; i < liste.length; i++) {
    const k = eqCleListe_(liste[i]);
    if (!k) continue;
    if (k.email && a && k.email === a) return true;
    if (k.tel && tel && k.tel === tel) return true;
    if (k.nom && noms[k.nom]) return true;
  }
  return false;
}
function eqMarqueBenevole_(email, doree, noire, perso) {
  if (eqDansListe_(noire, email, perso)) return 'noire';
  if (eqDansListe_(doree, email, perso)) return 'doree';
  return '';
}
function eqListesBenevoles_() {
  const r = lireReglages_();
  const lire = function (v) { return String(v || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean); };
  return { doree: lire(r.liste_doree), noire: lire(r.liste_noire) };
}
// « Toute la période » ou « 22/05, 23/05 » : la liste des jours (jj/mm) où la personne est disponible. Vide si rien n'a été indiqué (ancienne candidature).
function eqJoursDispo_(texte) {
  const t = String(texte || '');
  if (/^Toute la période/.test(t)) return volJoursFestival_().map(function (d) { return d.slice(8, 10) + '/' + d.slice(5, 7); });
  return t.split(',').map(function (x) { return x.trim(); }).filter(function (x) { return /^\d{2}\/\d{2}$/.test(x); });
}
// Pôle définitif d'un bénévole : écrit dans sa ligne de l'onglet Bénévoles. Vide = pas encore attribué.
function eqPoleDefinitif_(id, pole) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Bénévole inconnu.' };
  const nom = clean_(pole).slice(0, 120);
  const existe = eqLireOnglet_('Bénévoles').some(function (x) { return String(x.submission_id) === id; });
  if (!existe) return { ok: false, error: 'Bénévole introuvable.' };
  updateExisting_(classeur_(), 'Bénévoles', { submission_id: id, volunteer_final_team: nom });
  memoVider_();
  return { ok: true, pole_definitif: nom };
}
// v3.105 : la même liste dorée / noire marque toutes les personnes (candidatures, participants, bénévoles).
function eqMarquePers_(email, tel, prenom, nom, complet) {
  const m = eqListesBenevoles_();
  return eqMarqueBenevole_(email, m.doree, m.noire, { tel: tel, prenom: prenom, nom: nom, nomComplet: complet });
}
function eqListeBenevoles_() { return cacheLire_('benevoles', 30, eqListeBenevolesBrut_); }
function eqListeBenevolesBrut_() {
  const parId = {};
  const marques = eqListesBenevoles_();
  eqSuiviLignes_().forEach(function (l) { parId[String(l.id)] = l; });
  const enAttente = {};
  emailsEnAttente_().forEach(function (m) { enAttente[m.id] = true; });
  const contrats = contratsBenevolesIndex_();
  const items = eqLireOnglet_('Bénévoles').map(function (o) {
    const id = String(o.submission_id);
    const s = parId[id] || null;
    const motivation = String(o.volunteer_motivation || '');
    return {
      id: id, nom: String(o.name || ''), email: String(o.email || ''), telephone: telFr_(o.phone), date: eqDate_(o.timestamp), _t: eqDateTri_(o.timestamp),
      equipes: [o.volunteer_team_1, o.volunteer_team_2].map(function (t) { return String(t || ''); }).filter(Boolean),
      motivation: motivation.length > 160 ? motivation.slice(0, 160) + '...' : motivation,
      dossier: String(o.drive_folder || ''), fiche: String(o.document_url || ''),
      selection: s ? (s['Sélection'] || '') : '', alerte: s ? String(s['Alerte'] || '') : '', email_a_envoyer: !!enAttente[id], sans_suivi: !s, contrat_signe: !!contrats[id],
      marque: eqMarqueBenevole_(o.email, marques.doree, marques.noire, { tel: o.phone, prenom: o.first_name, nom: o.last_name, nomComplet: o.name }),
      choix1: String(o.volunteer_team_1 || ''), choix2: String(o.volunteer_team_2 || ''), pole_definitif: String(o.volunteer_final_team || ''),
      jours: eqJoursDispo_(o.volunteer_dates), dispo: String(o.volunteer_dates || ''),
      deja_mantra: /^Oui, (en tant que bénévole|les deux)/.test(String(o.volunteer_mantra_past || '')), autres_festivals: /^Oui/.test(String(o.volunteer_other_festivals || '')),
      langues: String(o.volunteer_languages || ''), hebergement: String(o.volunteer_lodging || ''), genre_declare: String(o.volunteer_gender || '')
    };
  });
  items.sort(function (a, b) { return b._t - a._t; });
  items.forEach(function (i) { delete i._t; });
  return { ok: true, items: items };
}

function eqDetailBenevole_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Bénévole inconnu.' };
  const o = eqLireOnglet_('Bénévoles').filter(function (x) { return String(x.submission_id) === id; })[0];
  if (!o) return { ok: false, error: 'Bénévole introuvable.' };
  const s = trouverSuivi_(id);
  const detail = {
    genre: 'benevole', id: id, projet: String(o.name || ''), prenom: String(o.first_name || ''), nom: String(o.last_name || ''),
    email: String(o.email || ''), telephone: telFr_(o.phone), date: eqDate_(o.timestamp),
    marque: (function () { const m = eqListesBenevoles_(); return eqMarqueBenevole_(o.email, m.doree, m.noire, { tel: o.phone, prenom: o.first_name, nom: o.last_name, nomComplet: o.name }); })(),
    equipes: [o.volunteer_team_1, o.volunteer_team_2].map(function (t) { return String(t || ''); }).filter(Boolean),
    motivation: String(o.volunteer_motivation || ''), dossier: String(o.drive_folder || ''), fiche: String(o.document_url || ''), fiche_pdf: lienPdfFiche_(o.document_url, o.drive_folder),
    pole_definitif: String(o.volunteer_final_team || ''),
    infos: [['Si pôles complets', o.volunteer_fallback], ['Disponibilités', o.volunteer_dates], ['Hébergement', o.volunteer_lodging], ['Genre', o.volunteer_gender], ['Langues', o.volunteer_languages],
      ['Premiers secours', o.volunteer_first_aid], ['A déjà participé au Mantra Joie', [o.volunteer_mantra_past, o.volunteer_mantra_detail].filter(Boolean).join(' : ')],
      ['Autres festivals', o.volunteer_other_festivals], ['Permis B', o.volunteer_license], ['Véhicule personnel', o.volunteer_vehicle]
    ].filter(function (x) { return String(x[1] || '').trim() !== ''; }).map(function (x) { return [x[0], String(x[1])]; }),
    suivi_id: s ? id : '', statuts: eqStatuts_(s), email_pret: s ? eqEmailPret_(id) : null, emails: s ? eqHistorique_(id) : [],
    contrat_requis: !!s && selectionAcceptee_(s['Sélection']), contrat_joint: s ? eqContratPersonne_(id) : null, contrat_obligatoire: contratObligatoire_(), contrat_signe: (function () { const c = contratBenevoleRecu_(id); return c ? { date: c.date, url: c.url } : null; })()
  };
  return { ok: true, detail: detail, listes: SUIVI_LISTES, mode: eqConfig_().mode };
}

// Chiffres de l'accueil (comptés sans tout relire : rapide).
function eqStats_() {
  const classeur = classeur_();
  const compter = function (tab) { const f = classeur.getSheetByName(tab); return f && f.getLastRow() > 1 ? f.getLastRow() - 1 : 0; };
  let participants = 0;
  eqOngletsParticipants_().forEach(function (tab) { participants += compter(tab); });
  const parPole = {};
  Object.keys(TABS).forEach(function (categorie) { if (categorie !== 'Bénévole') parPole[categorie] = compter(TABS[categorie]); });
  return { ok: true, participants: participants, participants_par_pole: parPole, benevoles: compter('Bénévoles'), emails_a_envoyer: emailsEnAttente_().length };
}

// Crée à la demande la ligne Suivi d'un bénévole ou d'un participant qui n'en a pas encore (arrivé avant la mise à jour). Aucun email n'est envoyé.
function eqCreerSuivi_(genre, id, tab) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Référence inconnue.' };
  if (trouverSuivi_(id)) return { ok: true, deja: true };
  if (genre === 'benevole') {
    const b = eqLireOnglet_('Bénévoles').filter(function (o) { return String(o.submission_id) === id; })[0];
    if (!b) return { ok: false, error: 'Bénévole introuvable.' };
    ajouterSuivi_({ id: id, pole: POLE_BENEVOLE, projet: b.name, formule: 'Individuel', prenom: b.first_name, nom: b.last_name, email: b.email, notes: b.drive_folder }, false);
    return { ok: true };
  }
  if (genre === 'participant' && eqOngletsParticipants_().indexOf(tab) >= 0) {
    const o = eqLireOnglet_(tab).filter(function (x) { return String(x.submission_id) === id; })[0];
    if (!o) return { ok: false, error: 'Participant introuvable.' };
    ajouterSuiviParticipant_({ id: id, categorie: String(o.category || ''), projet: o.name, prenom: o.first_name, nom: o.last_name, email: o.email, dossier: o.drive_folder }, false);
    return { ok: true };
  }
  return { ok: false, error: 'Type inconnu.' };
}


// =====================================================================
// 12. UTILISATION DU PORTAIL ET STATISTIQUES
// Un seul mot de passe pour toute l'équipe : on compte les connexions et le temps d'utilisation, pas les personnes.
// =====================================================================
const EQ_TAB_ACTIVITE = 'Activité Portail';
const EQ_ACTIVITE_ENTETES = ['Début', 'Dernière activité', 'Temps actif (min)', 'Session'];
const EQ_PAUSE_MAX_MS = 30 * 60 * 1000;      // une pause plus longue n'est pas comptée comme du temps d'utilisation
const EQ_ECRITURE_MS = 5 * 60 * 1000;        // la feuille est mise à jour au plus toutes les 5 minutes par session

function eqFeuilleActivite_() {
  const classeur = classeur_();
  let feuille = classeur.getSheetByName(EQ_TAB_ACTIVITE);
  if (!feuille) {
    feuille = classeur.insertSheet(EQ_TAB_ACTIVITE);
    feuille.getRange(1, 1, 1, EQ_ACTIVITE_ENTETES.length).setValues([EQ_ACTIVITE_ENTETES]);
    feuille.getRange(1, 1, 1, EQ_ACTIVITE_ENTETES.length).setFontWeight('bold');
    feuille.setFrozenRows(1);
  }
  return feuille;
}

function eqJournaliserConnexion_(jeton) {
  try {
    const feuille = eqFeuilleActivite_();
    const maintenant = Date.now();
    feuille.appendRow([new Date(maintenant), new Date(maintenant), 0, String(jeton).substring(0, 8)]);
    const etat = { ligne: feuille.getLastRow(), derniere: maintenant, actif: 0, ecrit: maintenant };
    CacheService.getScriptCache().put('eq_act_' + jeton, JSON.stringify(etat), EQ_SESSION_SECONDES);
  } catch (err) { Logger.log('Journal de connexion : ' + err.message); }
}

// Appelée à chaque action de l'équipe : fait avancer le temps actif de la session, et met la feuille à jour de temps en temps.
function eqToucherSession_(jeton) {
  try {
    const cache = CacheService.getScriptCache();
    const brut = cache.get('eq_act_' + jeton);
    if (!brut) return;
    const etat = JSON.parse(brut);
    const maintenant = Date.now();
    etat.actif += Math.min(Math.max(maintenant - etat.derniere, 0), EQ_PAUSE_MAX_MS);
    etat.derniere = maintenant;
    if (maintenant - etat.ecrit >= EQ_ECRITURE_MS) {
      eqFeuilleActivite_().getRange(etat.ligne, 2, 1, 2).setValues([[new Date(maintenant), Math.round(etat.actif / 60000)]]);
      etat.ecrit = maintenant;
    }
    cache.put('eq_act_' + jeton, JSON.stringify(etat), EQ_SESSION_SECONDES);
  } catch (err) { Logger.log('Suivi de session : ' + err.message); }
}

function eqJourParis_(valeur) {
  const d = valeur instanceof Date ? valeur : new Date(valeur);
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, 'Europe/Paris', 'yyyy-MM-dd');
}
function eqDerniersJours_(nombre) {
  const jours = [];
  const base = Date.now();
  for (let i = nombre - 1; i >= 0; i--) jours.push(eqJourParis_(new Date(base - i * 86400000)));
  return jours;
}
function eqCompterParJour_(dates, jours) {
  const compte = {};
  dates.forEach(function (d) { const j = eqJourParis_(d); if (j) compte[j] = (compte[j] || 0) + 1; });
  return jours.map(function (j) { return { jour: j, n: compte[j] || 0 }; });
}
function eqIncrementer_(objet, cle, pas) { if (cle === undefined || cle === null || String(cle).trim() === '') return; objet[cle] = (objet[cle] || 0) + (pas || 1); }

// Chiffres de la page Statistiques. Mis en mémoire 5 minutes (le bouton Actualiser force le recalcul).
function eqStatsDetail_(frais) {
  const cache = CacheService.getScriptCache();
  if (!frais) { const brut = cache.get(cleProp_('eq_stats_detail')); if (brut) { try { return JSON.parse(brut); } catch (err) { /* recalcul */ } } }
  const classeur = classeur_();
  const jours = eqDerniersJours_(30);
  const suiviParId = {};
  eqSuiviLignes_().forEach(function (l) { suiviParId[String(l.id)] = l; });
  const estDemo = function (id) { return String(id).indexOf('demo-') === 0; };
  let demo = 0; Object.keys(suiviParId).forEach(function (id) { if (estDemo(id)) demo++; });

  // ---- candidatures ----
  const cand = { total: 0, par_pole: {}, par_statut: {}, par_jour: [] };
  const feuilleC = classeur.getSheetByName(P_TABS.CANDIDATURES);
  const datesC = [];
  if (feuilleC && feuilleC.getLastRow() > 1) {
    const iDate = CANDIDATURES_HEADERS.indexOf('Date'), iId = CANDIDATURES_HEADERS.indexOf('id'), iPole = CANDIDATURES_HEADERS.indexOf('Pôle');
    feuilleC.getRange(2, 1, feuilleC.getLastRow() - 1, CANDIDATURES_HEADERS.length).getValues().forEach(function (l) {
      if (!l[iId]) return;
      cand.total++; datesC.push(l[iDate]);
      eqIncrementer_(cand.par_pole, l[iPole]);
      const s = suiviParId[String(l[iId])];
      eqIncrementer_(cand.par_statut, s && s['Sélection'] ? s['Sélection'] : 'À étudier');
    });
  }
  cand.par_jour = eqCompterParJour_(datesC, jours);

  // ---- participants (dossiers finaux) ----
  const part = { total: 0, par_pole: {}, contrats: 0, preuves: 0, dossier_final: {}, paiement: {}, confirmation: {} };
  Object.keys(TABS).forEach(function (categorie) {
    if (categorie === 'Bénévole') return;
    eqLireOnglet_(TABS[categorie]).forEach(function (o) {
      if (!o.submission_id) return;
      part.total++; eqIncrementer_(part.par_pole, categorie);
      if (String(o.contract_file || '').trim()) part.contrats++;
      if (String(o.payment_proof || '').trim()) part.preuves++;
      const s = suiviParId[String(o.submission_id)];
      if (s) { eqIncrementer_(part.dossier_final, s['Dossier final']); eqIncrementer_(part.paiement, s['Paiement']); eqIncrementer_(part.confirmation, s['Confirmation']); }
    });
  });

  // ---- bénévoles ----
  const ben = { total: 0, par_equipe: {}, par_statut: {} };
  eqLireOnglet_('Bénévoles').forEach(function (o) {
    if (!o.submission_id) return;
    ben.total++; eqIncrementer_(ben.par_equipe, o.volunteer_team_1); if (o.volunteer_team_2 && o.volunteer_team_2 !== o.volunteer_team_1) eqIncrementer_(ben.par_equipe, o.volunteer_team_2);
    const s = suiviParId[String(o.submission_id)];
    eqIncrementer_(ben.par_statut, s && s['Sélection'] ? s['Sélection'] : 'À étudier');
  });

  // ---- emails ----
  const mails = { envoyes: 0, envoyes_reel: 0, envoyes_test: 0, erreurs: 0, a_envoyer: 0, par_type: {}, par_jour: [], quota_restant: null };
  const feuilleJ = classeur.getSheetByName(P_TABS.JOURNAL);
  const datesEnvoi = [];
  if (feuilleJ && feuilleJ.getLastRow() > 1) {
    journalAssurerColonnes_(feuilleJ);
    feuilleJ.getRange(2, 1, feuilleJ.getLastRow() - 1, JOURNAL_HEADERS.length).getValues().forEach(function (l) {
      if (!l[1]) return;
      const statut = String(l[6]);
      if (statut === 'Envoyé') { mails.envoyes++; if (String(l[5]) === 'REEL') mails.envoyes_reel++; else mails.envoyes_test++; datesEnvoi.push(l[0]); eqIncrementer_(mails.par_type, l[4]); }
      else if (statut === 'Erreur') mails.erreurs++;
      else if (statut === 'À envoyer') mails.a_envoyer++;
    });
  }
  mails.par_jour = eqCompterParJour_(datesEnvoi, jours);
  try { mails.quota_restant = MailApp.getRemainingDailyQuota(); } catch (err) { mails.quota_restant = null; }

  // ---- utilisation du Portail ----
  const portail = { connexions: 0, connexions_7j: 0, heures_actives: 0, derniere_connexion: '', par_jour: [] };
  const feuilleA = classeur.getSheetByName(EQ_TAB_ACTIVITE);
  if (feuilleA && feuilleA.getLastRow() > 1) {
    const lignes = feuilleA.getRange(2, 1, feuilleA.getLastRow() - 1, EQ_ACTIVITE_ENTETES.length).getValues().filter(function (l) { return l[0]; });
    const sept = jours.slice(-7);
    let minutes = 0, derniere = 0;
    lignes.forEach(function (l) {
      portail.connexions++;
      if (sept.indexOf(eqJourParis_(l[0])) >= 0) portail.connexions_7j++;
      minutes += Number(l[2]) || 0;
      const t = new Date(l[0]).getTime(); if (t > derniere) derniere = t;
    });
    portail.heures_actives = Math.round(minutes / 6) / 10;
    portail.derniere_connexion = derniere ? Utilities.formatDate(new Date(derniere), 'Europe/Paris', 'dd/MM/yyyy HH:mm') : '';
    portail.par_jour = eqCompterParJour_(lignes.map(function (l) { return l[0]; }), jours);
  } else portail.par_jour = eqCompterParJour_([], jours);

  const resultat = { ok: true, calcule: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), demo: demo, candidatures: cand, participants: part, benevoles: ben, emails: mails, portail: portail };
  try { cache.put(cleProp_('eq_stats_detail'), JSON.stringify(resultat), 300); } catch (err) { /* trop gros pour la mémoire : pas grave */ }
  return resultat;
}


// =====================================================================
// RÉGLAGES DANS LE PORTAIL (toute l'équipe) ET ADMINISTRATION (Holly seule, mot de passe à part)
// Chaque changement est écrit dans l'onglet « Journal réglages » (jamais la valeur d'un mot de passe).
// =====================================================================
const EQ_ADMIN_SESSION_SECONDES = 1800;   // 30 minutes
const EQ_TEXTES_ORDRE = ['recue', 'acceptee', 'attente', 'refusee', 'final_recu', 'confirmee', 'benevole_recue', 'benevole_acceptee', 'benevole_attente', 'benevole_refusee', 'benevole_contrat', 'benevole_planning'];
const EQ_LIBELLES_TEXTES = {
  recue: 'Candidature reçue (automatique)', acceptee: 'Candidature acceptée', attente: "Liste d'attente", refusee: 'Candidature refusée',
  final_recu: 'Dossier final bien reçu (automatique)', confirmee: 'Participation confirmée',
  benevole_recue: 'Bénévole : bien reçu (automatique)', benevole_acceptee: 'Bénévole : accepté', benevole_attente: "Bénévole : liste d'attente", benevole_refusee: 'Bénévole : refusé', benevole_contrat: 'Bénévole : contrat à signer (avec le PDF)', benevole_planning: 'Bénévole : son planning (avec l\'agenda)'
};
const EQ_REGLAGES_EQUIPE = {
  candidatures_ouvertes: 'oui_non', formulaire_final_ouvert: 'oui_non', benevoles_ouverts: 'oui_non',
  message_ferme_candidatures: 'message', message_ferme_formulaire_final: 'message', message_ferme_benevoles: 'message',
  date_reponses: 'court', date_limite_dossier: 'court', modification_invite_limite: 'court', modification_invite_limite_artiste: 'court', modification_invite_limite_atelier: 'court',
  lien_faq: 'lien', lien_infos_pratiques: 'lien', lien_whatsapp: 'lien', lien_whatsapp_benevoles: 'lien', lien_formulaire_final: 'lien',
  contrat_obligatoire: 'oui_non', code_partage_actif: 'oui_non', email_benevoles: 'email', recap_actif: 'oui_non',
  liste_doree: 'listepersonnes', liste_noire: 'listepersonnes', hebergement_artistes: 'listechoix', emails_de_test: 'listemails', iban_obligatoire: 'oui_non', lien_dossier_images: 'lien',
  candidatures_debut: 'date_vide', candidatures_fin: 'date_vide', formulaire_final_debut: 'date_vide', formulaire_final_fin: 'date_vide', benevoles_debut: 'date_vide', benevoles_fin: 'date_vide'
};
const EQ_REGLAGES_ADMIN = { mode_envoi: 'mode', email_test: 'email', nom_expediteur: 'nom', mot_de_passe_equipe: 'motdepasse', edition: 'nom', logo_portail: 'image', image_accueil: 'image' };
const EQ_CHAMPS_POLE = {
  ouvert: ['Ouvert', 'oui_non'], message_ferme: ['Message si fermé', 'message'], description: ['Description courte', 'description'],
  payant: ['Payant', 'oui_non_vide'], montant: ['Montant', 'court'], montant_duo: ['Montant duo', 'court'], lien: ['Lien HelloAsso', 'lien'], a_preparer: ['À préparer', 'long'],
  referent: ['Référent', 'nom_vide'], email_referent: ['Email référent', 'email'], conditions: ['Conditions (texte complet)', 'long'],
  montant2: ['Montant (option 2)', 'court'], lien2: ['Lien HelloAsso (option 2)', 'lien'], ouverture: ['Ouverture', 'date_vide'], fermeture: ['Fermeture', 'date_vide'], afficher_contact: ['Afficher le contact', 'oui_non_vide'], whatsapp: ['Lien WhatsApp', 'lien']
};

// Vérifie une valeur selon son type. Retourne { ok: true, valeur } ou { ok: false, error }.
function eqValiderValeur_(type, brut) {
  let v = String(brut == null ? '' : brut).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  const non = function (msg) { return { ok: false, error: msg }; };
  if (type === 'date_vide') {
    if (v === '') return { ok: true, valeur: '' };
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
    return d && d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? { ok: true, valeur: v } : non('Choisis une date (jour, mois, année) ou laisse vide.');
  }
  if (type === 'oui_non') { v = v.toUpperCase(); return v === 'OUI' || v === 'NON' ? { ok: true, valeur: v } : non('Choisis OUI ou NON.'); }
  if (type === 'oui_non_vide') { v = v.toUpperCase(); return v === 'OUI' || v === 'NON' || v === '' ? { ok: true, valeur: v } : non('Choisis OUI, NON ou rien.'); }
  if (type === 'mode') { v = v.toUpperCase(); return v === 'TEST' || v === 'REEL' ? { ok: true, valeur: v } : non('Choisis TEST ou REEL.'); }
  if (type === 'message') return v.length <= 400 ? { ok: true, valeur: v } : non('Le message est trop long (400 caractères au maximum).');
  if (type === 'description') return v.length <= 120 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('La ligne courte est trop longue (120 caractères au maximum, sur une seule ligne).');
  if (type === 'court') return v.length <= 80 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('Ce champ est trop long (80 caractères au maximum, sur une seule ligne).');
  if (type === 'long') return v.length <= 6000 ? { ok: true, valeur: v } : non('Le texte est trop long (6 000 caractères au maximum).');
  if (type === 'lien' && /script\.google\.com\/macros/i.test(v)) return non("C'est l'adresse du script, pas celle d'une page : elle n'ouvre rien. Mets l'adresse de la page (formulaire, paiement...).");
  if (type === 'lien') return v === '' || (/^https:\/\/[^\s"'<>]+$/i.test(v) && v.length <= 400) ? { ok: true, valeur: v } : non('Le lien doit commencer par https:// et ne pas contenir d\'espace.');
  if (type === 'email') return v === '' || (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 120) ? { ok: true, valeur: v } : non('Cette adresse email semble incorrecte.');
  if (type === 'nom') return v.length >= 1 && v.length <= 80 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('Écris un nom de 80 caractères au maximum, sur une seule ligne.');
  if (type === 'listemails') {
    const vus = {}, liste = [];
    const lignes = v.split('\n');
    for (let i = 0; i < lignes.length; i++) {
      const adr = lignes[i].trim().toLowerCase();
      if (!adr) continue;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adr) || adr.length > 120) return non('Cette ligne n\'est pas une adresse email : ' + lignes[i].trim().slice(0, 60));
      if (!vus[adr]) { vus[adr] = true; liste.push(adr); }
    }
    if (liste.length > 400) return non('Une liste ne peut pas dépasser 400 adresses.');
    return { ok: true, valeur: liste.join('\n') };
  }
  if (type === 'listechoix') {
    const vus = {}, liste = [];
    const lignes = v.split('\n');
    for (let i = 0; i < lignes.length; i++) {
      const l = lignes[i].trim();
      if (!l) continue;
      if (l.length > 150) return non('Ce choix est trop long (150 caractères au maximum) : ' + l.slice(0, 60));
      const cle = l.toLowerCase();
      if (!vus[cle]) { vus[cle] = true; liste.push(l); }
    }
    if (liste.length > 10) return non('Dix choix au maximum.');
    return { ok: true, valeur: liste.join('\n') };   // liste vide permise : la question est cachée
  }
  if (type === 'listepersonnes') {
    const vus = {}, liste = [];
    const lignes = v.split('\n');
    for (let i = 0; i < lignes.length; i++) {
      const l = lignes[i].trim();
      if (!l) continue;
      if (l.length > 120) return non('Cette ligne est trop longue : ' + l.slice(0, 60));
      if (!eqCleListe_(l)) return non('Cette ligne n\'est ni un email, ni un téléphone, ni un nom (prénom et nom) : ' + l.slice(0, 60));
      const cle = l.toLowerCase();
      if (!vus[cle]) { vus[cle] = true; liste.push(l); }
    }
    if (liste.length > 600) return non('Une liste ne peut pas dépasser 600 lignes.');
    return { ok: true, valeur: liste.join('\n') };
  }
  if (type === 'nom_vide') return v.length <= 80 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('Ce nom est trop long (80 caractères au maximum, sur une seule ligne).');
  // Vide : permis seulement quand des comptes existent (le mot de passe commun est alors désactivé).
  if (type === 'motdepasse' && v === '' && eqComptesLire_().length > 0) return { ok: true, valeur: '' };
  if (type === 'motdepasse') return v.length >= 8 && v.length <= 100 && v.indexOf('\n') < 0 ? { ok: true, valeur: v } : non('Le mot de passe doit faire 8 caractères au moins.');
  if (type === 'image') return v === '' || eqImageSure_(v) ? { ok: true, valeur: v } : non('Écris une adresse https:// ou un nom de fichier image (png, jpg, webp, svg).');
  return non('Réglage inconnu.');
}

function eqJournalReglage_(qui, cle, avant, apres) {
  if (qui === 'Équipe' && EQ_AUTEUR) qui = EQ_AUTEUR;   // le nom du compte connecté, pas « Équipe » pour tout le monde
  try {
    const classeur = classeur_();
    const feuille = creerOnglet_(classeur, 'Journal réglages', ['Date', 'Qui', 'Réglage', 'Avant', 'Après'], []);
    const masque = /mot_de_passe/.test(cle);
    const coupe = function (x) { return String(x == null ? '' : x).slice(0, 200); };
    feuille.appendRow([Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm'), qui, cle, masque ? '(masqué)' : coupe(avant), masque ? 'modifié' : coupe(apres)]);
  } catch (err) { /* le journal ne doit jamais bloquer un réglage */ }
}

// Écrit une ligne de l'onglet Réglages (la crée si elle manque). Les valeurs sont posées comme du texte : jamais interprétées comme une formule.
function eqEcrireReglage_(cle, valeur) {
  const classeur = classeur_();
  const feuille = classeur.getSheetByName(P_TABS.REGLAGES);
  if (!feuille) throw new Error("L'onglet Réglages est introuvable.");
  const n = feuille.getLastRow();
  const cles = n >= 2 ? feuille.getRange(2, 1, n - 1, 1).getValues().map(function (l) { return String(l[0]).trim(); }) : [];
  let rang = cles.indexOf(cle);
  let avant = '';
  if (rang < 0) { feuille.appendRow([cle, '', '']); rang = feuille.getLastRow() - 2; }
  const cellule = feuille.getRange(rang + 2, 2);
  avant = String(cellule.getValue() == null ? '' : cellule.getValue());
  cellule.setNumberFormat('@').setValue(valeur);
  invaliderConfig_();
  return avant;
}

function eqFermetures_(r) {
  const f = [];
  const ferme = function (cle) { return String(r[cle] || 'OUI').trim().toUpperCase() === 'NON'; };
  if (ferme('candidatures_ouvertes')) f.push('Candidatures');
  if (ferme('formulaire_final_ouvert')) f.push('Dossier final');
  if (ferme('benevoles_ouverts')) f.push('Bénévoles');
  const tous = lirePolesTous_();
  CATEGORIES.forEach(function (nom) { const p = tous[normaliserNom_(nom)]; if (p && !poleOuvert_(p)) f.push('Pôle ' + nom); });
  return f;
}

function eqAssurerColonnesPoles_(feuille) {
  const largeur = Math.max(feuille.getLastColumn(), 1);
  const entetes = feuille.getRange(1, 1, 1, largeur).getValues()[0].map(function (v) { return String(v).trim(); });
  POLES_HEADERS.forEach(function (titre) {
    if (entetes.indexOf(titre) < 0) {
      const col = feuille.getLastColumn() + 1;
      feuille.getRange(1, col).setValue(titre).setFontWeight('bold').setBackground('#5044d0').setFontColor('#ffffff');
      entetes.push(titre);
    }
  });
  return feuille.getRange(1, 1, 1, feuille.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); });
}

function eqReglagesLire_() {
  const r = lireReglages_();
  const non = function (cle) { return String(r[cle] || 'OUI').trim().toUpperCase() !== 'NON'; };
  const tous = lirePolesTous_();
  const poles = CATEGORIES.map(function (nom) {
    const p = tous[normaliserNom_(nom)] || {};
    return { nom: nom, ouvert: poleOuvert_(p), raison_date: eqRaisonPole_(p), message_ferme: String(p.message_ferme || ''), description: String(p.description || ''), description_defaut: POLE_DESCRIPTION_DEFAUT[nom] || '',
      payant: String(p.payant || '').trim().toUpperCase(), montant: String(p.montant == null ? '' : p.montant), montant_duo: String(p.montant_duo == null ? '' : p.montant_duo),
      lien: String(p.lien || ''), referent: String(p.referent || ''), email_referent: String(p.email_referent || ''), conditions: String(p.conditions || ''),
      montant2: String(p.montant2 || ''), lien2: String(p.lien2 || ''), ouverture: dateIso_(p.ouverture), fermeture: dateIso_(p.fermeture), afficher_contact: String(p.afficher_contact || ''), whatsapp: String(p.whatsapp || ''),
      a_preparer: String(p.a_preparer || ''), a_preparer_defaut: listeAPreparerDefaut_(nom, String(p.payant || '').trim().toUpperCase() === 'OUI'),
      textes: eqTextesDuPole_(nom) };
  });
  const textes = lireTextes_();
  const defauts = {};
  TEXTES_DEFAUT.forEach(function (l) { defauts[l[0]] = { objet: l[1], corps: l[2] }; });
  return {
    ok: true,
    ouvertures: { candidatures: non('candidatures_ouvertes'), formulaire_final: non('formulaire_final_ouvert'), benevoles: non('benevoles_ouverts') },
    ouvertures_raisons: eqRaisonsGlobales_(),
    messages: { candidatures: String(r.message_ferme_candidatures || ''), formulaire_final: String(r.message_ferme_formulaire_final || ''), benevoles: String(r.message_ferme_benevoles || '') },
    messages_defaut: MESSAGES_FERME_DEFAUT, message_pole_defaut: MESSAGE_POLE_FERME_DEFAUT,
    dates: { date_reponses: String(r.date_reponses || ''), date_limite_dossier: String(r.date_limite_dossier || ''), modification_invite_limite: String(r.modification_invite_limite || ''), modification_invite_limite_artiste: String(r.modification_invite_limite_artiste || ''), modification_invite_limite_atelier: String(r.modification_invite_limite_atelier || ''),
      candidatures_debut: dateIso_(r.candidatures_debut), candidatures_fin: dateIso_(r.candidatures_fin), formulaire_final_debut: dateIso_(r.formulaire_final_debut), formulaire_final_fin: dateIso_(r.formulaire_final_fin), benevoles_debut: dateIso_(r.benevoles_debut), benevoles_fin: dateIso_(r.benevoles_fin) },
    liens: { lien_faq: String(r.lien_faq || ''), lien_infos_pratiques: String(r.lien_infos_pratiques || ''), lien_whatsapp: String(r.lien_whatsapp || ''), lien_whatsapp_benevoles: String(r.lien_whatsapp_benevoles || ''), lien_formulaire_final: String(r.lien_formulaire_final || ''), lien_dossier_images: String(r.lien_dossier_images || '') },
    listes: { doree: String(r.liste_doree || ''), noire: String(r.liste_noire || ''), test: String(r.emails_de_test || ''), hebergement: r.hebergement_artistes === undefined ? HEBERGEMENT_ARTISTES_DEFAUT : String(r.hebergement_artistes) },
    contrat: { obligatoire: non('contrat_obligatoire') },
    dossier_final: { code_partage: non('code_partage_actif') },
    emails: { email_benevoles: String(r.email_benevoles || ''), recap_actif: non('recap_actif') },
    poles: poles,
    textes: EQ_TEXTES_ORDRE.map(function (cle) {
      const t = textes[cle] || defauts[cle] || { objet: '', corps: '' };
      return { cle: cle, libelle: EQ_LIBELLES_TEXTES[cle], objet: String(t.objet), corps: String(t.corps), defaut: defauts[cle] || { objet: '', corps: '' } };
    }),
    donnees: { texte: String(r.texte_donnees || ''), defaut: DONNEES_DEFAUT },
    mots: eqMotsConnus_(),
    admin_defini: eqAdminDefini_()
  };
}

// Les mots entre accolades que les emails savent remplir tout seuls.
// Les 6 emails d'un pôle : son texte à lui s'il en a un, sinon le texte commun (marqué « personnalisé » ou non).
function eqTextesDuPole_(nom) {
  const communs = lireTextes_(), propres = lireTextesPole_();
  const defauts = {};
  TEXTES_DEFAUT.forEach(function (l) { defauts[l[0]] = { objet: l[1], corps: l[2] }; });
  return EQ_TEXTES_ORDRE.slice(0, 6).map(function (cle) {
    const commun = communs[cle] || defauts[cle] || { objet: '', corps: '' };
    const propre = propres[nom + '|' + cle];
    const t = propre || commun;
    return { cle: cle, libelle: EQ_LIBELLES_TEXTES[cle], objet: String(t.objet), corps: String(t.corps), personnalise: !!propre, commun: { objet: String(commun.objet), corps: String(commun.corps) } };
  });
}

function eqMotsConnus_() {
  const mots = {};
  Object.keys(EMPLACEMENT_CHAMP).forEach(function (k) { mots[k] = true; });
  TEXTES_DEFAUT.forEach(function (l) { String(l[1] + ' ' + l[2]).replace(/\{([a-z_0-9]+)\}/g, function (m, k) { mots[k] = true; return m; }); });
  return Object.keys(mots).sort();
}

function eqReglagesEcrire_(valeurs) {
  if (!valeurs || typeof valeurs !== 'object') return { ok: false, error: 'Rien à enregistrer.' };
  const cles = Object.keys(valeurs);
  if (!cles.length || cles.length > 20) return { ok: false, error: 'Rien à enregistrer.' };
  const prets = [];
  for (let i = 0; i < cles.length; i++) {
    const type = EQ_REGLAGES_EQUIPE[cles[i]];
    if (!type) return { ok: false, error: 'Ce réglage ne peut pas être changé ici.' };
    const v = eqValiderValeur_(type, valeurs[cles[i]]);
    if (!v.ok) return { ok: false, error: v.error, cle: cles[i] };
    prets.push([cles[i], v.valeur]);
  }
  prets.forEach(function (p) {
    const avant = eqEcrireReglage_(p[0], p[1]);
    if (String(avant) !== String(p[1])) eqJournalReglage_('Équipe', p[0], avant, p[1]);
  });
  return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true });
}

function eqEcrirePole_(nom, champs) {
  if (CATEGORIES.indexOf(nom) < 0) return { ok: false, error: 'Pôle inconnu.' };
  if (!champs || typeof champs !== 'object') return { ok: false, error: 'Rien à enregistrer.' };
  const cles = Object.keys(champs);
  if (!cles.length) return { ok: false, error: 'Rien à enregistrer.' };
  const prets = [];
  let avertissement = '';
  for (let i = 0; i < cles.length; i++) {
    const def = EQ_CHAMPS_POLE[cles[i]];
    if (!def) return { ok: false, error: 'Ce champ ne peut pas être changé ici.' };
    const v = eqValiderValeur_(def[1], champs[cles[i]]);
    if (!v.ok) return { ok: false, error: v.error, cle: cles[i] };
    if (cles[i] === 'lien' && lienRaccourci_(v.valeur)) avertissement = 'Ce lien est raccourci (tinyurl, bit.ly…). Les liens raccourcis finissent souvent en spam : remplace-le par le lien complet de la page de paiement.';
    prets.push([cles[i], def[0], v.valeur]);
  }
  const classeur = classeur_();
  const feuille = classeur.getSheetByName(P_TABS.POLES);
  if (!feuille) return { ok: false, error: "L'onglet Pôles est introuvable." };
  const entetes = eqAssurerColonnesPoles_(feuille);
  const n = feuille.getLastRow();
  const noms = n >= 2 ? feuille.getRange(2, 1, n - 1, 1).getValues().map(function (l) { return normaliserNom_(l[0]); }) : [];
  let rang = noms.indexOf(normaliserNom_(nom));
  if (rang < 0) { feuille.appendRow([nom]); rang = feuille.getLastRow() - 2; }
  prets.forEach(function (p) {
    const cellule = feuille.getRange(rang + 2, entetes.indexOf(p[1]) + 1);
    const avant = String(cellule.getValue() == null ? '' : cellule.getValue());
    cellule.setNumberFormat('@').setValue(p[2]);
    if (avant !== p[2]) eqJournalReglage_('Équipe', 'Pôle ' + nom + ' > ' + p[1], avant, p[2]);
  });
  invaliderConfig_();
  return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true, avertissement: avertissement });
}
function lienRaccourci_(v) { return /^https?:\/\/(?:www\.)?(?:tinyurl\.com|bit\.ly|t\.co|goo\.gl|ow\.ly|is\.gd|cutt\.ly|rebrand\.ly|shorturl\.at|tiny\.cc|t\.ly|urlz\.fr)\//i.test(String(v || '')); }

// Tarifs, liens, référentes et conditions validés (27 octobre) : on montre d'abord ce qui changerait, puis on applique.
function eqValeursValideesApercu_() {
  const tous = lirePolesTous_();
  const lignes = [];
  CATEGORIES.forEach(function (pole) {
    const nouveau = Object.assign({}, VALEURS_VALIDEES[pole] || {}, CONDITIONS_VALIDEES[pole] ? { conditions: CONDITIONS_VALIDEES[pole] } : {});
    const actuel = tous[normaliserNom_(pole)] || {};
    Object.keys(nouveau).forEach(function (champ) {
      const a = String(actuel[champ] == null ? '' : actuel[champ]), n = String(nouveau[champ]);
      lignes.push({ pole: pole, champ: champ, libelle: EQ_CHAMPS_POLE[champ][0], actuel: a, nouveau: n, change: a !== n });
    });
  });
  CATEGORIES.forEach(function (pole) {
    const actuel = tous[normaliserNom_(pole)] || {};
    ['lien', 'lien2'].forEach(function (champ) {
      const deja = lignes.some(function (l) { return l.pole === pole && l.champ === champ; });
      if (!deja && /script\.google\.com/i.test(String(actuel[champ] || ''))) lignes.push({ pole: pole, champ: champ, libelle: EQ_CHAMPS_POLE[champ][0], actuel: String(actuel[champ]), nouveau: '', change: true });
    });
  });
  return { ok: true, lignes: lignes, nb_changements: lignes.filter(function (l) { return l.change; }).length, version: ENGAGEMENTS_VERSION };
}
function eqValeursValideesAppliquer_() {
  const apercu = eqValeursValideesApercu_();
  const parPole = {};
  apercu.lignes.filter(function (l) { return l.change; }).forEach(function (l) { (parPole[l.pole] = parPole[l.pole] || {})[l.champ] = l.nouveau; });
  const poles = Object.keys(parPole);
  for (let i = 0; i < poles.length; i++) {
    const r = eqEcrirePole_(poles[i], parPole[poles[i]]);
    if (!r.ok) return { ok: false, error: 'Pôle ' + poles[i] + ' : ' + (r.error || 'écriture refusée') + '. Les pôles déjà traités sont écrits.' };
  }
  eqJournalReglage_('Équipe', 'Valeurs validées appliquées', '', apercu.nb_changements + ' valeur(s) dans ' + poles.length + ' pôle(s) (version ' + ENGAGEMENTS_VERSION + ')');
  return Object.assign(eqReglagesLire_(), { ok: true, appliquees: apercu.nb_changements });
}

function eqEcrireTexte_(cle, objet, corps, remettre) {
  if (EQ_TEXTES_ORDRE.indexOf(cle) < 0) return { ok: false, error: 'Email inconnu.' };
  let sujet = String(objet == null ? '' : objet).replace(/[\r\n]+/g, ' ').trim();
  let texte = String(corps == null ? '' : corps).replace(/\r\n/g, '\n').trim();
  if (remettre) {
    const d = TEXTES_DEFAUT.filter(function (l) { return l[0] === cle; })[0];
    sujet = d[1]; texte = d[2];
  }
  if (!sujet || !texte) return { ok: false, error: "L'objet et le texte ne peuvent pas être vides." };
  if (sujet.length > 200) return { ok: false, error: "L'objet est trop long (200 caractères au maximum)." };
  if (texte.length > 8000) return { ok: false, error: 'Le texte est trop long (8 000 caractères au maximum).' };
  const connus = eqMotsConnus_();
  const inconnus = [];
  (sujet + ' ' + texte).replace(/\{([^{}\s]*)\}/g, function (m, k) { if (connus.indexOf(k) < 0 && inconnus.indexOf(m) < 0) inconnus.push(m); return m; });
  if (inconnus.length) return { ok: false, error: "Ces mots entre accolades n'existent pas : " + inconnus.join(' ') + '. Utilise les boutons sous le texte.' };
  const classeur = classeur_();
  const feuille = classeur.getSheetByName(P_TABS.TEXTES);
  if (!feuille) return { ok: false, error: "L'onglet Textes emails est introuvable." };
  const n = feuille.getLastRow();
  const cles = n >= 2 ? feuille.getRange(2, 1, n - 1, 1).getValues().map(function (l) { return String(l[0]).trim(); }) : [];
  let rang = cles.indexOf(cle);
  if (rang < 0) { feuille.appendRow([cle, '', '']); rang = feuille.getLastRow() - 2; }
  const zone = feuille.getRange(rang + 2, 2, 1, 2);
  const avant = zone.getValues()[0];
  zone.setNumberFormat('@').setValues([[sujet, texte]]);
  if (avant[0] !== sujet || avant[1] !== texte) eqJournalReglage_('Équipe', 'Email ' + cle, avant[0] + ' / ' + String(avant[1]).slice(0, 60), sujet + ' / ' + texte.slice(0, 60));
  return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true });
}

// Texte d'un email pour UN pôle seulement. « Remettre » supprime son texte propre : le pôle reprend alors le texte commun.
function eqEcrireTextePole_(pole, cle, objet, corps, remettre) {
  if (CATEGORIES.indexOf(pole) < 0) return { ok: false, error: 'Pôle inconnu.' };
  if (EQ_TEXTES_ORDRE.slice(0, 6).indexOf(cle) < 0) return { ok: false, error: 'Email inconnu.' };
  const classeur = classeur_();
  const feuille = creerOnglet_(classeur, P_TABS.TEXTES_POLE, ['Pôle', 'Clé', 'Objet', 'Texte'], []);
  const n = feuille.getLastRow();
  const lignes = n >= 2 ? feuille.getRange(2, 1, n - 1, 2).getValues() : [];
  let rang = -1;
  for (let i = 0; i < lignes.length; i++) if (String(lignes[i][0]).trim() === pole && String(lignes[i][1]).trim() === cle) { rang = i + 2; break; }
  if (remettre) {
    if (rang > 0) { feuille.deleteRow(rang); eqJournalReglage_('Équipe', 'Email ' + cle + ' (' + pole + ')', 'texte du pôle', 'texte commun'); }
    return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true });
  }
  const sujet = String(objet == null ? '' : objet).replace(/[\r\n]+/g, ' ').trim();
  const texte = String(corps == null ? '' : corps).replace(/\r\n/g, '\n').trim();
  if (!sujet || !texte) return { ok: false, error: "L'objet et le texte ne peuvent pas être vides." };
  if (sujet.length > 200) return { ok: false, error: "L'objet est trop long (200 caractères au maximum)." };
  if (texte.length > 8000) return { ok: false, error: 'Le texte est trop long (8 000 caractères au maximum).' };
  const connus = eqMotsConnus_();
  const inconnus = [];
  (sujet + ' ' + texte).replace(/\{([^{}\s]*)\}/g, function (m, k) { if (connus.indexOf(k) < 0 && inconnus.indexOf(m) < 0) inconnus.push(m); return m; });
  if (inconnus.length) return { ok: false, error: "Ces mots entre accolades n'existent pas : " + inconnus.join(' ') + '. Utilise les boutons sous le texte.' };
  if (rang > 0) feuille.getRange(rang, 1, 1, 4).setNumberFormat('@').setValues([[pole, cle, sujet, texte]]);
  else feuille.appendRow([pole, cle, sujet, texte]);
  eqJournalReglage_('Équipe', 'Email ' + cle + ' (' + pole + ')', '', sujet + ' / ' + texte.slice(0, 60));
  return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true });
}

function eqEcrireDonnees_(texte) {
  const v = String(texte == null ? '' : texte).replace(/\r\n/g, '\n').trim();
  if (v.length > 4000) return { ok: false, error: 'Le texte est trop long (4 000 caractères au maximum).' };
  const avant = eqEcrireReglage_('texte_donnees', v);
  if (avant !== v) eqJournalReglage_('Équipe', 'texte_donnees', avant.slice(0, 60), v.slice(0, 60));
  return Object.assign(eqReglagesLire_(), { ok: true, enregistre: true });
}

// ---------- Contrat personnel : un fichier PDF privé par personne, joint à son email d'acceptation ----------
// Lit un PDF reçu en base64. Retourne { octets, propre } ou { error }.
function eqLirePdf_(nom, contenu) {
  const b64 = String(contenu || '').replace(/^data:[^,]*,/, '');
  if (!b64) return { error: 'Aucun fichier reçu.' };
  if (b64.length > 14000000) return { error: 'Le fichier est trop lourd (10 Mo au maximum).' };
  let octets;
  try { octets = Utilities.base64Decode(b64); } catch (err) { return { error: 'Le fichier est illisible.' }; }
  if (octets.length > 10 * 1024 * 1024) return { error: 'Le fichier est trop lourd (10 Mo au maximum).' };
  if (octets.length < 5 || octets[0] !== 37 || octets[1] !== 80 || octets[2] !== 68 || octets[3] !== 70) return { error: 'Envoie un fichier PDF.' };
  const propre = String(nom || 'contrat').replace(/\.pdf$/i, '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'contrat';
  return { octets: octets, propre: propre };
}
function eqContratPersonne_(id) {
  const c = lireContratPersonne_(id);
  return c ? { nom: c.nom, date: c.date, url: 'https://drive.google.com/file/d/' + c.fichierId + '/view' } : null;
}
// Le contrat signé que la personne a renvoyé par le dossier final (lien du fichier), vide s'il n'est pas encore arrivé.
function eqContratSigneDe_(id) {
  const s = trouverSuivi_(id);
  if (!s) return '';
  const nomOnglet = TABS[s['Pôle']];
  if (!nomOnglet) return '';
  const f = classeur_().getSheetByName(nomOnglet);
  if (!f || f.getLastRow() < 2) return '';
  const lib = function (k) { return COLUMNS.filter(function (x) { return x.key === k; })[0].label; };
  const H = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].map(String);
  const iId = H.indexOf(lib('submission_id')), iC = H.indexOf(lib('contract_file'));
  if (iId < 0 || iC < 0) return '';
  const l = f.getRange(2, 1, f.getLastRow() - 1, H.length).getValues();
  for (let i = 0; i < l.length; i++) if (String(l[i][iId]) === String(id)) return String(l[i][iC] || '');
  return '';
}
// Ouvrir un document privé SANS compte Google : le Portail va le chercher. Seuls les fichiers liés à la fiche de cette personne sont possibles, jamais un autre fichier du Drive.
function eqFichierOuvrir_(data) {
  const id = clean_(data.id), tab = clean_(data.tab), url = clean_(data.url);
  if (!eqIdValide_(id)) return { ok: false, error: 'Référence inconnue.' };
  const idFichier = function (u) { const m = /\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(String(u || '')) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(String(u || '')); return m ? m[1] : ''; };
  let permis = [];
  if (tab) {
    const r = eqDetailParticipant_(id, tab);
    if (!r.ok) return r;
    permis = [r.detail.contrat, r.detail.preuve, r.detail.assurance, r.detail.hygiene];
  } else {
    const c = lireContratPersonne_(id);
    if (c) permis.push('https://drive.google.com/file/d/' + c.fichierId + '/view');
    permis.push(eqContratSigneDe_(id));
  }
  const voulu = idFichier(url);
  if (!voulu || permis.map(idFichier).indexOf(voulu) < 0) return { ok: false, error: "Ce fichier n'est pas lié à cette fiche." };
  let fichier;
  try { fichier = DriveApp.getFileById(voulu); } catch (err) { return { ok: false, error: "Le fichier n'est plus dans le Drive." }; }
  const blob = fichier.getBlob();
  const octets = blob.getBytes();
  if (octets.length > 8 * 1024 * 1024) return { ok: false, error: 'Fichier trop gros pour s\'ouvrir ici (8 Mo au maximum).' };
  return { ok: true, nom: fichier.getName(), mime: blob.getContentType() || 'application/octet-stream', contenu: Utilities.base64Encode(octets) };
}
// Envoyer à la personne son contrat, en pièce jointe, à tout moment (même après l'email d'acceptation).
function eqContratEnvoyer_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  const ligne = trouverSuivi_(id);
  if (!ligne) return { ok: false, error: "Cette personne n'a pas de ligne de suivi." };
  const c = lireContratPersonne_(id);
  if (!c) return { ok: false, error: "Aucun contrat n'est ajouté pour cette personne : ajoute-le d'abord." };
  let blob;
  try { blob = DriveApp.getFileById(c.fichierId).getBlob(); } catch (err) { return { ok: false, error: "Le fichier du contrat n'est plus dans le Drive." }; }
  const base = String(lireReglages_().lien_formulaire_final || '').trim();
  const benevole = ligne['Pôle'] === POLE_BENEVOLE;
  const lien = benevole ? (base ? lienContratBenevole_(id, base) : '') : ((selectionAcceptee_(ligne['Sélection']) && base) ? lienFinalPour_(id, base) : '');
  if (benevole) {   // v3.102 : l'email du contrat bénévole est un texte modifiable (Réglages, Bénévoles) ; le PDF est joint, le lien d'envoi du contrat signé est dans ce texte
    const mail = construireEmail_('benevole_contrat', ligne);
    if (mail.erreur) return { ok: false, error: mail.erreur };
    const objetB = String(mail.options.subject || '').replace(/^\[TEST pour [^\]]*\]\s*/, '');
    const rB = envoyerLibre_(ligne, objetB, mail.options.body, blob);
    return { ok: rB.statut === 'Envoyé', statut: rB.statut, detail: rB.detail, error: rB.statut === 'Envoyé' ? '' : (rB.detail || 'Envoi impossible.'), emails: eqHistorique_(id) };
  }
  const nomContrat = 'participation';
  const corps = 'Bonjour ' + (ligne['Prénom'] || '') + ',\n\nVoici ton contrat de ' + nomContrat + ', en pièce jointe. Lis-le, puis signe-le en le faisant précéder de la mention « Lu et approuvé ».\n' + (lien ? (benevole ? '\nTu pourras nous le renvoyer ici :\n[Envoyer mon contrat signé](' : '\nTu pourras le déposer dans ton dossier :\n[Ouvrir mon dossier](') + lien + ')\n' : '') + '\nÀ bientôt,\nL’équipe ' + (lireReglages_().edition || FESTIVAL);
  const r = envoyerLibre_(ligne, 'Ton contrat de ' + nomContrat, corps, blob);
  return { ok: r.statut === 'Envoyé', statut: r.statut, detail: r.detail, error: r.statut === 'Envoyé' ? '' : (r.detail || 'Envoi impossible.'), emails: eqHistorique_(id) };
}
function eqContratPersonneTeleverser_(id, nom, contenu) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  const ligne = trouverSuivi_(id);
  if (!ligne) return { ok: false, error: "Cette personne n'a pas de ligne de suivi pour recevoir un contrat." };
  const pdf = eqLirePdf_(nom, contenu);
  if (pdf.error) return { ok: false, error: pdf.error };
  const projet = String(ligne['Projet'] || '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'projet';
  const jour = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd');
  const nomFichier = 'Contrat - ' + projet + ' (' + jour + ').pdf';
  const dossier = subfolder_(racineEdition_(), 'Contrats à envoyer');
  const fichier = dossier.createFile(Utilities.newBlob(pdf.octets, 'application/pdf', nomFichier));   // privé : aucun partage
  // Une copie va aussi dans le dossier Drive de la personne (son adresse est gardée dans Notes) : tout est au même endroit.
  try {
    const m = /\/folders\/([A-Za-z0-9_-]+)/.exec(String(ligne['Notes'] || ''));
    if (m) fichier.makeCopy(nomFichier, DriveApp.getFolderById(m[1]));
  } catch (errCopie) { Logger.log('Copie du contrat dans le dossier de la personne : ' + errCopie.message); }
  const classeur = classeur_();
  const feuille = creerOnglet_(classeur, P_TABS.CONTRATS, ['id', 'Projet', 'Fichier', 'Fichier (Drive)', 'Ajouté le'], []);
  const maintenant = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const avant = lireContratPersonne_(id);
  if (avant) feuille.getRange(avant.ligne, 1, 1, 5).setNumberFormat('@').setValues([[id, projet, nomFichier, fichier.getId(), maintenant]]);
  else { feuille.appendRow([id, projet, nomFichier, fichier.getId(), maintenant]); }
  eqJournalReglage_('Équipe', 'Contrat de ' + projet, avant ? avant.nom : '', nomFichier);
  return { ok: true, contrat_joint: { nom: nomFichier, date: maintenant, url: 'https://drive.google.com/file/d/' + fichier.getId() + '/view' }, email_pret: eqEmailPret_(id) };
}
// ---------- Ajouter une personne déjà acceptée (« Invitée ») : pas de candidature, la ligne naît à « Accepté » ----------
// Les lignes de Suivi qui ont déjà cette adresse (candidatures et invitées) : une seule lecture, bien plus rapide que de construire toute la liste.
function eqDoublonsEmail_(email) {
  const f = feuilleSuivi_();
  if (f.getLastRow() < 2) return [];
  const iE = SUIVI_HEADERS.indexOf('Email'), iP = SUIVI_HEADERS.indexOf('Projet'), iO = SUIVI_HEADERS.indexOf('Pôle'), iS = SUIVI_HEADERS.indexOf('Sélection');
  return f.getRange(2, 1, f.getLastRow() - 1, SUIVI_HEADERS.length).getValues()
    .filter(function (v) { return v[0] && String(v[iE] || '').trim().toLowerCase() === email; })
    .map(function (v) { return { id: v[0], projet: v[iP], pole: v[iO], selection: v[iS] }; });
}
function eqPersonneAjouter_(data) {
  const non = function (msg) { return { ok: false, error: msg }; };
  const pole = clean_(data.pole);
  if (CATEGORIES.indexOf(pole) < 0 || pole === POLE_BENEVOLE) return non('Choisis un pôle dans la liste.');
  const prenom = clean_(data.prenom).slice(0, 80), nom = clean_(data.nom).slice(0, 80);
  const email = clean_(data.email).toLowerCase();
  const projet = (clean_(data.projet) || (prenom + ' ' + nom)).slice(0, 120).trim();
  if (!prenom || !nom) return non('Indique le prénom et le nom.');
  if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return non("L'adresse email ne semble pas valide.");
  if (email !== clean_(data.email_confirmer).toLowerCase()) return non("Les deux adresses email ne sont pas identiques : l'email d'acceptation partirait à la mauvaise personne.");
  const telephone = clean_(data.telephone).slice(0, 40);
  const duoPossible = ['Artisan', 'Bien-être', "L'Antre deux mondes"].indexOf(pole) >= 0;
  const formule = (duoPossible && clean_(data.formule) === 'Duo') ? 'Duo' : 'Individuel';
  let typeCamion = '';
  if (pole === 'Stand / Miam Miam') {
    typeCamion = clean_(data.food_type);
    if (['Food truck repas', 'Food truck desserts et glaces'].indexOf(typeCamion) < 0) return non('Choisis la catégorie du food truck : repas, ou desserts et glaces.');
  }
  const note = clean_(data.note).slice(0, 500);
  // Une même adresse déjà dans le Portail (candidature ou invitée) : on prévient, on n'ajoute qu'après confirmation.
  const existants = eqDoublonsEmail_(email);
  if (existants.length && !data.confirmer_doublon && !emailsLibres_()[email]) {
    return { ok: false, doublon: true, error: 'Cette adresse est déjà dans le Portail.', existants: existants.map(function (it) { return { id: it.id, projet: it.projet, pole: it.pole, selection: it.selection }; }) };
  }
  const id = Utilities.getUuid();
  const classeur = classeur_();
  const onglet = creerOnglet_(classeur, P_TABS.CANDIDATURES, CANDIDATURES_HEADERS, []);
  const racine = racineEdition_();
  const parent = subfolder_(subfolder_(racine, 'Candidatures'), pole.replace(/[\\\/:*?"<>|]/g, '-'));
  const dossier = parent.createFolder(folderName_(pole, projet));
  const reponses = [{ k: 'origine', label: 'Origine', value: 'Invitée (ajoutée par l’équipe)' }];
  if (typeCamion) reponses.push({ k: 'food_type', label: 'Catégorie de ton food truck', value: typeCamion });
  if (note) reponses.push({ k: 'note_equipe', label: 'Note de l’équipe', value: note });
  const texte = reponses.map(function (a) { return a.label + ' : ' + a.value; }).join('\n');
  const recu = timestamp_();
  const urlFiche = '';   // pas de document de fiche pour une invitée : aucune réponse ni photo à y mettre, et sa création était l'étape la plus lente
  onglet.appendRow([recu, id, pole, safeCell_(projet), formule, safeCell_(prenom), safeCell_(nom), safeCell_(email), safeCell_(telephone), '', dossier.getUrl(), urlFiche, safeCell_(texte), '']);
  ecrireColonnesReponses_(onglet, reponses);
  ajouterSuivi_({ id: id, pole: pole, projet: projet, formule: formule, prenom: prenom, nom: nom, email: email, notes: dossier.getUrl(), origine: 'Invitée' }, false);
  const r = eqStatut_(id, 'Sélection', 'Accepté');   // le chemin habituel prépare l'email d'acceptation
  const avertissements = [];
  if (!estOuvert_('formulaire_final_ouvert')) avertissements.push("Le dossier final est fermé : le lien de l'email mènerait à un message « fermé ».");
  eqJournalReglage_('Équipe', 'Personne ajoutée', '', pole + ' : ' + projet);
  // La ligne telle qu'elle apparaît dans la liste : la page l'ajoute tout de suite, sans recharger toute la liste.
  const item = { id: id, date: recu, pole: pole, projet: projet, formule: formule, prenom: prenom, nom: nom, email: email, telephone: telephone, dossier: dossier.getUrl(), fiche: '',
    selection: r.statuts ? r.statuts['Sélection'] : 'Accepté', dossier_final: r.statuts ? r.statuts['Dossier final'] : 'Non reçu', paiement: r.statuts ? r.statuts['Paiement'] : '', confirmation: r.statuts ? r.statuts['Confirmation'] : 'En attente',
    alerte: '', email_a_envoyer: !!(r.email_pret && !r.email_pret.bloque), origine: 'Invitée' };
  return { ok: true, id: id, item: item, avertissements: avertissements, statuts: r.statuts, email_pret: r.email_pret, doublon_confirme: existants.length > 0 };
}
function eqContratPersonneRetirer_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Candidature inconnue.' };
  const c = lireContratPersonne_(id);
  if (!c) return { ok: false, error: "Aucun contrat n'est ajouté pour cette personne." };
  classeur_().getSheetByName(P_TABS.CONTRATS).deleteRow(c.ligne);   // le fichier reste dans le Drive, seul le lien est retiré
  eqJournalReglage_('Équipe', 'Contrat retiré', c.nom, '');
  return { ok: true, contrat_joint: null, email_pret: eqEmailPret_(id) };
}

// ---------- Administration : mot de passe à part, défini par Holly depuis le menu du Sheet ----------
function eqAdminHash_(mdp, sel) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'mantra-admin|' + sel + '|' + String(mdp)));
}
function eqAdminDefini_() {
  return !!PropertiesService.getScriptProperties().getProperty('admin_hash');
}
function eqAdminValide_(jeton) {
  const attendu = PropertiesService.getScriptProperties().getProperty('admin_hash');
  if (!attendu || !/^[a-f0-9]{64}$/.test(jeton)) return false;
  return CacheService.getScriptCache().get('eq_admin_' + jeton) === attendu;
}
function eqAdminLogin_(motDePasse) {
  const props = PropertiesService.getScriptProperties();
  const attendu = props.getProperty('admin_hash');
  if (!attendu) return { ok: false, error: "Le mot de passe administrateur n'est pas défini. Dans le Sheet : menu Portail > Définir le mot de passe administrateur." };
  const cache = CacheService.getScriptCache();
  if (cache.get('eq_admin_bloque')) return { ok: false, bloque: true, error: "Trop d'essais. Réessaie dans 15 minutes." };
  if (motDePasse && eqAdminHash_(motDePasse, props.getProperty('admin_sel') || '') === attendu) {
    cache.remove('eq_admin_echecs');
    const jeton = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    cache.put('eq_admin_' + jeton, attendu, EQ_ADMIN_SESSION_SECONDES);
    eqJournalReglage_('Administrateur', 'Connexion administrateur', '', 'ouverte');
    return { ok: true, admin_token: jeton, duree_minutes: EQ_ADMIN_SESSION_SECONDES / 60 };
  }
  Utilities.sleep(1000);
  const echecs = Number(cache.get('eq_admin_echecs') || 0) + 1;
  if (echecs >= EQ_MAX_ECHECS) {
    cache.put('eq_admin_bloque', '1', EQ_BLOCAGE_SECONDES);
    cache.remove('eq_admin_echecs');
    eqJournalReglage_('Inconnu', 'Connexion administrateur', '', "bloquée après 5 essais");
    return { ok: false, bloque: true, error: "Trop d'essais. Réessaie dans 15 minutes." };
  }
  cache.put('eq_admin_echecs', String(echecs), EQ_BLOCAGE_SECONDES);
  return { ok: false, error: 'Mot de passe administrateur incorrect.' };
}
function eqAdminLire_() {
  const r = lireReglages_();
  return {
    ok: true,
    valeurs: {
      mode_envoi: String(r.mode_envoi || 'TEST').trim().toUpperCase() === 'REEL' ? 'REEL' : 'TEST',
      email_test: String(r.email_test || ''), nom_expediteur: String(r.nom_expediteur || ''), edition: String(r.edition || FESTIVAL),
      mot_de_passe_equipe: String(r.mot_de_passe_equipe || ''), logo_portail: String(r.logo_portail || ''), image_accueil: String(r.image_accueil || '')
    }
  };
}
function eqAdminEcrire_(cle, valeur) {
  const type = EQ_REGLAGES_ADMIN[cle];
  if (!type) return { ok: false, error: 'Ce réglage ne peut pas être changé ici.' };
  const v = eqValiderValeur_(type, valeur);
  if (!v.ok) return { ok: false, error: v.error, cle: cle };
  if (cle === 'mot_de_passe_equipe' && !String(v.valeur).trim() && !eqComptesLire_().some(function (c) { return c.role === 'maitre'; })) return { ok: false, error: "Crée d'abord ton propre compte organisatrice principale : sans lui, personne ne pourrait plus voir tout le Portail.", cle: cle };
  const avant = eqEcrireReglage_(cle, v.valeur);
  if (String(avant) !== String(v.valeur)) eqJournalReglage_('Administrateur', cle, avant, v.valeur);
  return Object.assign(eqAdminLire_(), { ok: true, enregistre: true, deconnecte: cle === 'mot_de_passe_equipe' && String(avant) !== v.valeur });
}


// =====================================================================
// SAUVEGARDES : copie complète du Sheet dans Drive, rotation automatique et retour en arrière
// - Les copies sont rangées dans le dossier « Sauvegardes du Portail » (dans le dossier principal du festival).
// - Rotation des copies automatiques : 7 quotidiennes, puis 4 hebdomadaires, puis 3 mensuelles. Les copies faites avant une
//   restauration, avant une nouvelle édition ou à la main ne sont jamais supprimées toutes seules.
// - Restaurer remet les ONGLETS DE DONNÉES (candidatures, suivi, journal, participants...) tels qu'ils étaient. Les réglages
//   restent, sauf si on le demande. Une copie de sécurité de l'état actuel est faite juste avant.
// =====================================================================
const EQ_DOSSIER_SAUVEGARDES = 'Sauvegardes du Portail';
const EQ_SAUV_QUOTIDIENNES = 7, EQ_SAUV_HEBDOMADAIRES = 4, EQ_SAUV_MENSUELLES = 3;
const EQ_PHRASE_RESTAURER = 'RESTAURER';
const EQ_TYPE_AUTO = 'quotidienne';

function eqDossierSauvegardes_() { return subfolder_(racineEdition_(), EQ_DOSSIER_SAUVEGARDES); }

function eqSauvegardeCreer_(type) {
  const maintenant = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd HH:mm').replace(':', 'h');
  const nom = 'Sauvegarde ' + maintenant + ' [' + type + ']';
  const copie = DriveApp.getFileById(edition_().sheetId).makeCopy(nom, eqDossierSauvegardes_());
  return { id: copie.getId(), nom: nom, type: type };
}

// « Sauvegarde 2026-10-27 03h00 [quotidienne] » : le nom porte la date et le type, la rotation ne dépend de rien d'autre.
function eqSauvegardeAnalyserNom_(nom) {
  const m = /^Sauvegarde (\d{4})-(\d{2})-(\d{2}) (\d{2})h(\d{2}) \[(.+)\]$/.exec(String(nom));
  if (!m) return null;
  return { iso: m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5], date: m[3] + '/' + m[2] + '/' + m[1] + ' ' + m[4] + ':' + m[5], type: m[6] };
}
function eqSauvegardeListe_() {
  const liste = [];
  const it = eqDossierSauvegardes_().getFiles();
  while (it.hasNext()) {
    const f = it.next();
    const a = eqSauvegardeAnalyserNom_(f.getName());
    if (a) liste.push({ id: f.getId(), nom: f.getName(), iso: a.iso, date: a.date, type: a.type });
  }
  liste.sort(function (x, y) { return x.iso < y.iso ? 1 : (x.iso > y.iso ? -1 : 0); });
  return liste;
}
function eqSemaineIso_(iso) {
  const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
  const jour = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - jour);
  const debut = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return d.getUTCFullYear() + '-S' + Math.ceil(((d - debut) / 86400000 + 1) / 7);
}
// Quelles copies automatiques garder ? (la liste est triée de la plus récente à la plus ancienne)
function eqSauvegardeAGarder_(autos) {
  const garder = {};
  autos.slice(0, EQ_SAUV_QUOTIDIENNES).forEach(function (b) { garder[b.id] = true; });
  const parGroupe = function (liste, cle, max) {
    const vus = {}; let n = 0;
    liste.forEach(function (b) { const k = cle(b); if (!vus[k] && n < max) { vus[k] = true; n++; garder[b.id] = true; } });
  };
  const reste = autos.slice(EQ_SAUV_QUOTIDIENNES);
  parGroupe(reste, function (b) { return eqSemaineIso_(b.iso); }, EQ_SAUV_HEBDOMADAIRES);
  // Les mensuelles : la dernière de chacun des mois PLUS ANCIENS que les hebdomadaires, sans reprendre une semaine déjà gardée.
  const gardees = reste.filter(function (b) { return garder[b.id]; });
  const semaines = {}; gardees.forEach(function (b) { semaines[eqSemaineIso_(b.iso)] = true; });
  const moisLimite = gardees.length ? gardees[gardees.length - 1].iso.slice(0, 7) : '';
  parGroupe(reste.filter(function (b) { return !garder[b.id] && !semaines[eqSemaineIso_(b.iso)] && b.iso.slice(0, 7) < moisLimite; }), function (b) { return b.iso.slice(0, 7); }, EQ_SAUV_MENSUELLES);
  return garder;
}
function eqSauvegardeRotation_() {
  const autos = eqSauvegardeListe_().filter(function (b) { return b.type === EQ_TYPE_AUTO; });
  if (autos.length < 2) return 0;
  const garder = eqSauvegardeAGarder_(autos);
  let supprimes = 0;
  autos.forEach(function (b) { if (!garder[b.id]) { DriveApp.getFileById(b.id).setTrashed(true); supprimes++; } });
  return supprimes;
}
// Lancée toute seule chaque nuit par le déclencheur.
function sauvegardeQuotidienne() {
  // Une sauvegarde par édition qui n'est pas archivée (une édition archivée a eu sa dernière sauvegarde en étant archivée).
  const eds = editionsLire_().filter(function (x) { return x.statut !== 'archivee'; });
  if (eds.length > 1) { eds.forEach(function (ed) { choisirEdition_(ed.id); sauvegardeEdition_(); }); return; }
  sauvegardeEdition_();
}
function sauvegardeEdition_() {
  const props = PropertiesService.getScriptProperties();
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  try {
    const s = eqSauvegardeCreer_(EQ_TYPE_AUTO);
    const supprimes = eqSauvegardeRotation_();
    props.setProperty(cleProp_('sauvegarde_derniere'), JSON.stringify({ ok: true, date: quand, nom: s.nom, supprimes: supprimes }));
  } catch (err) {
    props.setProperty(cleProp_('sauvegarde_derniere'), JSON.stringify({ ok: false, date: quand, erreur: String(err && err.message ? err.message : err).slice(0, 200) }));
    throw err;   // Google prévient le propriétaire du script quand un déclencheur échoue
  }
}
function sauvegardeMaintenant() {
  const ui = SpreadsheetApp.getUi();
  try { const s = eqSauvegardeCreer_('manuelle'); ui.alert('Sauvegarde faite : ' + s.nom + '\nElle est dans le dossier « ' + EQ_DOSSIER_SAUVEGARDES + ' ».'); }
  catch (err) { ui.alert('La sauvegarde a échoué : ' + String(err && err.message ? err.message : err).slice(0, 160)); }
}
function eqSauvegardeAutoActive_() {
  return ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'sauvegardeQuotidienne'; });
}
function eqSauvegardeAutoRegler_(actif) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sauvegardeQuotidienne') ScriptApp.deleteTrigger(t); });
  if (actif) ScriptApp.newTrigger('sauvegardeQuotidienne').timeBased().everyDays(1).atHour(3).create();
}
function eqSauvegardesLire_() {
  let derniere = null;
  try { derniere = JSON.parse(PropertiesService.getScriptProperties().getProperty(cleProp_('sauvegarde_derniere')) || 'null'); } catch (err) { derniere = null; }
  return { ok: true, dossier_url: eqDossierSauvegardes_().getUrl(), sauvegardes: eqSauvegardeListe_(), auto: eqSauvegardeAutoActive_(), derniere: derniere,
    regles: { quotidiennes: EQ_SAUV_QUOTIDIENNES, hebdomadaires: EQ_SAUV_HEBDOMADAIRES, mensuelles: EQ_SAUV_MENSUELLES } };
}
function eqSauvegardeFaire_() {
  let s;
  try { s = eqSauvegardeCreer_('manuelle'); }
  catch (err) { return { ok: false, error: "La sauvegarde n'a pas pu être faite : " + String(err && err.message ? err.message : err).slice(0, 120) }; }
  eqJournalReglage_('Administrateur', 'Sauvegarde', '', s.nom);
  return Object.assign(eqSauvegardesLire_(), { fait: s.nom });
}
function eqSauvegardeAuto_(actif) {
  eqSauvegardeAutoRegler_(!!actif);
  eqJournalReglage_('Administrateur', 'Sauvegarde automatique', actif ? 'désactivée' : 'activée', actif ? 'activée' : 'désactivée');
  return eqSauvegardesLire_();
}
// Ce qui serait remis : pour chaque onglet de données, le nombre de lignes dans la sauvegarde et maintenant.
function eqSauvegardeDetail_(id) {
  const b = eqSauvegardeListe_().filter(function (x) { return x.id === String(id); })[0];
  if (!b) return { ok: false, error: 'Sauvegarde introuvable.' };
  let source;
  try { source = SpreadsheetApp.openById(b.id); } catch (err) { return { ok: false, error: "La sauvegarde n'a pas pu être ouverte." }; }
  const classeur = classeur_();
  const lignes = [];
  eqOngletsAVider_().forEach(function (nom) {
    const s = source.getSheetByName(nom), c = classeur.getSheetByName(nom);
    const avant = s ? Math.max(0, s.getLastRow() - 1) : null, actuel = c ? Math.max(0, c.getLastRow() - 1) : 0;
    if (avant !== null || actuel > 0) lignes.push({ onglet: nom, sauvegarde: avant, actuel: actuel });
  });
  return { ok: true, sauvegarde: b, lignes: lignes };
}
function eqSauvegardeRestaurer_(id, confirmation, avecReglages) {
  if (String(confirmation || '').trim() !== EQ_PHRASE_RESTAURER) return { ok: false, error: 'Écris exactement « ' + EQ_PHRASE_RESTAURER + ' » pour confirmer.' };
  const b = eqSauvegardeListe_().filter(function (x) { return x.id === String(id); })[0];
  if (!b) return { ok: false, error: 'Cette sauvegarde est introuvable dans le dossier des sauvegardes.' };
  let source;
  try { source = SpreadsheetApp.openById(b.id); } catch (err) { return { ok: false, error: "La sauvegarde n'a pas pu être ouverte : rien n'a été restauré." }; }
  // 1. La copie de sécurité de l'état actuel d'abord. Si elle échoue, rien n'est touché.
  let securite;
  try { securite = eqSauvegardeCreer_('avant restauration'); }
  catch (err) { return { ok: false, error: "La copie de sécurité n'a pas pu être faite : rien n'a été restauré. " + String(err && err.message ? err.message : err).slice(0, 120) }; }
  // 2. Les onglets de données (et les réglages si demandé) reprennent le contenu de la sauvegarde.
  const classeur = classeur_();
  const noms = eqOngletsAVider_().concat(avecReglages ? [P_TABS.REGLAGES, P_TABS.POLES, P_TABS.TEXTES, P_TABS.TEXTES_POLE] : []);
  const faits = [];
  noms.forEach(function (nom) {
    const s = source.getSheetByName(nom);
    if (!s) return;
    let c = classeur.getSheetByName(nom);
    if (!c) c = classeur.insertSheet(nom);
    const v = s.getDataRange().getValues();
    c.clearContents();   // les listes déroulantes et la mise en forme restent
    if (v.length && v[0].length) c.getRange(1, 1, v.length, v[0].length).setValues(v);
    faits.push({ onglet: nom, lignes: Math.max(0, v.length - 1) });
  });
  // 3. Les emails « prêts » de la sauvegarde ont peut-être déjà été envoyés depuis : on les annule pour ne rien envoyer en double.
  let annules = 0;
  const journal = classeur.getSheetByName(P_TABS.JOURNAL);
  if (journal) { emailsEnAttente_().forEach(function (e) { journal.getRange(e.numero, 7, 1, 2).setValues([['Annulé', 'Annulé après une restauration']]); annules++; }); journalInvalider_(); }
  invaliderConfig_();
  eqJournalReglage_('Administrateur', 'Restauration', b.nom, 'copie de sécurité : ' + securite.nom + (avecReglages ? ' (réglages inclus)' : ''));
  return { ok: true, restaure: b.nom, securite: securite.nom, onglets: faits, emails_annules: annules, reglages: !!avecReglages };
}
// Consultation d'un IBAN : réservée à la session administrateur, et chaque consultation est notée (sans l'IBAN) dans le journal des réglages.
function eqIbanLire_(id, qui) {
  const r = lireIban_(id);
  if (!r) return { ok: false, error: "Aucun IBAN n'est enregistré pour cette personne." };
  const s = trouverSuivi_(id);
  eqJournalReglage_(qui || 'Administrateur', 'IBAN consulté', '', (s ? s['Projet'] : id) + ' (' + id + ')');
  return { ok: true, iban: ibanFormater_(r.iban), maj: r.maj };
}
function eqSauvegardeSupprimer_(id) {
  const liste = eqSauvegardeListe_();
  const b = liste.filter(function (x) { return x.id === String(id); })[0];
  if (!b) return { ok: false, error: 'Sauvegarde introuvable.' };
  if (b.type === EQ_TYPE_AUTO) return { ok: false, error: 'Les sauvegardes automatiques sont supprimées toutes seules par la rotation.' };
  if (liste.length < 2) return { ok: false, error: 'Dernière sauvegarde : elle est gardée.' };
  DriveApp.getFileById(b.id).setTrashed(true);
  eqJournalReglage_('Administrateur', 'Sauvegarde supprimée', b.nom, '');
  return eqSauvegardesLire_();
}

// ====================================================================
// PROGRAMME : planning, lieux, infos pratiques, contacts utiles, et publication pour l'app des festivaliers.
// Réservé aux organisatrices principales (le serveur refuse aux référentes). Les fiches viennent du Portail : on ne saisit que QUAND et OÙ.
// ====================================================================
const ONGLET_PLANNING = 'Planning', ONGLET_LIEUX = 'Lieux', ONGLET_INFOS = 'Infos', ONGLET_CONTACTS = 'Contacts', ONGLET_PROGRAMME_PUBLIE = 'Programme publié';
const PLANNING_ENTETES = ['Id créneau', 'Id fiche', 'Intervention', 'Jour', 'Début', 'Fin', 'Id lieu', 'Sur inscription', 'Places', 'Statut', 'Note publique', 'Visible dans l’app', 'Créé le', 'Modifié le'];
const LIEUX_ENTETES = ['Id lieu', 'Nom', 'Description', 'Accès', 'Ordre'];
const INFOS_ENTETES = ['Id info', 'Titre', 'Texte', 'Ordre', 'Visible dans l’app'];
const CONTACTS_ENTETES = ['Id contact', 'Nom', 'Rôle', 'Téléphone', 'Visible dans l’app', 'Ordre'];
const STATUTS_CRENEAU = ['prévu', 'modifié', 'annulé'];
const POLES_PLANNING = ['Artiste', 'Atelier'];
const LIB_DESC_ATELIER = 'Intention et description de l’atelier';

function progMaintenant_() { return Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd HH:mm:ss'); }
function progId_(prefixe) { return prefixe + Utilities.getUuid().replace(/-/g, '').slice(0, 10); }
// (Le Sheet met une apostrophe devant un texte qui commence par = + - @ pour qu'il ne devienne jamais une formule : on l'enlève à la lecture.)
function progTexte_(v, max) { return String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/^'(?=[=+\-@])/, '').trim().slice(0, max); }
function progLigneUnique_(v, max) { return progTexte_(v, max * 2).replace(/\s*[\r\n]+\s*/g, ' ').slice(0, max); }
function progFeuille_(nom, entetes) {
  const classeur = classeur_();
  let f = classeur.getSheetByName(nom);
  if (!f) { f = classeur.insertSheet(nom); f.appendRow(entetes); }
  return f;
}
function progLire_(nom, entetes) {
  const f = progFeuille_(nom, entetes);
  if (f.getLastRow() < 2) return [];
  return f.getRange(2, 1, f.getLastRow() - 1, entetes.length).getValues().map(function (v, i) {
    const o = { _ligne: i + 2 };
    entetes.forEach(function (h, k) { o[h] = String(v[k] === undefined || v[k] === null ? '' : v[k]); });
    return o;
  }).filter(function (o) { return o[entetes[0]]; });
}
// Dernier changement du programme. Dans la même seconde qu'une publication, on le marque « juste après » (~) pour que « changements non publiés » reste juste.
function progToucher_() {
  const props = PropertiesService.getScriptProperties(), maintenant = progMaintenant_(), date = props.getProperty(cleProp_('programme_date')) || '';
  props.setProperty(cleProp_('programme_modifie'), date && maintenant <= date ? date + '~' : maintenant);
}
function progEcrireLigne_(nom, entetes, objet, ligne) {
  const f = progFeuille_(nom, entetes);
  const cible = ligne || Math.max(f.getLastRow() + 1, 2);
  const plage = f.getRange(cible, 1, 1, entetes.length);
  plage.setNumberFormat('@');   // les heures et les dates restent du texte : Sheets ne les transforme pas
  plage.setValues([entetes.map(function (h) { return objet[h] === undefined ? '' : String(objet[h]); })]);
  progToucher_();
}
function progSupprimer_(nom, entetes, id, vue) {
  const trouve = progLire_(nom, entetes).filter(function (o) { return o[entetes[0]] === id; })[0];
  if (!trouve) return { ok: false, error: 'Élément introuvable : il a peut-être déjà été supprimé.' };
  progFeuille_(nom, entetes).deleteRow(trouve._ligne);
  progToucher_();
  const r = vue(); r.supprime = id; return r;
}
function progOrdre_(liste) { return String(liste.reduce(function (m, o) { return Math.max(m, +o['Ordre'] || 0); }, 0) + 1); }
function progBool_(v) { return v === true || String(v).toUpperCase() === 'OUI' || String(v) === 'true'; }
function progIsoJour_(valeur) {
  if (valeur instanceof Date) return Utilities.formatDate(valeur, 'Europe/Paris', 'yyyy-MM-dd');
  const v = String(valeur || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
}
// Les jours du festival : du premier au dernier jour des réglages (par défaut du 26 au 30 mai 2027).
function progJours_() {
  const r = lireReglages_();
  const debut = progIsoJour_(r.premier_jour) || '2027-05-26', fin = progIsoJour_(r.dernier_jour) || '2027-05-30';
  const jours = [];
  for (let t = Date.parse(debut + 'T12:00:00Z'), n = 0; t <= Date.parse(fin + 'T12:00:00Z') && n < 31; t += 86400000, n++) jours.push(new Date(t).toISOString().slice(0, 10));
  return jours;
}
function progMinutes_(hhmm) { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm)); return m ? (+m[1]) * 60 + (+m[2]) : -1; }
function progJourIndex_(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso)); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : -1; }
// Un créneau en minutes « absolues » : une fin avant le début veut dire « après minuit » (le jour suivant).
function progIntervalle_(c) {
  const j = progJourIndex_(c['Jour']), d = progMinutes_(c['Début']), f = progMinutes_(c['Fin']);
  if (j < 0 || d < 0 || f < 0) return null;
  return { debut: j * 1440 + d, fin: j * 1440 + f + (f < d ? 1440 : 0), apresMinuit: f < d, egal: f === d };
}
// Les fiches qu'on peut placer : artistes et ateliers ACCEPTÉS. Un atelier se place intervention par intervention (celles qui sont acceptées).
function progReponsesAteliers_() {
  const sortie = {}, f = classeur_().getSheetByName(P_TABS.CANDIDATURES);
  if (!f || f.getLastRow() < 2) return sortie;
  const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].map(function (v) { return String(v).trim(); }), iId = entetes.indexOf('id');
  if (iId < 0) return sortie;
  f.getRange(2, 1, f.getLastRow() - 1, entetes.length).getValues().forEach(function (l) {
    const o = {}; entetes.forEach(function (h, k) { o[h] = String(l[k] === undefined || l[k] === null ? '' : l[k]).trim(); });
    sortie[String(l[iId])] = o;
  });
  return sortie;
}
function progDecisionsToutes_() {
  const sortie = {}, f = classeur_().getSheetByName(ONGLET_INTERVENTIONS);
  if (!f || f.getLastRow() < 2) return sortie;
  f.getRange(2, 1, f.getLastRow() - 1, 3).getValues().forEach(function (l) {
    const id = String(l[0]); if (!sortie[id]) sortie[id] = { 1: 'À étudier', 2: 'À étudier' };
    if (DECISIONS_INTERVENTION.indexOf(String(l[2])) >= 0 && (+l[1] === 1 || +l[1] === 2)) sortie[id][+l[1]] = String(l[2]);
  });
  return sortie;
}
function progInterventions_(rep, decisions) {
  const val = function (lib) { return String(rep[lib] || '').trim(); };
  const nombre = /^2/.test(val(LIB_INTERVENTIONS)) ? 2 : 1, meme = nombre === 2 && val(LIB_MEME_ATELIER) === 'Oui';
  const dec = decisions || { 1: 'À étudier', 2: 'À étudier' };
  const t1 = val(LIB_TITRE_ATELIER), d1 = val(LIB_DESC_ATELIER);
  const items = [{ num: 1, titre: t1, description: d1, decision: dec[1] }];
  if (nombre === 2) items.push({ num: 2, titre: meme ? t1 : val(LIB_DEUXIEME + LIB_TITRE_ATELIER), description: meme ? d1 : val(LIB_DEUXIEME + LIB_DESC_ATELIER), decision: dec[2] });
  return items;
}
function progFiches_() {
  const lignesTab = {};
  POLES_PLANNING.forEach(function (pole) { eqLireOnglet_(TABS[pole]).forEach(function (o) { lignesTab[String(o.submission_id)] = o; }); });
  let reponses = null, decisions = null;
  return eqSuiviLignes_().filter(function (l) { return POLES_PLANNING.indexOf(String(l['Pôle'])) >= 0 && selectionAcceptee_(l['Sélection']); }).map(function (l) {
    const o = lignesTab[String(l.id)] || null;
    const f = { id: String(l.id), pole: String(l['Pôle']), nom: String((o && o.name) || l['Projet'] || ''), interventions: [], _ligne: o };
    if (f.pole === 'Atelier') {
      if (!reponses) { reponses = progReponsesAteliers_(); decisions = progDecisionsToutes_(); }
      progInterventions_(reponses[f.id] || {}, decisions[f.id]).forEach(function (it) { if (it.decision === 'Accepté') f.interventions.push(it); });
    }
    return f;
  });
}
function progLibelleCreneau_(c, fiche) {
  if (!fiche) return '(fiche introuvable ou plus acceptée)';
  const it = fiche.interventions.filter(function (x) { return String(x.num) === String(c['Intervention']); })[0];
  return fiche.nom + (it && it.titre ? ' : ' + it.titre : '');
}
// Les alertes : rouge = à corriger, jaune = à savoir.
function progAlertes_(creneaux, fichesParId, lieuxParId, jours) {
  const par = {}, ajouter = function (id, niveau, texte) { (par[id] = par[id] || []).push({ niveau: niveau, texte: texte }); };
  const actifs = [];
  creneaux.forEach(function (c) {
    const id = c['Id créneau'], iv = progIntervalle_(c);
    if (!iv) { ajouter(id, 'rouge', 'Jour ou heure invalide.'); return; }
    if (iv.egal) ajouter(id, 'rouge', 'La fin est égale au début.');
    else if (iv.apresMinuit) ajouter(id, 'jaune', 'Finit après minuit (le jour suivant).');
    if (!c['Id lieu'] || !lieuxParId[c['Id lieu']]) ajouter(id, 'rouge', 'Lieu manquant.');
    if (jours.indexOf(c['Jour']) < 0) ajouter(id, 'jaune', 'Ce jour est en dehors des dates du festival.');
    if (!fichesParId[c['Id fiche']]) ajouter(id, 'rouge', 'La fiche n’est plus acceptée.');
    if (c['Statut'] !== 'annulé' && !iv.egal) actifs.push({ c: c, iv: iv });
  });
  for (let i = 0; i < actifs.length; i++) for (let j = i + 1; j < actifs.length; j++) {
    const a = actifs[i], b = actifs[j];
    if (!(a.iv.debut < b.iv.fin && b.iv.debut < a.iv.fin)) continue;
    const ida = a.c['Id créneau'], idb = b.c['Id créneau'], na = progLibelleCreneau_(a.c, fichesParId[a.c['Id fiche']]), nb = progLibelleCreneau_(b.c, fichesParId[b.c['Id fiche']]);
    if (a.c['Id lieu'] && a.c['Id lieu'] === b.c['Id lieu']) { ajouter(ida, 'rouge', 'Chevauche « ' + nb + ' » au même lieu.'); ajouter(idb, 'rouge', 'Chevauche « ' + na + ' » au même lieu.'); }
    else if (a.c['Id fiche'] === b.c['Id fiche']) { ajouter(ida, 'rouge', 'Même personne à deux endroits en même temps : « ' + nb + ' ».'); ajouter(idb, 'rouge', 'Même personne à deux endroits en même temps : « ' + na + ' ».'); }
  }
  return par;
}
function progPublicationEtat_() {
  const props = PropertiesService.getScriptProperties();
  const version = +props.getProperty(cleProp_('programme_version')) || 0, date = props.getProperty(cleProp_('programme_date')) || '', modifie = props.getProperty(cleProp_('programme_modifie')) || '';
  return { version: version, date: date, non_publie: !!modifie && (!date || modifie > date) };
}
function progPlanningVue_() {
  const fiches = progFiches_(), lieux = progLire_(ONGLET_LIEUX, LIEUX_ENTETES), creneaux = progLire_(ONGLET_PLANNING, PLANNING_ENTETES), jours = progJours_();
  const fichesParId = {}, lieuxParId = {};
  fiches.forEach(function (f) { fichesParId[f.id] = f; });
  lieux.forEach(function (l) { lieuxParId[l['Id lieu']] = l; });
  const alertes = progAlertes_(creneaux, fichesParId, lieuxParId, jours);
  const places = {};
  creneaux.forEach(function (c) { places[c['Id fiche'] + '|' + (c['Intervention'] || '')] = true; });
  const nonPlaces = [];
  fiches.forEach(function (f) {
    if (f.pole === 'Atelier' && f.interventions.length) f.interventions.forEach(function (it) { if (!places[f.id + '|' + it.num]) nonPlaces.push({ id: f.id, nom: f.nom, pole: f.pole, intervention: it.num, titre: it.titre }); });
    else if (!places[f.id + '|']) nonPlaces.push({ id: f.id, nom: f.nom, pole: f.pole, intervention: '', titre: '' });
  });
  return {
    ok: true, jours: jours,
    fiches: fiches.map(function (f) { return { id: f.id, pole: f.pole, nom: f.nom, interventions: f.interventions.map(function (it) { return { num: it.num, titre: it.titre }; }) }; }),
    lieux: lieux.map(function (l) { return { id: l['Id lieu'], nom: l['Nom'] }; }),
    creneaux: creneaux.map(function (c) {
      return { id: c['Id créneau'], fiche: c['Id fiche'], intervention: c['Intervention'], jour: c['Jour'], debut: c['Début'], fin: c['Fin'], lieu: c['Id lieu'],
        lieu_nom: lieuxParId[c['Id lieu']] ? lieuxParId[c['Id lieu']]['Nom'] : '', inscription: progBool_(c['Sur inscription']), places: c['Places'], statut: c['Statut'], note: c['Note publique'],
        visible: progBool_(c['Visible dans l’app']), nom: progLibelleCreneau_(c, fichesParId[c['Id fiche']]), alertes: alertes[c['Id créneau']] || [] };
    }),
    non_places: nonPlaces, publication: progPublicationEtat_()
  };
}
function progCreneauEcrire_(d) {
  const fiches = progFiches_(), fiche = fiches.filter(function (f) { return f.id === clean_(d.fiche); })[0];
  if (!fiche) return { ok: false, error: 'Choisis une fiche acceptée dans la liste.' };
  let intervention = '';
  if (fiche.pole === 'Atelier') {
    intervention = String(d.intervention || '').trim();
    if (!fiche.interventions.some(function (it) { return String(it.num) === intervention; })) return { ok: false, error: 'Choisis une intervention acceptée de cet atelier.' };
  }
  const jour = progIsoJour_(d.jour);
  if (!jour) return { ok: false, error: 'Choisis le jour.' };
  if (progMinutes_(d.debut) < 0) return { ok: false, error: 'L’heure de début doit être au format 20:30.' };
  if (progMinutes_(d.fin) < 0) return { ok: false, error: 'L’heure de fin doit être au format 22:00.' };
  const lieuId = clean_(d.lieu);
  if (lieuId && !progLire_(ONGLET_LIEUX, LIEUX_ENTETES).some(function (l) { return l['Id lieu'] === lieuId; })) return { ok: false, error: 'Ce lieu n’existe pas (il a peut-être été supprimé).' };
  const statut = d.statut ? String(d.statut) : 'prévu';
  if (STATUTS_CRENEAU.indexOf(statut) < 0) return { ok: false, error: 'Statut inconnu : prévu, modifié ou annulé.' };
  const inscription = progBool_(d.inscription);
  let places = '';
  if (inscription) {
    places = String(d.places === undefined || d.places === null ? '' : d.places).trim();
    if (!/^\d{1,4}$/.test(places) || +places < 1) return { ok: false, error: 'Indique le nombre de places (un nombre de 1 à 9999).' };
  }
  const existant = clean_(d.id) ? progLire_(ONGLET_PLANNING, PLANNING_ENTETES).filter(function (c) { return c['Id créneau'] === clean_(d.id); })[0] : null;
  if (clean_(d.id) && !existant) return { ok: false, error: 'Ce créneau n’existe plus : recharge la page.' };
  const maintenant = progMaintenant_();
  const ligne = { 'Id créneau': existant ? existant['Id créneau'] : progId_('cr-'), 'Id fiche': fiche.id, 'Intervention': intervention, 'Jour': jour, 'Début': String(d.debut), 'Fin': String(d.fin), 'Id lieu': lieuId, 'Sur inscription': inscription ? 'OUI' : 'NON', 'Places': places, 'Statut': statut, 'Note publique': progLigneUnique_(d.note, 200), 'Visible dans l’app': progBool_(d.visible) ? 'OUI' : 'NON', 'Créé le': existant ? existant['Créé le'] : maintenant, 'Modifié le': maintenant };
  progEcrireLigne_(ONGLET_PLANNING, PLANNING_ENTETES, ligne, existant ? existant._ligne : 0);
  const r = progPlanningVue_(); r.creneau_id = ligne['Id créneau']; return r;
}
// ---- Lieux, infos, contacts
function progLieuxVue_() {
  return {
    ok: true,
    lieux: progLire_(ONGLET_LIEUX, LIEUX_ENTETES).map(function (l) { return { id: l['Id lieu'], nom: l['Nom'], description: l['Description'], acces: l['Accès'] }; }),
    infos: progLire_(ONGLET_INFOS, INFOS_ENTETES).map(function (i) { return { id: i['Id info'], titre: i['Titre'], texte: i['Texte'], visible: progBool_(i['Visible dans l’app']) }; }),
    contacts: progLire_(ONGLET_CONTACTS, CONTACTS_ENTETES).map(function (c) { return { id: c['Id contact'], nom: c['Nom'], role: c['Rôle'], telephone: c['Téléphone'], visible: progBool_(c['Visible dans l’app']) }; }),
    publication: progPublicationEtat_()
  };
}
function progEcrireTable_(nom, entetes, prefixe, idEnvoye, construire) {
  const toutes = progLire_(nom, entetes), existant = idEnvoye ? toutes.filter(function (o) { return o[entetes[0]] === idEnvoye; })[0] : null;
  if (idEnvoye && !existant) return { ok: false, error: 'Cet élément n’existe plus : recharge la page.' };
  const ligne = construire(existant, toutes);
  if (typeof ligne === 'string') return { ok: false, error: ligne };
  ligne[entetes[0]] = existant ? existant[entetes[0]] : progId_(prefixe);
  progEcrireLigne_(nom, entetes, ligne, existant ? existant._ligne : 0);
  const r = progLieuxVue_(); r.element_id = ligne[entetes[0]]; return r;
}
function progLieuEcrire_(d) {
  return progEcrireTable_(ONGLET_LIEUX, LIEUX_ENTETES, 'lx-', clean_(d.id), function (existant, toutes) {
    const nom = progLigneUnique_(d.nom, 80);
    if (!nom) return 'Donne un nom au lieu.';
    return { 'Nom': nom, 'Description': progTexte_(d.description, 400), 'Accès': progLigneUnique_(d.acces, 120), 'Ordre': existant ? existant['Ordre'] : progOrdre_(toutes) };
  });
}
function progLieuSupprimer_(id) {
  const n = progLire_(ONGLET_PLANNING, PLANNING_ENTETES).filter(function (c) { return c['Id lieu'] === id; }).length;
  if (n) return { ok: false, error: 'Ce lieu est utilisé par ' + n + ' créneau' + (n > 1 ? 'x' : '') + '. Change d’abord leur lieu.' };
  return progSupprimer_(ONGLET_LIEUX, LIEUX_ENTETES, id, progLieuxVue_);
}
function progInfoEcrire_(d) {
  return progEcrireTable_(ONGLET_INFOS, INFOS_ENTETES, 'in-', clean_(d.id), function (existant, toutes) {
    const titre = progLigneUnique_(d.titre, 80), texte = progTexte_(d.texte, 2000);
    if (!titre) return 'Donne un titre à l’info.';
    if (!texte) return 'Écris le texte de l’info.';
    return { 'Titre': titre, 'Texte': texte, 'Ordre': existant ? existant['Ordre'] : progOrdre_(toutes), 'Visible dans l’app': (d.visible === undefined ? true : progBool_(d.visible)) ? 'OUI' : 'NON' };
  });
}
function progContactEcrire_(d) {
  return progEcrireTable_(ONGLET_CONTACTS, CONTACTS_ENTETES, 'ct-', clean_(d.id), function (existant, toutes) {
    const nom = progLigneUnique_(d.nom, 80), role = progLigneUnique_(d.role, 80), tel = progLigneUnique_(d.telephone, 25);
    if (!nom) return 'Donne un nom au contact.';
    if (!/^[+0-9 ().-]{6,25}$/.test(tel)) return 'Le téléphone doit contenir 6 à 25 chiffres, espaces ou + . - ( ).';
    return { 'Nom': nom, 'Rôle': role, 'Téléphone': tel, 'Visible dans l’app': progBool_(d.visible) ? 'OUI' : 'NON', 'Ordre': existant ? existant['Ordre'] : progOrdre_(toutes) };   // caché de l'app tant qu'on ne coche pas
  });
}
// ---- Publication : ce qui part vers l'app est construit champ par champ (liste blanche). Jamais d'email, de téléphone personnel, de contrat, de montant ou de donnée interne.
function progLien_(v) { const t = progLigneUnique_(v, 300); return /^https:\/\/[^\s]+$/i.test(t) ? t : ''; }
function progInstagram_(v) { const t = progLigneUnique_(v, 300); return /^https:\/\/[^\s]+$/i.test(t) || /^@?[A-Za-z0-9._]{1,30}$/.test(t) ? t : ''; }
function progDossierPublic_() {
  const racine = racineEdition_(), it = racine.getFoldersByName('Programme public');
  const dossier = it.hasNext() ? it.next() : racine.createFolder('Programme public');
  dossier.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return dossier;
}
// La photo principale d'une fiche : le fichier « …-principale.jpg » du sous-dossier Photos du dossier Drive de la personne (à défaut, la première image).
function progPhotoSource_(ligne) {
  const m = String((ligne && ligne.drive_folder) || '').match(/folders\/([-\w]{6,})/);
  if (!m) return null;
  try {
    const dossierPhotos = eqSousDossier_(DriveApp.getFolderById(m[1]), 'Photos');
    if (!dossierPhotos) return null;
    const fichiers = eqFichiersImages_(dossierPhotos, /\.(jpe?g|png|webp)$/i);
    return fichiers.filter(function (f) { return /-principale\.(jpe?g|png|webp)$/i.test(f.getName()); })[0] || fichiers[0] || null;
  } catch (err) { return null; }
}
// Seule la copie est publique : l'original reste privé, dans le dossier de la personne.
function progCopierPhoto_(dossier, idFiche, source) {
  if (!source) return null;
  try {
    // Une copie déjà faite et de même taille est gardée (son adresse ne change pas d'une publication à l'autre) ; sinon on la refait.
    const nom = 'photo-' + idFiche + '.jpg', existantes = dossier.getFilesByName(nom);
    let copie = null;
    while (existantes.hasNext()) { const f = existantes.next(); if (!copie && f.getSize() === source.getSize()) copie = f; else f.setTrashed(true); }
    if (!copie) copie = source.makeCopy(nom, dossier);
    copie.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    const id = copie.getId();
    return { id: id, url: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w800' };
  } catch (err) { return null; }
}
function progFichePublique_(f, photo, reponses, decisions) {
  const o = f._ligne || {};
  if (f.pole === 'Artiste') {
    return { id: f.id, pole: 'Artiste', nom: progLigneUnique_(f.nom, 120), categorie: progLigneUnique_(o.artist_type, 80), sous_titre: progLigneUnique_(o.subtitle, 200), presentation: progTexte_(o.post_content, 6000), bio: progTexte_(o.bio, 6000), photo: photo, liens: { instagram: progInstagram_(o.instagram), site: progLien_(o.website), video: progLien_(o.video_url) } };
  }
  const interventions = progInterventions_(reponses[f.id] || {}, decisions[f.id]).filter(function (it) { return it.decision === 'Accepté'; }).map(function (it) { return { numero: it.num, intitule: progLigneUnique_(it.titre, 200), description: progTexte_(it.description, 6000) }; });
  return { id: f.id, pole: 'Atelier', nom: progLigneUnique_(f.nom, 120), photo: photo, interventions: interventions };
}
function progPublier_() {
  const fiches = progFiches_(), fichesParId = {}, lieux = progLire_(ONGLET_LIEUX, LIEUX_ENTETES), lieuxParId = {}, jours = progJours_();
  fiches.forEach(function (f) { fichesParId[f.id] = f; });
  lieux.forEach(function (l) { lieuxParId[l['Id lieu']] = l; });
  const tous = progLire_(ONGLET_PLANNING, PLANNING_ENTETES);
  const rouges = (function () { const a = progAlertes_(tous, fichesParId, lieuxParId, jours); let n = 0; Object.keys(a).forEach(function (k) { a[k].forEach(function (x) { if (x.niveau === 'rouge') n++; }); }); return n; })();
  const visibles = tous.filter(function (c) { return progBool_(c['Visible dans l’app']) && fichesParId[c['Id fiche']]; });
  const idsFiches = {}; visibles.forEach(function (c) { idsFiches[c['Id fiche']] = true; });
  const reponses = progReponsesAteliers_(), decisions = progDecisionsToutes_();
  const dossierPublic = Object.keys(idsFiches).length ? progDossierPublic_() : null, fichesPubliques = [], sansPhoto = [];
  Object.keys(idsFiches).forEach(function (id) {
    const f = fichesParId[id], photo = progCopierPhoto_(dossierPublic, id, progPhotoSource_(f._ligne));
    if (!photo) sansPhoto.push(f.nom);
    fichesPubliques.push(progFichePublique_(f, photo, reponses, decisions));
  });
  const props = PropertiesService.getScriptProperties(), version = (+props.getProperty(cleProp_('programme_version')) || 0) + 1, maintenant = progMaintenant_();
  const programme = {
    ok: true, version: version, publie_le: maintenant, edition: { id: edition_().id, nom: String(lireReglages_().edition || edition_().nom) }, jours: jours,
    lieux: lieux.map(function (l) { return { id: l['Id lieu'], nom: progLigneUnique_(l['Nom'], 80), description: progTexte_(l['Description'], 400), acces: progLigneUnique_(l['Accès'], 120) }; }),
    infos: progLire_(ONGLET_INFOS, INFOS_ENTETES).filter(function (i) { return progBool_(i['Visible dans l’app']); }).map(function (i) { return { id: i['Id info'], titre: progLigneUnique_(i['Titre'], 80), texte: progTexte_(i['Texte'], 2000) }; }),
    contacts: progLire_(ONGLET_CONTACTS, CONTACTS_ENTETES).filter(function (c) { return progBool_(c['Visible dans l’app']); }).map(function (c) { return { id: c['Id contact'], nom: progLigneUnique_(c['Nom'], 80), role: progLigneUnique_(c['Rôle'], 80), telephone: progLigneUnique_(c['Téléphone'], 25) }; }),
    fiches: fichesPubliques,
    creneaux: visibles.map(function (c) {
      const iv = progIntervalle_(c);
      return { id: c['Id créneau'], fiche: c['Id fiche'], intervention: c['Intervention'] ? +c['Intervention'] : null, jour: c['Jour'], debut: c['Début'], fin: c['Fin'], apres_minuit: !!(iv && iv.apresMinuit), lieu: c['Id lieu'], sur_inscription: progBool_(c['Sur inscription']), places: c['Places'] ? +c['Places'] : null, statut: c['Statut'], note: c['Note publique'] };
    })
  };
  const texte = JSON.stringify(programme), f = progFeuille_(ONGLET_PROGRAMME_PUBLIE, ['Partie', 'JSON publié']);
  if (f.getLastRow() > 1) f.getRange(2, 1, f.getLastRow() - 1, 2).clearContent();
  const morceaux = []; for (let i = 0; i < texte.length; i += 45000) morceaux.push([morceaux.length + 1, texte.slice(i, i + 45000)]);
  f.getRange(2, 1, morceaux.length, 2).setNumberFormat('@').setValues(morceaux.map(function (m) { return [String(m[0]), m[1]]; }));
  props.setProperty(cleProp_('programme_version'), String(version)); props.setProperty(cleProp_('programme_date'), maintenant);
  eqJournalReglage_(EQ_AUTEUR || 'Équipe', 'Programme publié', edition_().nom, 'version ' + version + ' : ' + programme.creneaux.length + ' créneau(x), ' + fichesPubliques.length + ' fiche(s)');
  let base = ''; try { base = ScriptApp.getService().getUrl(); } catch (err) { base = ''; }
  return { ok: true, version: version, date: maintenant, creneaux: programme.creneaux.length, fiches: fichesPubliques.length, photos: fichesPubliques.length - sansPhoto.length, sans_photo: sansPhoto, alertes_rouges: rouges, adresse: base ? base + '?action=programme' + (paramEdition_() ? '&' + paramEdition_() : '') : '', publication: progPublicationEtat_() };
}
// Ce que l'app lit (publique, lecture seule) : la dernière version publiée, telle quelle.
function programmePublic_() {
  const f = classeur_().getSheetByName(ONGLET_PROGRAMME_PUBLIE);
  if (!f || f.getLastRow() < 2) return { ok: false, error: 'Le programme n’est pas encore publié.' };
  const texte = f.getRange(2, 1, f.getLastRow() - 1, 2).getValues().map(function (l) { return String(l[1]); }).join('');
  try { return JSON.parse(texte); } catch (err) { return { ok: false, error: 'Le programme publié est illisible : publie-le de nouveau.' }; }
}

// ---------- Adresse d'envoi des emails (administrateur) ----------
function eqExpediteurLire_() {
  const exp = adresseExpediteur_(), al = aliasesGmail_();
  return { ok: true, adresse: exp, aliases: al.liste, branchee: !!exp && al.liste.indexOf(exp) >= 0, erreur: al.erreur, compte: (function () { try { return Session.getEffectiveUser().getEmail(); } catch (err) { return ''; } })() };
}
function eqExpediteurEcrire_(adresse) {
  const a = String(adresse || '').trim().toLowerCase();
  if (a && !/^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/.test(a)) return { ok: false, error: 'Cette adresse n’est pas valide.' };
  PropertiesService.getScriptProperties().setProperty('adresse_expediteur', a);
  eqJournalReglage_('Administrateur', 'Adresse d’envoi', a || 'adresse du compte', a ? 'réglée' : 'retirée (envoi comme avant)');
  return eqExpediteurLire_();
}
// Un email de test, SANS filet : si l'envoi depuis l'adresse échoue, on le dit (au lieu de renvoyer en douce comme avant).
function eqExpediteurTester_(vers) {
  const exp = adresseExpediteur_();
  if (!exp) return { ok: false, error: 'Aucune adresse d’envoi n’est réglée : les emails partent du compte du Portail.' };
  const al = aliasesGmail_();
  if (al.erreur) return { ok: false, error: 'Google n’a pas encore donné l’autorisation (lance autoriserEnvoiGmail dans Apps Script, puis redéploie) : ' + al.erreur.slice(0, 160) };
  if (al.liste.indexOf(exp) < 0) return { ok: false, error: 'Cette adresse n’est pas branchée dans le Gmail du Portail (Gmail, Réglages, Comptes et importation, « Envoyer en tant que »).', aliases: al.liste };
  const cible = vers || String(lireReglages_().email_test || '').trim() || (function () { try { return Session.getEffectiveUser().getEmail(); } catch (err) { return ''; } })();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(cible)) return { ok: false, error: 'Indique une adresse pour recevoir le test.' };
  try {
    GmailApp.sendEmail(cible, 'Test d’envoi du Portail', 'Si tu lis ce message, le Portail peut envoyer depuis ' + exp + '.\n\nRegarde où il est arrivé (boîte de réception ou courrier indésirable).', { from: exp, name: String(lireReglages_().nom_expediteur || FESTIVAL) });
  } catch (err) { return { ok: false, error: 'Gmail a refusé l’envoi : ' + String(err && err.message ? err.message : err).slice(0, 200) }; }
  return { ok: true, vers: cible, depuis: exp };
}

// ---------- Options premium et licence (administrateur) ----------
function eqOptionEcrire_(cle, actif) {
  if (!OPTIONS_PREMIUM.some(function (x) { return x.cle === cle; })) return { ok: false, error: 'Option inconnue.' };
  const o = optionsLire_(); o[cle] = !!actif;
  PropertiesService.getScriptProperties().setProperty('options', JSON.stringify(o));
  invaliderConfig_();
  eqJournalReglage_('Administrateur', 'Option premium', cle, actif ? 'activée' : 'coupée');
  return { ok: true, options: optionsEtat_() };
}
function eqLicenceEcrire_(d) {
  const client = String(d.client || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80), fin = String(d.fin || '').trim();
  if (fin && !/^\d{4}-\d{2}-\d{2}$/.test(fin)) return { ok: false, error: 'La date de fin doit être au format 2027-12-31.' };
  PropertiesService.getScriptProperties().setProperty('licence', JSON.stringify({ client: client, fin: fin, pause: d.pause === true }));
  invaliderConfig_();
  eqJournalReglage_('Administrateur', 'Licence', client || 'client', (fin ? 'fin ' + fin : 'sans date') + (d.pause === true ? ', EN PAUSE' : ''));
  return { ok: true, licence: licenceEtat_() };
}
// ---------- Éditions : une édition = son Sheet, son dossier Drive, ses réglages et ses inscriptions. Une édition archivée se lit, elle ne s'écrit plus. ----------
const EQ_STATUTS_EDITION = ['brouillon', 'ouverte', 'fermee', 'archivee'];
const EQ_OPS_ECRITURE = ['dossier_modifier_equipe', 'fiche_refaire', 'pole_changer', 'sousref_creer', 'sousref_modifier', 'sousref_inviter', 'sousref_reinitialiser', 'sousref_supprimer', 'bplan_creneau_ecrire', 'bplan_creneau_supprimer', 'bplan_affecter', 'bplan_envoyer', 'creneau_ecrire', 'creneau_supprimer', 'lieu_ecrire', 'lieu_supprimer', 'info_ecrire', 'info_supprimer', 'contact_ecrire', 'contact_supprimer', 'programme_publier', 'invitations_envoyer', 'status', 'send_email', 'send_libre', 'email_reessayer', 'personne_ajouter', 'creer_suivi', 'pole_ecrire', 'reglages_ecrire', 'texte_ecrire', 'donnees_ecrire', 'contrat_envoyer', 'contrat_personne_retirer', 'contrat_personne_televerser', 'profil_supprimer', 'benevole_pole_definitif', 'intervention_decider', 'benevole_contrat_relancer', 'valeurs_validees_appliquer', 'volants_copier', 'nouvelle_edition', 'sauvegarde_restaurer'];
function eqEditionsLire_() {
  return { ok: true, courante: edition_().id, defaut: editionParDefaut_().id, editions: editionsLire_().map(function (x) { return { id: x.id, nom: x.nom, statut: x.statut, creee: x.creee || '' }; }) };
}
function eqEditionCreer_(nom) {
  const v = eqValiderValeur_('nom', nom);
  if (!v.ok) return { ok: false, error: v.error };
  const liste = editionsLire_();
  if (liste.some(function (x) { return String(x.nom).toLowerCase() === v.valeur.toLowerCase(); })) return { ok: false, error: 'Une édition porte déjà ce nom.' };
  const source = edition_();
  const numero = liste.reduce(function (m, x) { const n = +String(x.id).replace(/^e/, ''); return n > m ? n : m; }, 1) + 1;
  const id = 'e' + numero;
  // 1. Le dossier Drive, à côté de celui de l'édition de départ, puis une COPIE du Sheet (réglages, pôles, questions, textes d'emails, tarifs, référentes).
  let parent = null;
  try { const it = DriveApp.getFolderById(source.folderId).getParents(); parent = it.hasNext() ? it.next() : null; } catch (err) { parent = null; }
  const dossier = parent ? parent.createFolder(v.valeur) : DriveApp.createFolder(v.valeur);
  const copie = DriveApp.getFileById(source.sheetId).makeCopy(v.valeur, dossier);
  const nouvelle = { id: id, nom: v.valeur, sheetId: copie.getId(), folderId: dossier.getId(), statut: 'brouillon', creee: Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy'), par: EQ_AUTEUR || 'Administrateur' };
  liste.push(nouvelle); editionsEcrire_(liste);
  // 2. On travaille dans la nouvelle édition : les inscriptions et les traces ne sont PAS copiées, les formulaires partent fermés.
  choisirEdition_(id);
  const classeur = classeur_(), vides = [];
  eqOngletsAVider_().concat(['Anciens textes de conditions']).forEach(function (nomOnglet) {
    const f = classeur.getSheetByName(nomOnglet);
    if (!f || f.getLastRow() < 2) return;
    const n = f.getLastRow() - 1;
    f.getRange(2, 1, n, Math.max(f.getLastColumn(), 1)).clearContent();
    vides.push({ onglet: nomOnglet, lignes: n });
  });
  eqEcrireReglage_('edition', v.valeur);
  ['date_reponses', 'date_limite_dossier'].forEach(function (k) { eqEcrireReglage_(k, ''); });
  ['candidatures_ouvertes', 'formulaire_final_ouvert', 'benevoles_ouverts'].forEach(function (k) { eqEcrireReglage_(k, 'NON'); });
  try { if (ScriptApp.getProjectTriggers().length < 15) ScriptApp.newTrigger('surSuiviModifie').forSpreadsheet(classeur).onEdit().create(); } catch (errDecl) { Logger.log('Déclencheur : ' + errDecl.message); }
  eqJournalReglage_('Administrateur', 'Édition créée', v.valeur, 'copie de « ' + source.nom + ' » : réglages gardés, inscriptions non copiées, formulaires fermés');
  return { ok: true, edition: { id: id, nom: v.valeur, statut: 'brouillon' }, editions: eqEditionsLire_().editions, vides: vides };
}
function eqEditionStatut_(id, statut) {
  if (EQ_STATUTS_EDITION.indexOf(statut) < 0) return { ok: false, error: 'Statut inconnu.' };
  const liste = editionsLire_(), cible = liste.filter(function (x) { return x.id === id; })[0];
  if (!cible) return { ok: false, error: 'Édition inconnue.' };
  if (cible.statut === statut) return { ok: true, editions: eqEditionsLire_().editions };
  choisirEdition_(id);
  let sauvegarde = '';
  if (statut === 'archivee') {   // une dernière sauvegarde avant de la figer : si elle échoue, rien ne change
    try { sauvegarde = eqSauvegardeCreer_('avant archivage').nom; } catch (err) { return { ok: false, error: 'La sauvegarde de fin n’a pas pu être faite : l’édition n’est pas archivée. ' + String(err && err.message ? err.message : err).slice(0, 120) }; }
  }
  const stock = liste.map(function (x) { return x.id === id ? Object.assign({}, x, { statut: statut }) : x; });
  editionsEcrire_(stock);
  eqJournalReglage_('Administrateur', 'Statut d’édition', cible.nom, cible.statut + ' → ' + statut + (sauvegarde ? ' (sauvegarde : ' + sauvegarde + ')' : ''));
  return { ok: true, editions: eqEditionsLire_().editions, sauvegarde: sauvegarde };
}

// ---------- Nouvelle édition : sauvegarde, puis les inscriptions sont vidées (réglages, pôles, textes et mot de passe administrateur restent) ----------
const EQ_PHRASE_NOUVELLE_EDITION = 'NOUVELLE ÉDITION';
function eqOngletsAVider_() {
  const noms = Object.keys(TABS).map(function (k) { return TABS[k]; });
  ['Toutes les inscriptions', P_TABS.CANDIDATURES, P_TABS.SUIVI, P_TABS.JOURNAL, P_TABS.CONTRATS, P_TABS.LIENS, P_TABS.IBAN, 'Activité Portail', 'Interventions', 'Brouillons dossier', 'Contrats signés bénévoles', 'Invitations', 'Planning', 'Contacts', 'Programme publié'].forEach(function (n) { if (noms.indexOf(n) < 0) noms.push(n); });
  return noms;
}
function eqNouvelleEditionApercu_() {
  const classeur = classeur_();
  const lignes = [];
  eqOngletsAVider_().forEach(function (nom) {
    const f = classeur.getSheetByName(nom);
    const n = f ? Math.max(0, f.getLastRow() - 1) : 0;
    if (n > 0) lignes.push({ onglet: nom, lignes: n });
  });
  return { ok: true, lignes: lignes, total: lignes.reduce(function (s, l) { return s + l.lignes; }, 0), phrase: EQ_PHRASE_NOUVELLE_EDITION, edition: String(lireReglages_().edition || FESTIVAL) };
}
function eqNouvelleEdition_(confirmation, nouveauNom) {
  if (String(confirmation || '').trim() !== EQ_PHRASE_NOUVELLE_EDITION) return { ok: false, error: 'Écris exactement « ' + EQ_PHRASE_NOUVELLE_EDITION + ' » pour confirmer.' };
  let nom = '';
  if (String(nouveauNom || '').trim()) {
    const v = eqValiderValeur_('nom', nouveauNom);
    if (!v.ok) return { ok: false, error: v.error };
    nom = v.valeur;
  }
  const edition = String(lireReglages_().edition || FESTIVAL);
  // 1. La sauvegarde d'abord (même dossier et même nommage que les autres). Si elle échoue, rien n'est vidé.
  let nomCopie;
  try { nomCopie = eqSauvegardeCreer_('avant nouvelle édition').nom; }
  catch (err) { return { ok: false, error: "La copie de sauvegarde n'a pas pu être faite : rien n'a été vidé. " + String(err && err.message ? err.message : err).slice(0, 120) }; }
  // 2. On vide le contenu des onglets (les titres, les listes déroulantes et la mise en forme restent).
  const classeur = classeur_();
  const vides = [];
  eqOngletsAVider_().forEach(function (nomOnglet) {
    const f = classeur.getSheetByName(nomOnglet);
    if (!f || f.getLastRow() < 2) return;
    const n = f.getLastRow() - 1;
    f.getRange(2, 1, n, Math.max(f.getLastColumn(), 1)).clearContent();
    vides.push({ onglet: nomOnglet, lignes: n });
  });
  // 3. Réglages de l'édition : les dates repartent à zéro, le nom change si tu en as donné un.
  eqEcrireReglage_('date_reponses', '');
  eqEcrireReglage_('date_limite_dossier', '');
  if (nom) eqEcrireReglage_('edition', nom);
  // 4. Les profils de démonstration et leurs traces disparaissent avec le reste.
  const props = PropertiesService.getScriptProperties();
  clesDeEdition_(props, /^(demo_|regen_)/).forEach(function (k) { props.deleteProperty(k); });
  eqJournalReglage_('Administrateur', 'Nouvelle édition', edition, (nom || edition) + ' (copie : ' + nomCopie + ', ' + vides.reduce(function (s, l) { return s + l.lignes; }, 0) + ' lignes vidées)');
  return { ok: true, sauvegarde: nomCopie, vides: vides, edition: nom || edition };
}


// =====================================================================
// CORBEILLE DES PROFILS (v3.71) : toute référente peut mettre à la corbeille une personne de SON pôle ; rien n'est perdu.
// Les lignes du Sheet sont copiées dans l'onglet « Corbeille » (une ligne par ligne d'origine), le dossier Drive est DÉPLACÉ dans le dossier
// « Corbeille » de l'édition. L'administrateur peut restaurer (lignes remises dans leurs onglets, dossier remis à sa place).
// =====================================================================
const ONGLET_CORBEILLE = 'Corbeille';
const CORBEILLE_ENTETES = ['Date', 'Par', 'Id', 'Projet', 'Onglet', 'Entêtes', 'Valeurs', 'Drive', 'État'];
function eqCorbeilleDossier_() {
  const racine = racineEdition_();
  const t = racine.getFoldersByName('Corbeille');
  return t.hasNext() ? t.next() : racine.createFolder('Corbeille');
}
// Déplace un fichier ou un dossier dans « Corbeille » ; retourne l'id de son ancien dossier parent (pour pouvoir le remettre).
function eqCorbeilleDeplacer_(idDrive) {
  const cible = eqCorbeilleDossier_();
  let element, ancien = '';
  try { element = DriveApp.getFolderById(idDrive); element.getName(); } catch (err) { element = DriveApp.getFileById(idDrive); }
  try { const p = element.getParents(); if (p.hasNext()) ancien = p.next().getId(); } catch (err) { /* parent inconnu */ }
  element.moveTo(cible);
  return ancien;
}
function eqCorbeilleArchiver_(id, nom, trouves, drive) {
  const classeur = classeur_();
  const f = creerOnglet_(classeur, ONGLET_CORBEILLE, CORBEILLE_ENTETES, []);
  const quand = Utilities.formatDate(new Date(), 'Europe/Paris', 'dd/MM/yyyy HH:mm');
  const par = (typeof EQ_AUTEUR !== 'undefined' && EQ_AUTEUR) ? EQ_AUTEUR : 'Équipe';
  const lignes = [];
  trouves.forEach(function (t) {
    const entetes = t.feuille.getRange(1, 1, 1, t.feuille.getLastColumn()).getValues()[0].map(String);
    t.lignes.forEach(function (r) {
      const valeurs = t.feuille.getRange(r, 1, 1, entetes.length).getValues()[0].map(function (v) { return v instanceof Date ? Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd HH:mm:ss') : v; });
      let json = JSON.stringify(valeurs);
      if (json.length > 45000) json = JSON.stringify(valeurs.map(function (v) { return typeof v === 'string' && v.length > 3000 ? v.slice(0, 3000) : v; }));
      lignes.push([quand, par, String(id), nom, t.nom, JSON.stringify(entetes), json, '', 'Supprimé']);
    });
  });
  if (lignes.length) lignes[0][7] = JSON.stringify(drive || []);
  lignes.forEach(function (l) { f.appendRow(l.map(function (v) { return String(v).length > 49000 ? String(v).slice(0, 49000) : v; })); });
}
function eqCorbeilleLire_() {
  const f = classeur_().getSheetByName(ONGLET_CORBEILLE);
  if (!f || f.getLastRow() < 2) return { ok: true, items: [] };
  const l = f.getRange(2, 1, f.getLastRow() - 1, CORBEILLE_ENTETES.length).getValues(), par = {}, ordre = [];
  l.forEach(function (v) {
    const id = String(v[2]);
    if (String(v[8]) !== 'Supprimé') return;
    if (!par[id]) { par[id] = { id: id, projet: String(v[3]), date: String(v[0]), par: String(v[1]), onglets: [] }; ordre.push(id); }
    par[id].onglets.push(String(v[4]));
  });
  return { ok: true, items: ordre.map(function (id) { return par[id]; }) };
}
function eqProfilRestaurer_(id) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Profil inconnu.' };
  const classeur = classeur_(), f = classeur.getSheetByName(ONGLET_CORBEILLE);
  if (!f || f.getLastRow() < 2) return { ok: false, error: 'La corbeille est vide.' };
  const l = f.getRange(2, 1, f.getLastRow() - 1, CORBEILLE_ENTETES.length).getValues();
  let nb = 0, drive = [];
  l.forEach(function (v, i) {
    if (String(v[2]) !== String(id) || String(v[8]) !== 'Supprimé') return;
    const cible = classeur.getSheetByName(String(v[4]));
    if (!cible) return;
    const anciens = JSON.parse(String(v[5])), valeurs = JSON.parse(String(v[6]));
    const actuels = cible.getLastColumn() > 0 ? cible.getRange(1, 1, 1, cible.getLastColumn()).getValues()[0].map(String) : anciens;
    const ligne = actuels.map(function (h) { const k = anciens.indexOf(h); return k >= 0 ? valeurs[k] : ''; });
    cible.appendRow(ligne);
    f.getRange(i + 2, 9).setValue('Restauré');
    if (v[7]) { try { drive = drive.concat(JSON.parse(String(v[7]))); } catch (err) { /* pas de dossier à remettre */ } }
    nb++;
  });
  if (!nb) return { ok: false, error: 'Rien à restaurer pour cette personne.' };
  let dossiers = 0;
  drive.forEach(function (idDrive) {
    try { const el = (function () { try { const x = DriveApp.getFolderById(idDrive); x.getName(); return x; } catch (e) { return DriveApp.getFileById(idDrive); } })(); el.moveTo(racineEdition_()); dossiers++; } catch (err) { /* resté dans Corbeille : à remettre à la main */ }
  });
  try { memoVider_(); } catch (err) { /* le cache se reconstruit tout seul */ }
  eqJournalReglage_('Administrateur', 'Profil restauré', id, nb + ' lignes, ' + dossiers + ' éléments Drive');
  return { ok: true, lignes: nb, drive: dossiers };
}

// =====================================================================
// ACCUEIL ET INVITÉ MODIFIÉS PAR LA RÉFÉRENTE (v3.71) : même contrôle que le formulaire, sans date limite.
// =====================================================================
// v3.119 : les champs du dossier final qu'une référente peut corriger (ceux de l'onglet de la personne), avec leur valeur actuelle.
const EQ_MODIF_LONGS = ['post_content', 'bio', 'sound_connections', 'other_needs'];
function eqChampsModifiables_(tab, o, pole, suiviId) {
  if (!suiviId || !contenuModifiable_(pole)) return [];
  const cles = columnsFor_(tab).map(function (c) { return c.key; });
  const champs = Object.keys(MODIF_TEXTES).filter(function (k) { return cles.indexOf(k) >= 0; }).map(function (k) {
    return { cle: k, label: MODIF_TEXTES[k][0], valeur: String(o[k] == null ? '' : o[k]), long: EQ_MODIF_LONGS.indexOf(k) >= 0, max: MODIF_TEXTES[k][1] };
  });
  if (pole === 'Artiste' && cles.indexOf('flying_musicians') >= 0) champs.push({ cle: 'volants', label: 'Musiciens volants (des noms, ou « Aucun »)', valeur: String(o.flying_musicians || ''), long: false, max: 500 });
  return champs;
}

// v3.119 : le PDF est à refaire quand il manque, ou quand la fiche Google Doc a été changée après lui (correction à la main).
function eqFicheARefaire_(urlFiche, urlDossier) {
  try {
    const idDoc = idDocDepuisUrl_(urlFiche);
    if (!idDoc || !urlDossier) return false;
    const doc = DriveApp.getFileById(idDoc);
    const it = folderFromUrl_(urlDossier).getFilesByName(doc.getName() + '.pdf');
    if (!it.hasNext()) return true;
    return doc.getLastUpdated().getTime() > it.next().getLastUpdated().getTime() + 120000;
  } catch (err) { return false; }
}

// v3.119 : une référente modifie le dossier final reçu (textes, technique, musiciens volants, contact). La fiche et son PDF sont refaits.
function eqDossierCible_(id) {
  if (!eqIdValide_(id)) return null;
  const s = trouverSuivi_(id);
  if (!s || !contenuModifiable_(s['Pôle'])) return null;
  return { id: id, pole: s['Pôle'], projet: s['Projet'], prenom: s['Prénom'], nom: s['Nom'], email: s['Email'] };
}
function eqDossierModifier_(id, textes, sess) {
  const d = eqDossierCible_(id);
  if (!d) return { ok: false, error: 'Dossier introuvable ou non modifiable.' };
  const t = (textes && typeof textes === 'object') ? textes : {}, propres = {};
  Object.keys(MODIF_TEXTES).forEach(function (k) { if (Object.prototype.hasOwnProperty.call(t, k)) propres[k] = t[k]; });
  if (Object.prototype.hasOwnProperty.call(t, 'volants')) propres.volants = t.volants;
  try {
    const r = modifierContenuDossier_({ textes: propres, photos: {} }, { d: d, qui: String((sess && sess.nom) || 'Équipe') });
    return { ok: true, fiche_refaite: !!r.fiche_refaite };
  } catch (err) { return { ok: false, error: err.message }; }
}
// v3.119 : refaire la fiche et son PDF (même lien) avec ce qui est dans le Sheet, après une correction à la main.
function eqFicheRefaire_(id) {
  const d = eqDossierCible_(id);
  if (!d) return { ok: false, error: 'Dossier introuvable.' };
  const tab = TABS[d.pole], classeur = classeur_();
  const ligne = existingRow_(classeur, tab, id);
  if (!ligne) return { ok: false, error: "Le dossier final n'est pas encore reçu." };
  try {
    const url = reconstruireUneFiche_(classeur, tab, ligne);
    return url ? { ok: true, fiche: url, fiche_pdf: lienPdfFiche_(url, ligne.drive_folder) } : { ok: false, error: 'La fiche n’a pas pu être refaite. Réessaie dans un instant.' };
  } catch (err) { return { ok: false, error: err.message }; }
}

function eqAccueilModifier_(id, accueil) {
  if (!eqIdValide_(id)) return { ok: false, error: 'Participant inconnu.' };
  let tab = '', o = null;
  ['Artistes', 'Ateliers'].forEach(function (t) { if (!o) { const x = eqLireOnglet_(t).filter(function (r) { return String(r.submission_id) === id; })[0]; if (x) { o = x; tab = t; } } });
  if (!o) return { ok: false, error: "Participant introuvable ou sans accueil (seuls les artistes et les ateliers en ont un)." };
  const pole = tab === 'Artistes' ? 'Artiste' : 'Atelier';
  try {
    const r = accueilEcrire_(id, pole, tab, String(o.name || ''), accueil, 'Équipe');
    return { ok: true, accueil: r.accueil, accueil_data: r.accueil_data };
  } catch (err) { return { ok: false, error: err.message }; }
}


// v3.109 : garde Apps Script « chaud » (déclencheur toutes les 5 minutes) pour éviter le premier chargement lent du matin. Ne modifie rien.
function chaufferPortail() {
  try { const f = classeur_().getSheetByName(P_TABS.SUIVI); if (f) f.getLastRow(); lireReglages_(); } catch (err) { Logger.log('Chauffe : ' + err.message); }
}
function eqChauffeActive_() { return ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'chaufferPortail'; }); }
function eqChauffeRegler_(actif) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'chaufferPortail') ScriptApp.deleteTrigger(t); });
  if (actif) ScriptApp.newTrigger('chaufferPortail').timeBased().everyMinutes(5).create();
}
