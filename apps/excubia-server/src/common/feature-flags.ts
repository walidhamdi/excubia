/**
 * Interrupteurs de fonctionnalites — un seul endroit, pour que « rallumer »
 * soit une decision et non une chasse.
 */

/**
 * Notifications temps reel (cloche du dashboard). ALLUMEES par defaut, mais
 * pour une seule chose : un ordre de reparation CRITICAL, au FRONT montant
 * (une fois par ordre, a sa creation) — `escalation:triggered`, voir
 * `EventsGateway.emitNewTicket`. Le push (Expo) etant reel, l'alerte arrive.
 *
 * Pour couper : `NOTIFICATIONS_ENABLED=false` dans l'environnement.
 *
 * Les alertes de boitier (`device:detected`, `device:offline`) restent
 * COUPEES derriere `DEVICE_NOTIFICATIONS_ENABLED` (opt-in, `=true`), pour la
 * raison ci-dessous : elles n'interrompent personne utilement.
 *
 * Historique — pourquoi elles avaient ete coupees : du bruit pur. La sonde de decouverte
 * re-emet `device:offline` a CHAQUE tick de 30 s pour chaque boitier muet —
 * elle ne memorise pas qu'elle l'a deja signale. Avec un parc de six boitiers
 * dont plusieurs a l'arret, le panneau se remplissait de « Jetson hors ligne »
 * jusqu'a noyer tout le reste. Une notification qu'on apprend a ignorer est
 * pire qu'aucune notification.
 *
 * Ce qui N'EST PAS coupe : la detection de presence elle-meme. Un boitier hors
 * ligne reste visible dans la Flotte et sur la machine — on retire l'alerte,
 * pas l'information.
 *
 * Sites gardes marques `NOTIF-DISABLED` (`grep -rn "NOTIF-DISABLED" src/`).
 * Rallumer `DEVICE_NOTIFICATIONS_ENABLED` rallume aussi ce spam : la sonde ne
 * memorise toujours pas l'etat hors ligne.
 */
export const NOTIFICATIONS_ENABLED = process.env.NOTIFICATIONS_ENABLED !== 'false';
export const DEVICE_NOTIFICATIONS_ENABLED = process.env.DEVICE_NOTIFICATIONS_ENABLED === 'true';
