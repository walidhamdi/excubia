import {
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { freezeBaselineSchema } from '../common/schemas';
import { ValidatedBody } from '../common/validation.pipe';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { RequirePermission } from '../rbac/permissions.guard';
import { MlBaselineService } from './ml-baseline.service';
import { MlSidecarClient } from './ml-sidecar.client';

/**
 * Le seul chemin, hors SQL a la main, pour sortir une machine de BOOTSTRAP
 * (EXCUBIA-21).
 *
 * `MlBaselineService.freeze()` existait sans AUCUN appelant : sans baseline,
 * `forMachine()` rend null et chaque fenetre retombe en BOOTSTRAP, score nul —
 * les lignes arrivent, la sante reste verte, et le scoring est eteint sans que
 * rien ne le dise.
 *
 * Les criteres de gel restent ceux du service (fenetres, jours, deux paliers
 * de charge) : ce controleur ne fait que les exposer et traduire leur verdict
 * en statut HTTP.
 */
@Controller('ml/baselines')
export class MlBaselineController {
  constructor(
    private readonly baselines: MlBaselineService,
    private readonly sidecar: MlSidecarClient,
    @Inject(TENANT_PRISMA) private readonly prisma: TenantPrisma,
  ) {}

  /** Ou en est la machine : baseline gelee pour le modele courant, ou non. */
  @RequirePermission('analytics:read')
  @Get(':machineId')
  async status(
    @Param('machineId') machineId: string,
    @Query('modelVersion') modelVersion?: string,
  ) {
    await this.requireMachine(machineId);
    const version = await this.resolveVersion(modelVersion);
    const baseline = await this.baselines.forMachine(machineId, version);
    return {
      machineId,
      modelVersion: version,
      frozen: baseline !== null,
      baseline,
    };
  }

  /**
   * Ajuste et gele la baseline CURRENT de la machine sur son historique de
   * fenetres. 201 si gelee, 409 si une baseline existe deja pour ce modele,
   * 422 avec la raison si l'historique ne suffit pas encore.
   */
  @RequirePermission('ml:baseline-freeze')
  @Post(':machineId/freeze')
  @HttpCode(201)
  async freeze(
    @Param('machineId') machineId: string,
    @ValidatedBody(freezeBaselineSchema)
    body: { modelVersion?: string; minWindows?: number; minDays?: number },
  ) {
    await this.requireMachine(machineId);
    const version = await this.resolveVersion(body?.modelVersion);
    const result = await this.baselines.freeze(machineId, version, {
      minWindows: body?.minWindows,
      minDays: body?.minDays,
    });

    if (result.alreadyFrozen) throw new ConflictException(result.reason);
    if (!result.frozen) throw new UnprocessableEntityException(result.reason);
    return { machineId, modelVersion: version, ...result };
  }

  /** 404 aussi pour une machine d'une autre societe : `TenantPrisma` l'ecarte. */
  private async requireMachine(machineId: string): Promise<void> {
    const machine = await this.prisma.machine.findUnique({
      where: { id: machineId },
      select: { id: true },
    });
    if (!machine) throw new NotFoundException('Machine introuvable');
  }

  /**
   * Une baseline appartient a UNE version de modele. Par defaut, celle que
   * sert le sidecar — c'est elle que le scoring demandera.
   */
  private async resolveVersion(explicit?: string): Promise<string> {
    if (explicit) return explicit;
    const served = await this.sidecar.modelVersion();
    if (!served) {
      throw new ServiceUnavailableException(
        'Sidecar ML injoignable : version de modele inconnue. Preciser `modelVersion`.',
      );
    }
    return served;
  }
}
