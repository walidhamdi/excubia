/**
 * VOCABULAIRES D'ÉTIQUETAGE — miroir de `apps/excubia-server/src/common/vocabularies.ts`.
 *
 * ⚠️ DETTE ASSUMÉE. Ces listes sont dupliquées. Aucun paquet partagé n'existe
 * dans ce dépôt (`apps/` seulement, pas de workspace), et le serveur reste la
 * seule autorité : une valeur hors liste est REFUSÉE (400), jamais rangée. Une
 * divergence ne corrompt donc pas les données — elle casse la soumission, ce
 * qui est le bon sens de l'échec. Un `GET /vocabularies` la supprimerait ; c'est
 * la voie retenue mais différée.
 *
 * RÈGLE ABSOLUE : `value` est ce qui part au serveur, `label` ne sert QU'À
 * l'affichage. Stocker un libellé à la place d'un code, c'est ce que faisait
 * l'écran précédent — il envoyait « Roulement » et « Réglage » en texte libre,
 * et deux orthographes suffisaient à scinder une classe d'apprentissage.
 */

export type Decision = 'TRUE_FAULT' | 'FALSE_ALARM'
export type ActionTakenCode = 'ReplacePart' | 'Repair' | 'Calibration' | 'Cleaning' | 'Reset' | 'Adjustment' | 'Other' | 'NotApplicable'
/**
 * Les deux réponses EXPLICITES qui remplacent le `null`.
 *
 * `Unknown`       le technicien a regardé et ne peut pas trancher.
 * `NotApplicable` la question ne se pose pas — posé par le SERVEUR sur une
 *                 fausse alerte, JAMAIS proposé au technicien.
 *
 * Un `null` ne disait pas laquelle des deux il signifiait. Pour un entraînement,
 * l'une est une observation et l'autre une donnée manquante.
 */
export type ExplicitNonAnswer = 'Unknown' | 'NotApplicable'

export type FaultTypeCode = 'BearingWear' | 'OverCurrent' | 'SensorFailure' | 'PacketLoss' | ExplicitNonAnswer
export type ComponentCode = 'MotorBearing' | 'Motor' | 'Applicator' | 'Sensor' | 'Cable' | 'Connector' | 'Other' | ExplicitNonAnswer
export type RootCauseCode =
  | 'Wear' | 'MechanicalBlockage' | 'ElectricalFault' | 'SensorFault'
  | 'ConnectionFault' | 'Misadjustment' | ExplicitNonAnswer
export type FalseAlarmReasonCode = 'SensorIssue' | 'MachineStopped' | 'EnvironmentNoise' | 'Other'

interface Choice<T> { value: T; label: string }

/** Le verdict. Deux issues, aucune pré-sélectionnée. */
export const DECISIONS: { value: Decision; label: string; hint: string; color: string }[] = [
  { value: 'TRUE_FAULT', label: '⚠️ Vraie panne', hint: 'La machine avait réellement un défaut', color: '#ef4444' },
  { value: 'FALSE_ALARM', label: '✅ Fausse alerte', hint: "La machine allait bien, l'alerte était injustifiée", color: '#10b981' },
]

/** Obligatoire sur une vraie panne : le geste, sans lequel l'historique n'apprend rien. */
export const ACTIONS_TAKEN: Choice<ActionTakenCode>[] = [
  { value: 'ReplacePart', label: 'Remplacement pièce' },
  { value: 'Repair', label: 'Réparation' },
  { value: 'Calibration', label: 'Calibration' },
  { value: 'Cleaning', label: 'Nettoyage' },
  { value: 'Reset', label: 'Reset' },
  { value: 'Adjustment', label: 'Réglage' },
  { value: 'Other', label: 'Autre' },
]

/**
 * OPTIONNEL même sur une vraie panne — c'est délibéré. Le technicien sait
 * souvent QUE c'était réel sans savoir POURQUOI, et une taxonomie devinée vaut
 * moins que pas de taxonomie : elle a l'air d'être une donnée.
 */
export const FAULT_TYPES: Choice<FaultTypeCode>[] = [
  { value: 'BearingWear', label: 'Usure roulement' },
  { value: 'OverCurrent', label: 'Surintensité' },
  { value: 'SensorFailure', label: 'Défaillance capteur' },
  { value: 'PacketLoss', label: 'Perte de paquets' },
  // Une réponse à part entière : « j'ai regardé, je ne peux pas trancher ».
  { value: 'Unknown', label: '❔ Indéterminé' },
]

/**
 * CAUSE RACINE. Vocabulaire tiré du domaine existant, valeur par valeur —
 * voir `common/vocabularies.ts` côté serveur, qui fait foi.
 */
export const ROOT_CAUSES: Choice<RootCauseCode>[] = [
  { value: 'Wear', label: 'Usure' },
  { value: 'MechanicalBlockage', label: 'Blocage mécanique' },
  { value: 'ElectricalFault', label: 'Défaut électrique' },
  { value: 'SensorFault', label: 'Défaut capteur' },
  { value: 'ConnectionFault', label: 'Défaut de connexion' },
  { value: 'Misadjustment', label: 'Déréglage' },
  { value: 'Unknown', label: '❔ Indéterminé' },
]

export const COMPONENTS: Choice<ComponentCode>[] = [
  { value: 'MotorBearing', label: 'Roulement moteur' },
  { value: 'Motor', label: 'Moteur' },
  { value: 'Applicator', label: 'Applicateur' },
  { value: 'Sensor', label: 'Capteur' },
  { value: 'Cable', label: 'Câblage' },
  { value: 'Connector', label: 'Connecteur' },
  { value: 'Other', label: 'Autre' },
  { value: 'Unknown', label: '❔ Indéterminé' },
]

/** Obligatoire sur une fausse alerte : c'est la seule chose qui la rend exploitable. */
export const FALSE_ALARM_REASONS: Choice<FalseAlarmReasonCode>[] = [
  { value: 'SensorIssue', label: 'Capteur défaillant' },
  { value: 'MachineStopped', label: 'Machine arrêtée / non déclarée' },
  { value: 'EnvironmentNoise', label: 'Environnement (choc, vibration externe)' },
  { value: 'Other', label: 'Autre' },
]

/** Libellés des valeurs explicites, pour le récapitulatif. */
export const NON_ANSWER_LABELS: Record<string, string> = {
  Unknown: '❔ Indéterminé',
  NotApplicable: '— Sans objet',
}

/**
 * QUEL CHAMP de la charge utile porte la mesure, par métrique.
 *
 * Les capteurs ne publient pas la même forme — c'est le contrat device, et il
 * n'a pas à plier pour l'écran :
 *   CURRENT   → { rms, value, unit }        une grandeur physique
 *   VIBRATION → { anomaly_score, unit }     un score déjà calculé par le boîtier
 *   TOWER     → { red, green, orange }      un état, pas une mesure
 *
 * TOWER est ABSENT de cette table, délibérément : il n'a pas de grandeur
 * scalaire, et en fabriquer une afficherait un nombre qui n'existe pas.
 *
 * Ce n'est PAS de la logique de seuil — les seuils viennent de
 * `detection.thresholds`, donc de `sensor-thresholds.ts` côté serveur, source
 * canonique unique. Ici on ne décide que d'où lire le nombre à montrer.
 */
const MEASUREMENT_KEYS: Record<string, string> = {
  CURRENT: 'value',
  VIBRATION: 'anomaly_score',
}

/**
 * La mesure à afficher, ou `undefined` si la métrique n'en porte pas.
 *
 * Fonction PURE et exportée : c'est la seule partie testable de cet écran, le
 * projet mobile n'ayant pas de harnais de rendu.
 */
export const measurementOf = (
  metric: string | undefined,
  data: Record<string, unknown> | undefined | null,
): number | undefined => {
  const cle = MEASUREMENT_KEYS[(metric ?? '').toUpperCase()]
  if (!cle || !data) return undefined
  const v = data[cle]
  return typeof v === 'number' ? v : undefined
}

/** Libellés lisibles des métriques, pour l'encart de contexte. */
export const METRIC_LABELS: Record<string, string> = {
  CURRENT: 'Courant', VIBRATION: 'Vibration', TOWER: 'Colonne lumineuse',
  VISION: 'Vision', TEMPERATURE: 'Température', FUSION: 'Fusion capteurs',
}
