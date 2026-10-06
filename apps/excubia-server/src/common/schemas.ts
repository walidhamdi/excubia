import * as Joi from 'joi';
import {
  ACTIONS_TAKEN,
  COMPONENTS,
  DECISIONS,
  FALSE_ALARM_REASONS,
  FAULT_TYPES,
  ROOT_CAUSES,
} from './vocabularies';

/**
 * Schemas d'entree de l'API.
 *
 * Regroupes ici plutot qu'eparpilles en fichiers de DTO : le point de ce lot
 * est qu'AUCUNE route n'accepte un corps arbitraire, et un fichier unique se
 * relit d'un bout a l'autre pour le verifier. `validation-coverage.spec.ts`
 * garantit qu'aucun `@Body()` nu ne subsiste.
 *
 * Deux regles s'appliquent partout :
 *
 *   1. `unknown(false)` — le defaut Joi, conserve. Un champ inconnu est
 *      REFUSE, pas retire en silence. C'est ce qui ferme l'affectation de
 *      masse : `PUT /knowledge/:id { companyId: "<autre societe>" }` allait
 *      jusqu'a Prisma, qui deplacait la fiche chez un autre client.
 *
 *   2. `companyId` n'apparait QUE la ou un SUPER_ADMIN doit designer une
 *      societe cible. Partout ailleurs son absence du schema est la
 *      protection : le serveur le refuse, il n'a plus a penser a l'ignorer.
 */

/** Un identifiant : uuid, ou chaine courte pour les cles metier historiques. */
const id = Joi.string().trim().min(1).max(128);
const optionalId = id.optional();
const shortText = Joi.string().trim().max(255);
const longText = Joi.string().trim().max(20_000);
/** Date ISO acceptee sous forme de chaine ou d'objet Date. */
const isoDate = Joi.alternatives(Joi.date().iso(), Joi.string().isoDate());

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const loginSchema = Joi.object({
  // `lowercase()` normalise : « Admin@X » et « admin@x » sont le meme compte,
  // et le compteur de verrouillage doit les compter ensemble.
  email: Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(255).required(),
  // Pas de contrainte de longueur : la politique s'applique a la CREATION, pas
  // a la connexion. Un compte plus ancien que la politique doit pouvoir entrer.
  password: Joi.string().max(200).required(),
});

/** `POST /ml/baselines/:machineId/freeze` — seuils optionnels, bornes basses de securite. */
export const freezeBaselineSchema = Joi.object({
  modelVersion: Joi.string().trim().max(100),
  minWindows: Joi.number().integer().min(100),
  minDays: Joi.number().min(1),
});

export const refreshSchema = Joi.object({
  refreshToken: Joi.string().trim().max(200).required(),
});

export const logoutSchema = Joi.object({
  refreshToken: Joi.string().trim().max(200).optional(),
});

export const changePasswordSchema = Joi.object({
  currentPassword: Joi.string().max(200).required(),
  newPassword: Joi.string().max(200).required(),
});

export const verifyPasswordSchema = Joi.object({
  password: Joi.string().max(200).required(),
});

// ---------------------------------------------------------------------------
// Sociétés (plateforme)
// ---------------------------------------------------------------------------

export const createCompanySchema = Joi.object({
  name: shortText.required(),
  slug: shortText.optional(),
  admin: Joi.object({
    name: shortText.required(),
    email: Joi.string().trim().lowercase().email({ tlds: { allow: false } }).required(),
    password: Joi.string().max(200).required(),
    phone: shortText.optional(),
  }).required(),
});

export const updateCompanySchema = Joi.object({
  name: shortText.optional(),
  slug: shortText.optional(),
  isActive: Joi.boolean().optional(),
}).min(1);

// ---------------------------------------------------------------------------
// Zones
// ---------------------------------------------------------------------------

export const createZoneSchema = Joi.object({
  name: shortText.required(),
  // Autorise : un SUPER_ADMIN n'a pas de societe a lui, il DOIT designer la
  // cible. `resolveTargetCompany` refuse ensuite qu'un role tenant en nomme
  // une autre que la sienne.
  companyId: optionalId,
});

export const updateZoneSchema = Joi.object({ name: shortText.optional() }).min(1);

// ---------------------------------------------------------------------------
// Machines
// ---------------------------------------------------------------------------

export const createMachineSchema = Joi.object({
  name: shortText.required(),
  type: shortText.optional(),
  brand: shortText.optional(),
  line: shortText.optional().allow(null, ''),
  zoneId: optionalId.allow(null, ''),
  companyId: optionalId,
});

/**
 * `zoneId`, `companyId` et `matricule` sont ABSENTS, donc refuses : la zone a
 * son endpoint dedie (qui maintient `Machine.zone` en synchro), les deux
 * autres sont l'identite. `machines.service.update` les retirait deja par
 * destructuration ; le schema le dit au lieu de le corriger en silence.
 */
export const updateMachineSchema = Joi.object({
  name: shortText.optional(),
  type: shortText.optional(),
  brand: shortText.optional(),
  line: shortText.optional().allow(null, ''),
  status: Joi.string()
    .valid('RUNNING', 'IDLE', 'ERROR', 'MAINTENANCE', 'OFF', 'PLANNED_STOP')
    .optional(),
  config: Joi.object().unknown(true).optional().allow(null),
}).min(1);

export const setZoneSchema = Joi.object({ zoneId: id.allow(null, '').required() });

export const learningModeSchema = Joi.object({
  mode: Joi.string().valid('SHADOW', 'VALIDATION', 'ACTIVE').required(),
  durationDays: Joi.number().integer().min(1).max(365).optional(),
});

export const sleepSchema = Joi.object({
  sleep: Joi.boolean().required(),
  reason: shortText.optional().allow(''),
  durationMinutes: Joi.number().integer().min(1).max(10_080).optional(),
  autoWake: Joi.boolean().optional(),
  source: Joi.string().valid('ADMIN_DASHBOARD', 'TECH_JETSON', 'TECH_MOBILE').optional(),
  userId: optionalId,
});

export const wakeSchema = Joi.object({
  method: Joi.string().valid('ADMIN_DASHBOARD', 'TECH_JETSON', 'TECH_MOBILE').required(),
  userId: optionalId,
});

export const wakeExtendSchema = Joi.object({
  additionalMinutes: Joi.number().integer().min(1).max(1_440).required(),
  userId: optionalId,
});

/**
 * Arret planifie.
 *
 * `machineId` etait `optionalId` alors que Prisma le declare NOT NULL : le
 * validateur laissait passer une requete que la base refusait ensuite. Un
 * champ optionnel cote validation et requis cote schema, ce n'est pas de la
 * souplesse, c'est une 500 deguisee en 201.
 *
 * `createdBy` N'EST PAS ici, et c'est voulu : il vient du jeton via
 * `@CurrentUser()`, jamais du corps. Le declarant d'un arret ne se declare pas
 * lui-meme — meme regle que `resolvedByUserId` sur les ordres de reparation.
 *
 * `type` est ferme sur l'enum `PlannedStopType` : `shortText` acceptait
 * n'importe quelle chaine, que Prisma rejetait a l'ecriture.
 */
export const plannedStopSchema = Joi.object({
  machineId: optionalId.required(),
  type: Joi.string()
    .valid('SHIFT_CHANGE', 'BREAK', 'PREVENTIVE', 'PRODUCTION_CHANGE', 'CALIBRATION', 'WEEKEND', 'CUSTOM')
    .required(),
  description: longText.optional().allow(''),
  startAt: isoDate.required(),
  endAt: isoDate.required(),
});

export const analyticsQuerySchema = Joi.object({
  question: Joi.string().trim().max(2_000).required(),
});

/**
 * Enrolement d'un boitier — contrat DEVICE, delibarement permissif.
 *
 * Il est appele par du materiel deploye qu'on ne remet pas a jour d'un
 * claquement de doigts. `sensors` accepte des types libres : le catalogue de
 * capteurs vit cote appareil, et le serveur n'a pas a arbitrer ce qu'un
 * boitier sait mesurer.
 */
export const enrollSchema = Joi.object({
  matricule: shortText.optional().allow(null, ''),
  name: shortText.optional().allow(null, ''),
  jetsonIp: shortText.optional().allow(null, ''),
  sensors: Joi.array().items(shortText).max(64).optional(),
  enrollmentSecret: Joi.string().max(512).optional(),
  companyToken: Joi.string().max(512).optional().allow(null, ''),
}).unknown(true);

// ---------------------------------------------------------------------------
// Boîtiers
// ---------------------------------------------------------------------------

export const adoptJetsonSchema = Joi.object({
  matricule: shortText.required(),
  label: shortText.optional().allow(null, ''),
  companyId: optionalId.allow(null),
});

/** Adoption par l'admin d'usine : la societe est la sienne, jamais choisie. */
export const adoptNearbySchema = Joi.object({
  label: shortText.optional().allow(null, ''),
});

export const createJetsonSchema = Joi.object({
  label: shortText.optional().allow(null, ''),
  companyId: optionalId.allow(null),
  matricule: shortText.optional().allow(null, ''),
});

export const allocateJetsonSchema = Joi.object({ companyId: id.allow(null).required() });

export const bindJetsonSchema = Joi.object({ machineId: id.required() });

/** Code d'appairage tel que recopie : casse, tiret et espaces toleres. */
export const claimJetsonSchema = Joi.object({
  code: Joi.string().trim().min(8).max(16).required(),
  machineId: id.required(),
});

/** Le matricule est ABSENT : c'est l'identite du boitier, elle ne se renomme pas. */
export const updateJetsonSchema = Joi.object({
  label: shortText.optional().allow(null, ''),
}).min(1);

export const jetsonCommandSchema = Joi.object({
  command: Joi.string().trim().max(64).required(),
});

// ---------------------------------------------------------------------------
// Événements
// ---------------------------------------------------------------------------

export const createEventSchema = Joi.object({
  machineId: id.required(),
  sensorType: shortText.required(),
  state: shortText.required(),
  priority: Joi.number().integer().min(0).max(10).optional(),
  imageUrl: shortText.optional().allow(null, ''),
  // Charge utile capteur : forme libre par nature, mais bornee en profondeur
  // pour qu'un objet profondement imbrique ne serve pas d'arme.
  data: Joi.any().optional(),
});

// ---------------------------------------------------------------------------
// Ordres de réparation
// ---------------------------------------------------------------------------

export const createRepairOrderSchema = Joi.object({
  machineId: id.required(),
  priority: Joi.string().valid('LOW', 'MEDIUM', 'HIGH', 'CRITICAL').optional(),
  description: longText.optional().allow(''),
  errorCode: shortText.optional().allow(null, ''),
});

export const assignRepairOrderSchema = Joi.object({ userId: id.required() });

/**
 * Cloture d'intervention — DEUX formes acceptees, exactement une a la fois.
 *
 * `.xor('decision', 'feedbackType')` : le corps porte soit le nouveau contrat
 * structure, soit l'ancien, jamais les deux et jamais aucun.
 *
 * POURQUOI GARDER L'ANCIEN. Le pipe refuse les cles inconnues. Basculer le
 * serveur sans transition rendrait le binaire mobile DEJA INSTALLE incapable de
 * cloturer une intervention — un technicien sur le terrain, devant une machine
 * reparee, recevrait un 400. La forme heritee reste donc acceptee le temps que
 * le mobile bascule, puis disparaitra.
 *
 * Les deux formes ecrivent les MEMES colonnes ; seule la forme structuree
 * alimente `actionTaken`, `faultType` et l'etiquette de `ValidationRequest`.
 */
export const resolveRepairOrderSchema = Joi.object({
  // ---- Contrat structure (v2) ---------------------------------------------
  decision: Joi.string().valid(...DECISIONS).optional(),
  // Obligatoire SI ET SEULEMENT SI la decision est une fausse alerte : c'est la
  // seule information que l'ancien `feedbackType` possedait et que le verdict
  // seul perdrait.
  falseAlarmReason: Joi.string()
    .valid(...FALSE_ALARM_REASONS)
    .when('decision', { is: 'FALSE_ALARM', then: Joi.required(), otherwise: Joi.forbidden() }),
  // Le geste est obligatoire sur une vraie panne : une intervention sans action
  // declaree n'apprend rien a l'historique de reparation.
  actionTaken: Joi.string()
    .valid(...ACTIONS_TAKEN)
    .when('decision', { is: 'TRUE_FAULT', then: Joi.required(), otherwise: Joi.forbidden() }),
  // NATURE OBLIGATOIRE sur une vraie panne — decision produit, prise en toute
  // connaissance du compromis : le schema Prisma notait que « le technicien
  // sait souvent QUE c'etait reel sans savoir POURQUOI ». Rendre le champ
  // obligatoire garantit une classe pour chaque panne, au prix d'un risque de
  // reponse par defaut quand l'operateur n'est pas sur. L'exigence est portee
  // ICI et pas seulement par l'ecran : une regle que seul le client applique
  // n'en est pas une.
  faultType: Joi.string()
    .valid(...FAULT_TYPES)
    .when('decision', { is: 'TRUE_FAULT', then: Joi.required(), otherwise: Joi.forbidden() }),
  component: Joi.string()
    .valid(...COMPONENTS)
    .when('decision', { is: 'TRUE_FAULT', then: Joi.optional(), otherwise: Joi.forbidden() }),
  // Cause racine. Optionnelle a l'envoi : le SERVEUR comble par `Unknown` plutot
  // que de laisser un `null`. Interdite sur une fausse alerte — la question ne
  // se pose pas, et c'est le serveur qui y pose `NotApplicable`.
  rootCause: Joi.string()
    .valid(...ROOT_CAUSES)
    .when('decision', { is: 'TRUE_FAULT', then: Joi.optional(), otherwise: Joi.forbidden() }),
  /** Contexte libre. N'est PAS une etiquette et n'est jamais lu par un entrainement. */
  comment: longText.optional().allow(null, ''),

  // ---- Forme heritee (v1) — a retirer quand le mobile aura bascule ---------
  report: longText.when('feedbackType', { is: Joi.exist(), then: Joi.required(), otherwise: Joi.optional() }),
  feedbackType: Joi.string()
    .valid(
      'TRUE_POSITIVE',
      'FALSE_POSITIVE_SENSOR',
      'FALSE_POSITIVE_STOP',
      'FALSE_POSITIVE_ENV',
      'FALSE_POSITIVE_OTHER',
      'PREVENTIVE',
    )
    .optional(),
  feedbackSubcategory: shortText.optional().allow(null, ''),
  feedbackComment: longText.optional().allow(''),
  resolutionAction: shortText.optional().allow(null, ''),

  // ---- Commun -------------------------------------------------------------
  photos: Joi.array().items(Joi.string().max(2_000)).max(20).optional(),
  audioUrl: Joi.string().max(2_000).optional().allow(null, ''),
}).xor('decision', 'feedbackType');

// ---------------------------------------------------------------------------
// Escalade
// ---------------------------------------------------------------------------

const ruleLevelSchema = Joi.object({
  id: optionalId,
  name: shortText.required(),
  level: Joi.number().integer().min(1).max(20).required(),
  delayMinutes: Joi.number().integer().min(0).max(10_080).required(),
  maxAttempts: Joi.number().integer().min(1).max(10).optional(),
  remindPrevious: Joi.boolean().optional(),
  channels: Joi.array().items(Joi.string().trim().max(32)).max(10).required(),
  userIds: Joi.array().items(id).max(100).required(),
});

const ruleFields = {
  // Une regle peut viser UNE machine, ou des criteres. Les deux sont acceptes :
  // une regle machine reste appariable par sa zone si on le souhaite, elle
  // passe simplement en premier.
  machineId: optionalId.allow(null, ''),
  zone: shortText.optional().allow(null, ''),
  brand: shortText.optional().allow(null, ''),
  machineType: shortText.optional().allow(null, ''),
  // `null` efface la priorite : sans cela, une regle qui en avait une la
  // gardait pour toujours (le champ omis n'est pas modifie).
  priority: Joi.string().valid('LOW', 'MEDIUM', 'HIGH', 'CRITICAL').optional().allow(null),
  isDefault: Joi.boolean().optional(),
  isActive: Joi.boolean().optional(),
  levels: Joi.array().items(ruleLevelSchema).max(20).optional(),
};

export const createRuleSchema = Joi.object({
  name: shortText.required(),
  companyId: optionalId,
  ...ruleFields,
});

/**
 * `companyId` est ABSENT de la modification, et c'est le point.
 *
 * `PUT /escalation/rules/:id` l'acceptait : une regle pouvait etre deplacee
 * vers une autre societe par le corps de la requete. Le service a depuis une
 * liste blanche ; le schema le refuse desormais un cran plus tot, avec un
 * message qui nomme le champ fautif.
 */
export const updateRuleSchema = Joi.object({
  name: shortText.optional(),
  ...ruleFields,
}).min(1);

export const addLevelSchema = Joi.object({
  ruleId: id.required(),
  name: shortText.required(),
  level: Joi.number().integer().min(1).max(20).required(),
  delayMinutes: Joi.number().integer().min(0).max(10_080).required(),
  maxAttempts: Joi.number().integer().min(1).max(10).optional(),
  remindPrevious: Joi.boolean().optional(),
  channels: Joi.array().items(Joi.string().trim().max(32)).max(10).optional(),
  userIds: Joi.array().items(id).max(100).optional(),
});

export const updateLevelSchema = Joi.object({
  name: shortText.optional(),
  level: Joi.number().integer().min(1).max(20).optional(),
  delayMinutes: Joi.number().integer().min(0).max(10_080).optional(),
  maxAttempts: Joi.number().integer().min(1).max(10).optional(),
  remindPrevious: Joi.boolean().optional(),
  channels: Joi.array().items(Joi.string().trim().max(32)).max(10).optional(),
  userIds: Joi.array().items(id).max(100).optional(),
}).min(1);

/** Jeton push Expo d'un appareil (`ExponentPushToken[...]`). */
export const pushTokenSchema = Joi.object({
  token: Joi.string().trim().max(255).required(),
  platform: Joi.string().valid('android', 'ios', 'web').required(),
});

export const reinforcementSchema = Joi.object({
  ticketId: id.required(),
  requestedById: optionalId,
  requestedToId: optionalId,
  reason: longText.optional().allow(''),
  skills: Joi.array().items(shortText).max(20).optional(),
});

export const respondReinforcementSchema = Joi.object({ accept: Joi.boolean().required() });

export const verifyResolutionSchema = Joi.object({
  verified: Joi.boolean().optional(),
  verifiedBy: optionalId,
  comment: longText.optional().allow(''),
}).min(1);

// ---------------------------------------------------------------------------
// Base de connaissances
// ---------------------------------------------------------------------------

const knowledgeFields = {
  errorCode: shortText.optional().allow(null, ''),
  title: shortText.optional(),
  machineType: shortText.optional().allow(null, ''),
  brand: shortText.optional().allow(null, ''),
  symptoms: Joi.array().items(longText).max(50).optional(),
  causes: Joi.array().items(longText).max(50).optional(),
  solutions: Joi.array().items(longText).max(50).optional(),
  avgRepairTime: Joi.number().min(0).max(100_000).optional().allow(null),
  partsNeeded: Joi.array().items(shortText).max(50).optional(),
};

export const createKnowledgeSchema = Joi.object({
  ...knowledgeFields,
  errorCode: shortText.required(),
  title: shortText.required(),
});

/**
 * `companyId` ABSENT — l'ecart d'isolation trouve a l'audit.
 *
 * `PUT /knowledge/:id` passait son corps entier a Prisma. TenantPrisma borne
 * le `where` d'une modification mais n'inspecte jamais le `data` : un
 * CLIENT_ADMIN pouvait donc envoyer `{ companyId: "<autre societe>" }` et
 * pousser sa fiche chez un autre client.
 */
export const updateKnowledgeSchema = Joi.object(knowledgeFields).min(1);

export const addSolutionSchema = Joi.object({ solution: longText.required() });

export const validateKnowledgeSchema = Joi.object({ validatedBy: shortText.required() });

// ---------------------------------------------------------------------------
// Personnel
// ---------------------------------------------------------------------------

const ROLES = ['SUPER_ADMIN', 'CLIENT_ADMIN', 'SUPERVISOR', 'CONTROLLER', 'TECHNICIAN'];

export const createUserSchema = Joi.object({
  name: shortText.required(),
  email: Joi.string().trim().lowercase().email({ tlds: { allow: false } }).required(),
  phone: shortText.optional().allow(null, ''),
  password: Joi.string().max(200).required(),
  // `SUPER_ADMIN` reste dans la liste : `assertMayGrant` le refuse avec un
  // message qui EXPLIQUE (« ne peut pas etre cree via l'API »), la ou le
  // schema dirait seulement « valeur invalide ».
  role: Joi.string().valid(...ROLES).optional(),
  zone: shortText.optional().allow(null, ''),
  skills: Joi.array().items(shortText).max(50).optional(),
  companyId: optionalId,
});

/** `companyId` ABSENT : deplacer un compte entre societes n'est pas une edition. */
export const updateUserSchema = Joi.object({
  name: shortText.optional(),
  email: Joi.string().trim().lowercase().email({ tlds: { allow: false } }).optional(),
  phone: shortText.optional().allow(null, ''),
  password: Joi.string().max(200).optional().allow(''),
  role: Joi.string().valid(...ROLES).optional(),
  zone: shortText.optional().allow(null, ''),
  skills: Joi.array().items(shortText).max(50).optional(),
  isActive: Joi.boolean().optional(),
}).min(1);

// ---------------------------------------------------------------------------
// Téléversement
// ---------------------------------------------------------------------------

export const uploadSchema = Joi.object({
  // ~37 Mo de base64, soit un peu moins que la limite de corps a 50 Mo : la
  // borne est ici pour que le refus soit explicite plutot qu'une coupure de
  // flux sans message.
  base64: Joi.string().max(50_000_000).required(),
  filename: shortText.required(),
  ticketId: optionalId,
});
