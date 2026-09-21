import type {
  ActionTakenCode, ComponentCode, Decision, FalseAlarmReasonCode, FaultTypeCode, RootCauseCode,
} from '../constants/labeling.constants'

/**
 * L'état du formulaire d'intervention.
 *
 * `decision: null` EST le changement le plus important de ce lot. L'ancien état
 * initialisait `feedbackType: 'TRUE_POSITIVE'` : le formulaire arrivait avec la
 * réponse « vraie panne » déjà cochée. Une réponse pré-remplie n'est pas une
 * réponse — elle biaise la distribution des étiquettes vers la classe positive,
 * et c'est exactement le biais qu'on ne peut plus détecter après coup.
 *
 * Les champs de chaque branche sont VIDÉS quand la décision change : le serveur
 * refuse (`Joi.forbidden()`) un `faultType` accompagnant une fausse alerte, et
 * un résidu invisible produirait un 400 incompréhensible pour le technicien.
 */
export type InterventionFormState = {
  decision: Decision | null

  /** Branche VRAIE PANNE. */
  actionTaken: ActionTakenCode | null   // obligatoire
  faultType: FaultTypeCode | null       // OBLIGATOIRE depuis ce lot
  component: ComponentCode | null       // optionnel — le serveur comble par `Unknown`
  rootCause: RootCauseCode | null       // optionnel — idem

  /** Branche FAUSSE ALERTE. */
  falseAlarmReason: FalseAlarmReasonCode | null   // obligatoire

  /** Contexte libre — jamais lu par un entraînement. */
  comment: string
  photo: string
  audio?: string
}

export const INITIAL_INTERVENTION_FORM: InterventionFormState = {
  decision: null,
  actionTaken: null,
  faultType: null,
  component: null,
  rootCause: null,
  falseAlarmReason: null,
  comment: '',
  photo: '',
}

/**
 * Le formulaire est-il envoyable ? Une seule définition, lue par l'écran ET par
 * le hook — le bouton et le garde-fou ne peuvent pas diverger.
 *
 * `faultType` est OBLIGATOIRE sur une vraie panne depuis ce lot. Le serveur
 * l'exige aussi (`Joi.required()`) : une règle que seul le client applique n'en
 * est pas une, et un binaire mobile ancien la contournerait.
 */
export const isInterventionComplete = (f: InterventionFormState): boolean => {
  if (f.decision === 'TRUE_FAULT') return !!f.actionTaken && !!f.faultType
  if (f.decision === 'FALSE_ALARM') return !!f.falseAlarmReason
  return false
}
