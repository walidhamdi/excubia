import { isJetsonOnline } from '../jetsons/jetson-status';
/**
 * Projections d'une machine — partagees entre la lecture HTTP et la diffusion
 * temps reel.
 *
 * Pourquoi un fichier a part : le gateway MQTT emettait `machine:update` avec
 * un `findUnique` SANS include, pendant que `GET /machines` renvoyait la
 * machine avec son boitier, sa zone et ses techniciens. Le dashboard remplacant
 * l'objet a la reception, chaque mesure publiee effacait a l'ecran le boitier
 * lie, la zone et les techniciens — le binding etait intact en base, c'est la
 * projection qui etait incomplete.
 *
 * Deux constantes plutot qu'une : la difference entre elles est un choix,
 * pas un oubli.
 */

/**
 * Boitier vu depuis la machine qu'il surveille.
 *
 * Les deux dates de presence et le heartbeat sont inclus pour que l'UI puisse
 * dire « en ligne / hors ligne, vu il y a 12 s » sans un appel par ligne de
 * table. La presence appartient au boitier — on l'expose la ou on lit la
 * machine, plutot que de la faire deviner depuis une IP connue.
 */
export const JETSON_ON_MACHINE = {
  id: true,
  matricule: true,
  label: true,
  lastKnownIp: true,
  lastHeartbeatAt: true,
  lastSeenAt: true,
  heartbeat: {
    select: {
      status: true,
      lastSeenAt: true,
      uptimeSeconds: true,
      cpuTempC: true,
      cpuPercent: true,
      memoryPercent: true,
      camerasConfigured: true,
      ocrActive: true,
    },
  },
} as const;

/** Relations que l'interface AFFICHE : zone, boitier (+ presence), techniciens. */
const DISPLAY_RELATIONS = {
  assignedZone: { select: { id: true, name: true } },
  jetson: { select: JETSON_ON_MACHINE },
  technicians: {
    select: { technician: { select: { id: true, name: true, email: true } } },
  },
  /**
   * La periode d'etat OUVERTE — l'amorcage de l'affichage temps reel.
   *
   * Le socket `machine:state` porte les CHANGEMENTS ; il ne dit rien a un
   * onglet qui vient de s'ouvrir. Sans cette relation il faudrait un second
   * aller-retour vers `/downtime`, ou l'ecran afficherait `Machine.status`
   * jusqu'au premier changement — donc la colonne qui ne connait ni
   * `TELEMETRY_LOSS` ni `SLEEP`, et dont c'est tout le probleme.
   *
   * L'index unique partiel garantit qu'il n'y en a jamais plus d'une.
   */
  stateSpans: {
    where: { endedAt: null },
    take: 1,
    select: {
      category: true,
      startedAt: true,
      reasonSource: true,
      reasonCode: true,
    },
  },
} as const;

/**
 * Ajoute `online` au boitier d'une machine.
 *
 * La presence se calcule ICI, une fois, avec le seuil du registre. Le
 * dashboard la recalculait de son cote avec sa propre constante (2 minutes en
 * dur) : c'etait la QUATRIEME definition de « hors ligne », et celle qui
 * s'affichait. Une valeur qu'on peut deduire a deux endroits finit par y etre
 * deduite differemment.
 */
export const withJetsonPresence = <T extends { jetson?: unknown | null }>(
  machine: T,
  thresholdFor: (jetsonId: string) => number,
): T => {
  const jetson = machine.jetson as
    | { id: string; lastHeartbeatAt: Date | null; lastSeenAt: Date | null }
    | null
    | undefined;
  if (!jetson) return machine;
  return {
    ...machine,
    jetson: {
      ...jetson,
      online: isJetsonOnline(jetson as never, Date.now(), thresholdFor(jetson.id)),
    },
  };
};

/**
 * Lecture HTTP : les relations affichees — SANS les collections historiques.
 *
 * `tickets` et `events` y figuraient, sans borne : chaque machine embarquait
 * TOUS ses evenements. Sur la base de demo, `GET /machines` pesait 79 Mo et
 * mettait 10 a 13 s, et `GET /machines/:id` payait le meme prix pour une
 * seule machine. Aucun client ne les lisait (dashboard React, mobile,
 * dashboard Angular) : les ordres et les releves ont leurs propres endpoints,
 * pagines (`/repair-orders?machineId`, `/machines/:id/timeline`, `/events`).
 */
export const MACHINE_VIEW = DISPLAY_RELATIONS;

/**
 * Diffusion temps reel : les memes relations AFFICHEES, sans `events` ni
 * `tickets`.
 *
 * Ce n'est pas un raccourci. Un boitier publie toutes les 2 s ; embarquer
 * l'historique complet a chaque emission ferait transiter des milliers de
 * lignes par minute et par machine (1 446 evenements sur une seule machine
 * ici) pour des tableaux que le dashboard ne lit jamais depuis cet objet — il
 * tient ses evenements et ses ordres dans des listes separees, alimentees par
 * `event:new` et `ticket:*`.
 *
 * L'omission est sans danger parce que le dashboard FUSIONNE les mises a jour
 * au lieu de remplacer l'objet : un champ absent conserve sa valeur, seul un
 * `null` explicite (un detachement, par exemple) efface.
 */
export const MACHINE_REALTIME_VIEW = DISPLAY_RELATIONS;
