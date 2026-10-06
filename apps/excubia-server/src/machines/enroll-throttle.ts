/**
 * Plafond des deux routes d'enrolement (`/machines/register`, `/jetsons/enroll`).
 *
 * Elles sont publiques et authentifiees par un SECRET partage : sans plafond
 * dedie, seul le defaut (300/min et par IP) bornait les essais sur ce secret.
 * 30/min laisse enroler d'un coup un lot de boitiers qui redemarrent derriere
 * la meme IP d'usine, et divise par dix le debit d'une attaque.
 */
export const ENROLL_THROTTLE = { auth: { limit: 30, ttl: 60_000 } };

/**
 * Plafond de `POST /jetsons/claim`. Le code d'appairage fait ~40 bits : a
 * 10 essais/min, l'enumerer prendrait des millenaires, et un admin qui
 * se trompe deux ou trois fois n'est pas gene.
 */
export const CLAIM_THROTTLE = { auth: { limit: 10, ttl: 60_000 } };
