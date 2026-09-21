/**
 * VOCABULAIRES CONTROLES de l'etiquetage terrain.
 *
 * POURQUOI CE FICHIER EXISTE. Ces listes etaient jusqu'ici ecrites en dur dans
 * l'ecran mobile et stockees en texte libre. Deux orthographes divergentes
 * suffisent alors a scinder une classe d'apprentissage en deux, sans que rien
 * ne le signale — « Roulement » et « roulement » deviennent deux pannes
 * differentes pour un modele.
 *
 * SOURCE UNIQUE, et c'est le point : le validateur Joi ET le mappeur qui ecrit
 * en base lisent les memes constantes. Une liste dupliquee entre les deux
 * finirait par diverger, et le jour ou elle diverge c'est le validateur qui
 * gagne — donc une valeur acceptee que le mappeur ne sait pas traduire.
 *
 * LE SERVEUR FAIT FOI. Le mobile recopie ces listes ; une valeur hors liste est
 * REFUSEE (400), jamais rangee telle quelle. C'est ce qui garantit que la
 * colonne ne se remplit pas de variations humaines.
 */

/**
 * La question, et elle seule. `PREVENTIVE` n'y figure pas : le contrat retenu
 * ne propose que deux issues au technicien. Le membre reste dans l'enum
 * Prisma `FeedbackType` pour les lignes historiques — on ne detruit rien —,
 * mais aucune ligne neuve ne le portera.
 */
/**
 * LES DEUX REPONSES EXPLICITES, communes aux champs structures.
 *
 * Elles remplacent le `null`, qui ne disait pas s'il signifiait « examine, je
 * ne sais pas » ou « personne n'a repondu ». Pour un entrainement, la premiere
 * est une OBSERVATION et la seconde une DONNEE MANQUANTE — les confondre revient
 * a inventer des etiquettes.
 *
 * `Unknown`       le technicien a regarde et ne peut pas trancher.
 * `NotApplicable` la question ne se pose pas (typiquement : fausse alerte).
 */
export const EXPLICIT_NON_ANSWERS = ['Unknown', 'NotApplicable'] as const;
export const UNKNOWN = 'Unknown';
export const NOT_APPLICABLE = 'NotApplicable';

export const DECISIONS = ['TRUE_FAULT', 'FALSE_ALARM'] as const;
export type Decision = (typeof DECISIONS)[number];

/**
 * POURQUOI la fausse alerte. Champ SEPARE du verdict, et c'est le coeur de la
 * normalisation : `FeedbackType` confondait jusqu'ici deux questions
 * orthogonales — quel verdict, et quelle cause — en un seul enum a six
 * valeurs. C'est exactement ce qui rendait impossible sa projection sur les
 * trois valeurs de `ValidationLabel`.
 *
 * Separes, les deux vocabulaires cessent d'etre concurrents : l'un devient la
 * normalisation de l'autre, et la conversion est une BIJECTION.
 */
export const FALSE_ALARM_REASONS = [
  'SensorIssue',
  'MachineStopped',
  'EnvironmentNoise',
  'Other',
] as const;
export type FalseAlarmReason = (typeof FALSE_ALARM_REASONS)[number];

/**
 * Nature de la panne. Reprend a l'identique l'enum Prisma `FaultType`, qui
 * existait deja et n'a JAMAIS ete renseigne : l'API l'acceptait, mais aucun
 * chemin mobile ne permettait de l'envoyer.
 *
 * Toute divergence avec `enum FaultType` du schema ferait echouer l'ecriture a
 * l'execution — Prisma refuse une valeur hors enum.
 */
export const FAULT_TYPES = [
  'BearingWear',
  'OverCurrent',
  'SensorFailure',
  'PacketLoss',
  ...EXPLICIT_NON_ANSWERS,
] as const;
export type FaultTypeCode = (typeof FAULT_TYPES)[number];

/**
 * Composant mis en cause.
 *
 * `Applicator` figure dans la liste alors qu'il ne figurait pas dans le contrat
 * propose : l'applicateur est un organe reel des sertisseuses KOMAX, et les
 * lignes deja en base le nomment. L'omettre aurait force les techniciens vers
 * `Other` sur un cas courant.
 *
 * RESIDU HISTORIQUE CONNU : deux lignes portent la valeur francaise
 * « Applicateur », ecrite avant ce lot. Elles ne sont PAS reecrites — aucune
 * migration dans ce lot — et demanderont une correspondance a l'analyse.
 */
export const COMPONENTS = [
  'MotorBearing',
  'Motor',
  'Applicator',
  'Sensor',
  'Cable',
  'Connector',
  'Other',
  ...EXPLICIT_NON_ANSWERS,
] as const;
export type ComponentCode = (typeof COMPONENTS)[number];

/**
 * Geste effectue. Alimente `RepairOrder.actionTaken` — colonne TYPEE qui
 * existait depuis l'origine et n'etait ecrite par AUCUN chemin : le choix
 * structure de l'ecran etait concatene en texte libre dans `report` avant
 * d'etre envoye.
 */
export const ACTIONS_TAKEN = [
  'ReplacePart',
  'Repair',
  'Calibration',
  'Cleaning',
  'Reset',
  'Adjustment',
  'Other',
  // `Unknown` n'a pas de sens ici : sur une vraie panne, une action a ete
  // faite ou non. Seul `NotApplicable` est admis — pose par le SERVEUR sur la
  // branche fausse alerte, jamais propose au technicien.
  'NotApplicable',
] as const;

/**
 * CAUSE RACINE constatee.
 *
 * Vocabulaire derive de ce qui EXISTE DEJA dans le domaine, valeur par valeur :
 *   Wear               ← FaultType.BearingWear · terme « usure » dans le code
 *   MechanicalBlockage ← terme « blocage » · action `Cleaning`
 *   ElectricalFault    ← FaultType.OverCurrent · composants Cable, Motor
 *   SensorFault        ← FaultType.SensorFailure · FeedbackType.FALSE_POSITIVE_SENSOR
 *   ConnectionFault    ← FaultType.PacketLoss · composants Connector, Cable
 *   Misadjustment      ← actions `Calibration` et `Adjustment`
 *
 * `External` (« caillou, choc » de FALSE_POSITIVE_ENV) a ete ECARTE : ce
 * concept appartient au vocabulaire des FAUSSES ALERTES, et l'admettre sur la
 * branche « vraie panne » ferait se recouvrir deux axes distincts.
 */
export const ROOT_CAUSES = [
  'Wear',
  'MechanicalBlockage',
  'ElectricalFault',
  'SensorFault',
  'ConnectionFault',
  'Misadjustment',
  ...EXPLICIT_NON_ANSWERS,
] as const;
export type RootCauseCode = (typeof ROOT_CAUSES)[number];
export type ActionTakenCode = (typeof ACTIONS_TAKEN)[number];

/**
 * Version du PROTOCOLE DE SAISIE HUMAINE.
 *
 * A ne pas confondre avec `ValidationRequest.policyVersion`, qui versionne les
 * SEUILS du classifieur. Celle-ci versionne la facon dont on interroge le
 * technicien : ordre des questions, valeur par defaut, vocabulaires proposes.
 *
 * Sans elle, le changement de protocole introduit par ce lot — plus de reponse
 * pre-cochee, listes fermees — serait invisible dans les donnees, et deux
 * populations d'etiquettes non comparables se melangeraient en silence.
 */
export const LABEL_PROTOCOL_VERSION = 'v2';

/**
 * `decision` x `falseAlarmReason` → `FeedbackType`.
 *
 * Le sens de lecture importe : on RECOMPOSE l'enum historique a partir des deux
 * champs normalises, on ne le decompose pas. Les lignes deja en base restent
 * lisibles, et les nouvelles restent projetables sur `ValidationLabel`.
 */
export const feedbackTypeFor = (
  decision: Decision,
  reason?: FalseAlarmReason | null,
): string => {
  if (decision === 'TRUE_FAULT') return 'TRUE_POSITIVE';
  switch (reason) {
    case 'SensorIssue':
      return 'FALSE_POSITIVE_SENSOR';
    case 'MachineStopped':
      return 'FALSE_POSITIVE_STOP';
    case 'EnvironmentNoise':
      return 'FALSE_POSITIVE_ENV';
    default:
      return 'FALSE_POSITIVE_OTHER';
  }
};

/** `decision` → `ValidationLabel`. L'etiquette ML proprement dite. */
export const validationLabelFor = (decision: Decision): 'REAL_FAULT' | 'FALSE_ALARM' =>
  decision === 'TRUE_FAULT' ? 'REAL_FAULT' : 'FALSE_ALARM';
