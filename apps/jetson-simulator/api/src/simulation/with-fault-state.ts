import { faultStateAt, type FaultPlan, type FaultState } from './fault-schedule';

/**
 * Enrichit un capteur de sa phase de panne courante.
 *
 * DERIVE, jamais stocke — meme principe que le statut des boitiers cote
 * Excubia. Une colonne « en panne » devrait etre remise a jour par un minuteur ;
 * si ce minuteur rate un tour, la colonne ment. Le calcul, lui, est juste a
 * chaque lecture, y compris apres un redemarrage du simulateur.
 *
 * C'est ce qui alimente le compte a rebours affiche : le navigateur n'a rien a
 * calculer ni a synchroniser, il lit ce que le serveur deduit de son horloge.
 */
export const withFaultState = <T extends FaultPlan>(sensor: T): T & { fault: FaultState } => ({
  ...sensor,
  fault: faultStateAt(sensor),
});
