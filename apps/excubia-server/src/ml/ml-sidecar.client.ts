import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { FEATURE_COLUMNS, FeatureVector } from './window-features';

export interface ScoreResponse {
  anomaly_score: number;
  threshold: number;
  alert: boolean;
  model: string;
  model_version: string;
  sensor: string;
  feature_columns: string[];
}

/**
 * Ce que le sidecar dit de LUI-MEME (`GET /v1/meta`).
 *
 * Tout est optionnel sauf `model_version` : les manifests des versions
 * successives ne portent pas les memes cles (`v2-current-demo` n'a pas de
 * `measured_detection`, par exemple). Un champ manquant doit donner « inconnu »
 * en bout de chaine, jamais un plantage de la page de metriques.
 */
export interface SidecarMeta {
  model_version: string;
  model?: string;
  sensor?: string;
  threshold?: number;
  alert_quantile?: number;
  trained_on?: string;
  provenance_warning?: string;
  /** Injections synthetiques, PAS un rappel. Rendu tel quel, prose comprise. */
  measured_detection?: Record<string, string>;
  n_train_windows?: number;
  n_eval_windows?: number;
  feature_columns?: string[];
  train_machines?: string[];
  sklearn_version?: string;
}

/**
 * Le client du sidecar de scoring.
 *
 * `fetch` global nu et `AbortController`, copie du style maison — voir
 * `jetsons/device-discovery.service.ts:190-202`. Le depot n'a ni axios, ni
 * `@nestjs/axios`, ni node-fetch, et les deux seuls appels sortants existants
 * (decouverte de boitiers, push Expo) suivent ce patron. `bullmq` est declare
 * dans package.json sans aucun import, et le compose rejette deja Redis comme
 * « infrastructure morte » : ajouter une file pour un appel HTTP de 2 s en
 * fire-and-forget serait de l'infrastructure pour rien.
 */
@Injectable()
export class MlSidecarClient {
  private readonly logger = new Logger(MlSidecarClient.name);

  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  /**
   * DISJONCTEUR. Sans lui, un sidecar arrete produit une requete avortee par
   * machine toutes les 10 s, indefiniment, et une ligne de log a chaque fois.
   * Le journal devient illisible exactement au moment ou on en a besoin.
   */
  private static readonly FAILURES_BEFORE_OPEN = 5;
  private static readonly OPEN_FOR_MS = 60_000;
  private consecutiveFailures = 0;
  private openUntil = 0;

  constructor(config: ConfigService) {
    this.baseUrl = (config.get<string>('ml.sidecarUrl') ?? '').replace(/\/+$/, '');
    this.timeoutMs = config.get<number>('ml.timeoutMs') ?? 2000;
  }

  /**
   * Score une fenetre, ou LEVE.
   *
   * Lever est le contrat : l'appelant traduit toute erreur en « pas de score
   * pour cette fenetre », ecrit la ligne avec un score nul et continue. Rendre
   * une valeur par defaut ici fabriquerait un score, ce qui est exactement ce
   * que le mode fail-closed interdit.
   */
  async score(features: FeatureVector): Promise<ScoreResponse> {
    if (Date.now() < this.openUntil) {
      throw new Error('sidecar ML : disjoncteur ouvert');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}/v1/score`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Serialise explicitement dans l'ORDRE DU CONTRAT plutot que de passer
        // l'objet tel quel. L'ordre JSON n'a aucune importance pour le sidecar,
        // qui lit par nom — mais un corps construit champ par champ echoue a la
        // compilation si une feature est renommee, la ou un spread passerait.
        body: JSON.stringify(
          Object.fromEntries(FEATURE_COLUMNS.map((c) => [c, features[c]])),
        ),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`sidecar ML : HTTP ${response.status}`);
      }
      const body = (await response.json()) as ScoreResponse;
      this.onSuccess();
      return body;
    } catch (error) {
      this.onFailure(error);
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /** `false` des que le sidecar ne peut pas servir — 503 inclus. */
  async healthy(): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}/health`, {
        signal: controller.signal,
      });
      return response.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Le manifest servi, ou `null` — ne LEVE jamais et ne touche PAS au
   * disjoncteur.
   *
   * Volontairement hors du compteur d'echecs : le disjoncteur appartient au
   * chemin de scoring, ou il protege le journal d'une ligne par machine toutes
   * les 10 s. Une page de metriques rafraichie a la main ne doit pas pouvoir
   * l'ouvrir et faire taire le scoring reel pendant 60 s.
   */
  async meta(): Promise<SidecarMeta | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}/v1/meta`, {
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const body = (await response.json()) as Partial<SidecarMeta>;
      // Sans version, la reponse n'identifie rien : on la traite comme absente
      // plutot que de laisser remonter un objet a moitie utile.
      return typeof body.model_version === 'string' ? (body as SidecarMeta) : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** La version servie, pour l'estampiller sur chaque ligne de score. */
  async modelVersion(): Promise<string | null> {
    return (await this.meta())?.model_version ?? null;
  }

  private onSuccess(): void {
    if (this.consecutiveFailures > 0) {
      this.logger.log(`sidecar ML de nouveau joignable (${this.baseUrl})`);
    }
    this.consecutiveFailures = 0;
    this.openUntil = 0;
  }

  private onFailure(error: unknown): void {
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures === MlSidecarClient.FAILURES_BEFORE_OPEN) {
      this.openUntil = Date.now() + MlSidecarClient.OPEN_FOR_MS;
      // UNE seule ligne, au moment de l'ouverture. Les echecs suivants sont
      // muets jusqu'a la fermeture du disjoncteur.
      this.logger.error(
        `sidecar ML injoignable ${this.consecutiveFailures} fois de suite ` +
          `(${this.baseUrl}) — pause de ${MlSidecarClient.OPEN_FOR_MS / 1000} s. ` +
          `Les fenetres continuent d'etre enregistrees SANS score. ` +
          `Derniere erreur : ${String(error)}`,
      );
    }
  }
}
