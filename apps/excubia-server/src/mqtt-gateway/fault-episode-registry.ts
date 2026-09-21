import { Injectable } from '@nestjs/common';

/**
 * Suit l'etat de panne de chaque couple (machine, metrique).
 *
 * Un ordre de reparation doit correspondre a un EPISODE — un passage sous
 * seuil puis au-dessus —, pas a une lecture ni a une machine.
 *
 * Les deux erreurs symetriques que ce registre evite :
 *   - un ordre par LECTURE : un defaut de 30 s echantillonne toutes les 2 s en
 *     produirait quinze pour un seul incident ;
 *   - un ordre par MACHINE tant qu'il reste ouvert : la deuxieme panne de la
 *     journee disparaissait purement et simplement, ce qui est pire — on ne
 *     supprime pas du bruit, on perd un fait.
 *
 * La cle est (machine, metrique) et non la machine seule : un surcourant et
 * une tour rouge sont deux constats differents, chacun merite son ordre.
 *
 * Etat en MEMOIRE, comme le reste des chemins MQTT : un redemarrage repart de
 * `NORMAL`, et la premiere lecture en panne rouvre un episode. C'est le
 * comportement sur : au pire un ordre de plus, jamais un fait perdu.
 */
export type EpisodeTransition =
  /** Front montant NORMAL -> EN_PANNE : c'est ici, et seulement ici, qu'on ouvre. */
  | 'opened'
  /** Toujours en panne, meme episode : rien a creer. */
  | 'ongoing'
  /** Front descendant EN_PANNE -> NORMAL : l'episode se termine. */
  | 'cleared'
  /** Etait normal, reste normal. */
  | 'idle';

interface Episode {
  /** Debut de l'episode en cours, ou null si la metrique est normale. */
  faultedSince: number | null;
  /** Fin du dernier episode, pour l'anti-rebond. */
  endedAt: number | null;
}

@Injectable()
export class FaultEpisodeRegistry {
  /**
   * Anti-rebond : une metrique qui repasse sous le seuil puis le refranchit
   * dans cette fenetre poursuit le MEME episode.
   *
   * Sans cela, une valeur qui oscille autour du seuil — le cas normal d'un
   * capteur bruite juste a la limite — ouvrirait un ordre a chaque
   * traversee. La panne n'a pas cesse parce qu'une mesure est repassee de
   * l'autre cote pendant deux secondes.
   */
  private static readonly REARM_COOLDOWN_MS = 30_000;

  private readonly episodes = new Map<string, Episode>();

  /**
   * Enregistre une lecture et dit ce qu'elle change.
   *
   * A appeler a CHAQUE lecture, en panne ou non : c'est le retour a la normale
   * qui ferme l'episode, donc qui rend le suivant possible.
   */
  observe(
    machineId: string,
    metric: string,
    faulted: boolean,
    now: number = Date.now(),
  ): EpisodeTransition {
    const key = `${machineId}:${metric}`;
    const episode = this.episodes.get(key) ?? { faultedSince: null, endedAt: null };

    if (faulted) {
      if (episode.faultedSince !== null) return 'ongoing';

      // Front montant. Sauf s'il suit de peu une fin d'episode : c'est alors
      // une oscillation, pas une nouvelle panne.
      const rebound =
        episode.endedAt !== null &&
        now - episode.endedAt < FaultEpisodeRegistry.REARM_COOLDOWN_MS;

      episode.faultedSince = rebound ? episode.endedAt : now;
      episode.endedAt = null;
      this.episodes.set(key, episode);
      return rebound ? 'ongoing' : 'opened';
    }

    if (episode.faultedSince === null) return 'idle';

    episode.faultedSince = null;
    episode.endedAt = now;
    this.episodes.set(key, episode);
    return 'cleared';
  }

  /**
   * Cette metrique est-elle actuellement en panne ?
   *
   * Le `?? null` n'est pas cosmetique : sur une cle absente, `?.faultedSince`
   * vaut `undefined`, et `undefined !== null` est VRAI — une machine dont on
   * n'a jamais rien vu se serait declaree en panne.
   */
  isFaulted(machineId: string, metric: string): boolean {
    return (this.episodes.get(`${machineId}:${metric}`)?.faultedSince ?? null) !== null;
  }

  /**
   * Cette metrique a-t-elle ete en panne A UN MOMENT depuis `since` ?
   *
   * `isFaulted` ne suffit pas a dedupliquer le chemin ML, et l'ecart est
   * STRUCTUREL, pas un cas limite. Les fenetres du modele durent 60 s et ne
   * ferment qu'une fois ce bord depasse : son verdict arrive donc ~60 s apres
   * le debut du defaut, la ou le detecteur a seuils tranche des la premiere
   * trame. Sur le surcourant rejoue — 12 A pendant 50 s — l'episode `CURRENT`
   * est DEJA CLOS quand le modele parle. `isFaulted` repondrait « non » et on
   * ouvrirait un second ordre pour la meme panne.
   *
   * La question juste n'est pas « est-ce en panne maintenant » mais « le seuil
   * couvrait-il deja la periode que le modele vient de juger ».
   */
  wasFaultedSince(machineId: string, metric: string, since: number): boolean {
    const episode = this.episodes.get(`${machineId}:${metric}`);
    if (episode === undefined) return false;
    // Encore en panne : la couverture est acquise quelle que soit `since`.
    if (episode.faultedSince !== null) return true;
    return episode.endedAt !== null && episode.endedAt >= since;
  }

  /**
   * La machine a-t-elle AU MOINS UNE metrique en panne ?
   *
   * Ce que la ligne de temps des etats appelle `ERROR` est DEFINI par cette
   * methode, et c'est deliberе : la categorie herite ainsi de l'anti-rebond de
   * 30 s ci-dessus, sans introduire une seconde constante qui pourrait en
   * diverger.
   *
   * La difference est mesuree, pas theorique. Rejouer `Machine.status` sur le
   * flux d'evenements de MA-SK-02 donne 155 periodes `ERROR` durant TOUTES
   * moins de 2 s — parce que CURRENT et TOWER ecrivent le meme champ toutes
   * les 2 s et se recouvrent. Les memes donnees vues par ce registre donnent
   * 7 episodes de 48 a 54 s, qui sont les vraies pannes. Un filtre de duree
   * pose apres coup sur le premier flux n'en garderait AUCUNE.
   *
   * Corollaire : la ligne de temps ne peut jamais contredire les ordres de
   * reparation, puisque les deux sortent d'ici.
   */
  anyFaulted(machineId: string): boolean {
    const prefix = `${machineId}:`;
    for (const [key, episode] of this.episodes) {
      if (key.startsWith(prefix) && episode.faultedSince !== null) return true;
    }
    return false;
  }

  /**
   * Reset manuel (bouton « Reinitialiser / Acquitter »): clot tout episode
   * ouvert de la machine comme un retour a la normale — SANS minuterie. L'etat
   * suit toujours les lectures : si le device emet encore la panne, la prochaine
   * lecture en bande rouvre un episode. On conserve `endedAt` pour l'anti-rebond,
   * donc une re-emission immediate (<30 s) reste le MEME episode (pas de doublon).
   */
  acknowledge(machineId: string, now: number = Date.now()): void {
    for (const [key, episode] of this.episodes) {
      if (key.startsWith(`${machineId}:`) && episode.faultedSince !== null) {
        episode.faultedSince = null;
        episode.endedAt = now;
      }
    }
  }

  /** Oublie une machine — a la suppression, pour ne rien laisser trainer. */
  forget(machineId: string): void {
    for (const key of this.episodes.keys()) {
      if (key.startsWith(`${machineId}:`)) this.episodes.delete(key);
    }
  }
}
