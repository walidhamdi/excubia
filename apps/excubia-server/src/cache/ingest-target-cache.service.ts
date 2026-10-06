import { Injectable } from '@nestjs/common';
import { InvalidationBus } from '../redis/invalidation-bus';

/** Ce que l'ingestion MQTT doit savoir de l'emetteur d'une trame. */
export interface IngestTarget {
  machine: {
    id: string;
    companyId: string;
    name: string;
    learningMode: string;
    sleepMode: boolean;
  } | null;
  jetsonId: string | null;
}

/**
 * Filet de securite : une ecriture faite hors des services instrumentes (SQL
 * direct, seed, script) n'invalide rien ; elle est vue au plus tard apres ce
 * delai.
 */
const TTL_MS = 60_000;

/**
 * Borne du nombre d'identifiants retenus. Les absents sont mis en cache aussi
 * (un emetteur inconnu repete sa trame toutes les 2 s) : sans borne, un
 * publieur qui invente des topics ferait grossir la table indefiniment.
 */
const MAX_ENTRIES = 5_000;

/**
 * Resolution identifiant de topic → boitier + machine, pour l'ingestion MQTT.
 *
 * ═══ POURQUOI UN CACHE ═══
 *
 * `resolveTarget` tourne a CHAQUE trame — environ toutes les 2 s par capteur
 * et par machine — et son repli par nom (`contains`, insensible a la casse)
 * ne peut pas utiliser d'index. C'etait la requete la plus frequente du
 * serveur, pour une reponse qui ne change qu'a une action d'administration.
 *
 * ═══ POURQUOI EN MEMOIRE, ET PAS DANS REDIS ═══
 *
 * L'ingestion est un consommateur UNIQUE (voir
 * docs/performance-and-scaling.md §4) : la table vit la ou on la lit, sans
 * aller-retour reseau par trame. Le bus d'invalidation (`InvalidationBus`)
 * DIFFUSE seulement le vidage, pour qu'une ecriture faite par un autre
 * replica de l'API vide aussi la table du processus qui ingere.
 *
 * ═══ POURQUOI TOUT VIDER ═══
 *
 * La valeur porte `learningMode` et `sleepMode`, que lisent les gardes qui
 * taisent une machine en rodage ou en sommeil. Une entree perimee, c'est un
 * ordre ouvert sur une machine qu'on vient d'endormir. Retrouver les cles
 * touchees par une ecriture (matricule du boitier ET nom de la machine, pour
 * le repli) serait fragile ; tout vider est trivial, toujours juste, et ces
 * ecritures sont rares devant le debit des trames.
 *
 * REGLE : toute ecriture de `Jetson.matricule`, `Jetson.machineId`, ou de
 * `Machine.name/companyId/learningMode/sleepMode`, et toute creation ou
 * suppression de boitier ou de machine, appelle `invalidateAll()` APRES
 * l'ecriture.
 */
@Injectable()
export class IngestTargetCache {
  private readonly entries = new Map<
    string,
    { value: IngestTarget; expiresAt: number }
  >();
  /**
   * Incremente a chaque invalidation. Une lecture en base commencee AVANT une
   * invalidation et terminee APRES ne doit pas reinstaller sa valeur perimee :
   * `resolve` ne stocke que si la generation n'a pas bouge entre-temps.
   */
  private generation = 0;
  constructor(private readonly bus: InvalidationBus) {
    // Une ecriture faite sur un AUTRE replica vide aussi cette table ; et une
    // coupure du bus (messages perdus) la vide par prudence.
    bus.on('ingest-targets', () => this.clearLocal());
    bus.onResync(() => this.clearLocal());
  }

  /** Lit la table ; a defaut, charge, retient et renvoie. */
  async resolve(
    identifier: string,
    loader: () => Promise<IngestTarget>,
  ): Promise<IngestTarget> {
    const hit = this.entries.get(identifier);
    if (hit && hit.expiresAt > Date.now()) return hit.value;

    const generation = this.generation;
    const value = await loader();
    if (generation === this.generation) {
      if (this.entries.size >= MAX_ENTRIES) this.entries.clear();
      this.entries.set(identifier, { value, expiresAt: Date.now() + TTL_MS });
    }
    return value;
  }

  /**
   * Vide la table ici et sur tous les processus. Ne leve jamais : une
   * diffusion perdue laisse les autres processus perimes au plus TTL_MS, ce
   * qui est la borne du defaut — pas une raison d'echouer l'ecriture.
   */
  async invalidateAll(): Promise<void> {
    await this.bus.publish('ingest-targets');
  }

  private clearLocal() {
    this.generation++;
    this.entries.clear();
  }
}
