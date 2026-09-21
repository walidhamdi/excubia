/**
 * Interrupteurs de fonctionnalites — un seul endroit, pour que « rallumer »
 * soit une decision et non une chasse.
 */

/**
 * Notifications temps reel (cloche du dashboard). COUPEES par defaut.
 *
 * Pourquoi : elles etaient devenues du bruit pur. La sonde de decouverte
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
 * Pour rallumer : `NOTIFICATIONS_ENABLED=true` dans l'environnement. Tout le
 * code est en place, garde par ce drapeau et marque `NOTIF-DISABLED` pour etre
 * retrouvable (`grep -rn "NOTIF-DISABLED" src/`).
 *
 * TODO(notifications) : avant de rallumer tel quel, ne notifier que ce qui
 * merite d'interrompre quelqu'un — un ordre CRITICAL, pas un boitier hors
 * ligne. Et memoriser l'etat cote sonde pour n'emettre qu'au FRONT montant.
 */
export const NOTIFICATIONS_ENABLED = process.env.NOTIFICATIONS_ENABLED === 'true';
