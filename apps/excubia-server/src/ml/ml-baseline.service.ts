import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { Baseline } from './window-features';

/**
 * La reference figee de chaque machine, et le refus de scorer sans elle.
 *
 * C'EST LE COMPOSANT LE PLUS RISQUE DU LOT, et le document d'integration est
 * celui qui le traite le moins bien : son §5.2 dit que la baseline est gelee
 * « sur la periode SHADOW de cette machine » sans dire la consequence — qu'on
 * ne peut PAS scorer une machine le jour de son installation. Un developpeur
 * qui suit le document tendra la main vers la baseline d'entrainement en
 * bouche-trou, et cela aura l'air de fonctionner.
 *
 * Cela ne fonctionne pas. `deviation` correle a 1,000000000000 avec `mean` :
 * c'est une translation pure de l'axe dominant, donc une baseline empruntee
 * decale chaque fenetre le long de cet axe. Mesure sur ce jeu : un ecart de
 * charge de +15 %, ordinaire entre deux machines reelles, fait passer le taux
 * de fausses alarmes de 0,97 % a 2,60 %.
 *
 * D'ou la regle, sans exception : PAS DE BASELINE ⇒ PAS DE SCORE.
 */
@Injectable()
export class MlBaselineService {
  private readonly logger = new Logger(MlBaselineService.name);

  /**
   * Cache en memoire. La baseline est GELEE — elle ne change que lorsqu'un
   * humain en fige une nouvelle — donc la relire a chaque fenetre serait une
   * requete toutes les 10 s par machine pour une valeur constante.
   */
  private readonly cache = new Map<string, Baseline | null>();

  constructor(private readonly prisma: PrismaService) {}

  /** `null` = cette machine n'est pas scorable. Ce n'est pas une erreur. */
  async forMachine(machineId: string, modelVersion: string): Promise<Baseline | null> {
    const key = `${machineId}|${modelVersion}`;
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;

    const row = await this.prisma.mlBaseline.findUnique({
      where: {
        machineId_sensorType_modelVersion: {
          machineId,
          sensorType: 'CURRENT',
          modelVersion,
        },
      },
      select: { mean: true, std: true },
    });

    // Un ecart-type nul ne fait pas une reference : un z-score exige de la
    // dispersion. `features.py:add_features` laisse tomber ces lignes ; ici on
    // refuse en amont, ce qui revient au meme et evite l'aller-retour reseau.
    const baseline =
      row === null || row.std === 0 || !Number.isFinite(row.std) ? null : row;

    if (baseline === null) {
      this.logger.warn(
        `machine ${machineId} sans baseline utilisable pour ${modelVersion} — ` +
          `fenetres enregistrees en BOOTSTRAP, sans score. ` +
          `Geler une baseline avec MlBaselineService.freeze() apres la periode ` +
          `d'amorcage.`,
      );
    }
    this.cache.set(key, baseline);
    return baseline;
  }

  /**
   * Gele une baseline a partir des fenetres deja enregistrees.
   *
   * Les statistiques sont celles DES MOYENNES DE FENETRE, pas des releves
   * bruts — `features.py:fit_baseline` agrege `group["mean"]` avec ddof=1.
   * Entrainement et service lisent alors la meme table, ce qui dissout
   * structurellement l'ecart entrainement/service : il n'y a plus deux
   * implementations d'une meme phrase de part et d'autre du reseau.
   *
   * TROIS CRITERES, tous obligatoires :
   *   - au moins `minWindows` fenetres,
   *   - au moins `minDays` jours couverts,
   *   - et la distribution doit couvrir LES DEUX PALIERS DE CHARGE.
   *
   * Le troisieme n'est pas decoratif. La distribution des moyennes est
   * TRIMODALE — repos ~0,04 A, palier bas ~3,1 A, palier haut ~4,3 A. Une
   * baseline gelee sur un seul palier decrit le bruit et non la plage de
   * marche, et chaque fenetre de l'autre palier se lit alors comme un
   * evenement a 10 sigma.
   */
  async freeze(
    machineId: string,
    modelVersion: string,
    opts: { minWindows?: number; minDays?: number } = {},
  ): Promise<{ frozen: boolean; reason?: string; mean?: number; std?: number }> {
    const minWindows = opts.minWindows ?? 5_000;
    const minDays = opts.minDays ?? 7;

    const rows = await this.prisma.mlWindowScore.findMany({
      where: { machineId, sensorType: 'CURRENT' },
      select: { mean: true, windowStart: true },
      orderBy: { windowStart: 'asc' },
    });

    if (rows.length < minWindows) {
      return { frozen: false, reason: `${rows.length} fenetres < ${minWindows}` };
    }

    const from = rows[0].windowStart;
    const to = rows[rows.length - 1].windowStart;
    const days = (to.getTime() - from.getTime()) / 86_400_000;
    if (days < minDays) {
      return { frozen: false, reason: `${days.toFixed(1)} jours < ${minDays}` };
    }

    // Couverture des paliers : on ecarte le repos (< 1 A) puis on verifie que
    // la marche n'est pas concentree sur un seul niveau.
    const running = rows.map((r) => r.mean).filter((m) => m >= 1.0);
    if (running.length < minWindows / 2) {
      return { frozen: false, reason: 'trop peu de fenetres en marche' };
    }
    const sorted = [...running].sort((a, b) => a - b);
    const p10 = sorted[Math.floor(sorted.length * 0.1)];
    const p90 = sorted[Math.floor(sorted.length * 0.9)];
    if (p90 - p10 < 0.5) {
      return {
        frozen: false,
        reason:
          `un seul palier de charge observe (p10=${p10.toFixed(2)} A, ` +
          `p90=${p90.toFixed(2)} A) — la reference decrirait le bruit, ` +
          `pas la plage de marche`,
      };
    }

    // ddof = 1, comme `fit_baseline`. Deux passes, jamais E[x²] − E[x]².
    const means = rows.map((r) => r.mean);
    const mean = means.reduce((a, b) => a + b, 0) / means.length;
    let sumSq = 0;
    for (const m of means) sumSq += (m - mean) ** 2;
    const std = Math.sqrt(sumSq / (means.length - 1));

    await this.prisma.mlBaseline.upsert({
      where: {
        machineId_sensorType_modelVersion: {
          machineId,
          sensorType: 'CURRENT',
          modelVersion,
        },
      },
      create: {
        machineId,
        sensorType: 'CURRENT',
        mean,
        std,
        nWindows: rows.length,
        computedFrom: from,
        computedTo: to,
        modelVersion,
      },
      update: {},
    });

    this.cache.delete(`${machineId}|${modelVersion}`);
    this.logger.log(
      `baseline gelee pour ${machineId} @ ${modelVersion} : ` +
        `mean=${mean.toFixed(6)} std=${std.toFixed(6)} sur ${rows.length} fenetres`,
    );
    return { frozen: true, mean, std };
  }

  /** A appeler apres avoir gele ou modifie une baseline hors de ce service. */
  invalidate(machineId?: string): void {
    if (machineId === undefined) {
      this.cache.clear();
      return;
    }
    for (const key of this.cache.keys()) {
      if (key.startsWith(`${machineId}|`)) this.cache.delete(key);
    }
  }
}
