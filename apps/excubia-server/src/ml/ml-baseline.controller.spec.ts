import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';
import type { TenantPrisma } from '../prisma/tenant-prisma';
import { MlBaselineController } from './ml-baseline.controller';
import { MlBaselineService } from './ml-baseline.service';
import type { MlSidecarClient } from './ml-sidecar.client';

/** EXCUBIA-21 : un appelant pour `freeze()`, et ce que le gel ne doit pas faire. */

type FreezeResult = Awaited<ReturnType<MlBaselineService['freeze']>>;

describe('MlBaselineController', () => {
  const setup = (
    opts: {
      machine?: boolean;
      served?: string | null;
      result?: FreezeResult;
    } = {},
  ) => {
    const baselines = {
      freeze: jest
        .fn()
        .mockResolvedValue(
          opts.result ?? { frozen: true, mean: 3.2, std: 0.4 },
        ),
      forMachine: jest.fn().mockResolvedValue(null),
    };
    const sidecar = {
      modelVersion: jest
        .fn()
        .mockResolvedValue(opts.served === undefined ? 'v2' : opts.served),
    };
    const prisma = {
      machine: {
        findUnique: jest
          .fn()
          .mockResolvedValue(opts.machine === false ? null : { id: 'm1' }),
      },
    };
    const controller = new MlBaselineController(
      baselines as unknown as MlBaselineService,
      sidecar as unknown as MlSidecarClient,
      prisma as unknown as TenantPrisma,
    );
    return { controller, baselines, sidecar };
  };

  it('gele avec la version servie par le sidecar et les seuils fournis', async () => {
    const { controller, baselines } = setup();
    await expect(
      controller.freeze('m1', { minDays: 3 }),
    ).resolves.toMatchObject({
      machineId: 'm1',
      modelVersion: 'v2',
      frozen: true,
    });
    expect(baselines.freeze).toHaveBeenCalledWith('m1', 'v2', {
      minWindows: undefined,
      minDays: 3,
    });
  });

  it('une version explicite ne consulte pas le sidecar', async () => {
    const { controller, sidecar, baselines } = setup({ served: null });
    await controller.freeze('m1', { modelVersion: 'v1' });
    expect(sidecar.modelVersion).not.toHaveBeenCalled();
    expect(baselines.freeze).toHaveBeenCalledWith('m1', 'v1', {
      minWindows: undefined,
      minDays: undefined,
    });
  });

  it('404 pour une machine absente ou hors société (TenantPrisma l’écarte)', async () => {
    const { controller, baselines } = setup({ machine: false });
    await expect(controller.freeze('autre', {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(baselines.freeze).not.toHaveBeenCalled();
  });

  it('503 si la version est inconnue : pas de baseline gelée sous une version au hasard', async () => {
    const { controller, baselines } = setup({ served: null });
    await expect(controller.freeze('m1', {})).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(baselines.freeze).not.toHaveBeenCalled();
  });

  it('422 avec la raison quand l’historique ne suffit pas', async () => {
    const { controller } = setup({
      result: { frozen: false, reason: '12 fenetres < 5000' },
    });
    await expect(controller.freeze('m1', {})).rejects.toThrow(
      new UnprocessableEntityException('12 fenetres < 5000'),
    );
  });

  it('409 si une baseline est déjà gelée pour ce modèle', async () => {
    const { controller } = setup({
      result: { frozen: false, alreadyFrozen: true, reason: 'deja gelee' },
    });
    await expect(controller.freeze('m1', {})).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('status : dit si la machine est scorable pour le modèle courant', async () => {
    const { controller } = setup();
    await expect(controller.status('m1')).resolves.toEqual({
      machineId: 'm1',
      modelVersion: 'v2',
      frozen: false,
      baseline: null,
    });
  });
});

describe('MlBaselineService (EXCUBIA-21)', () => {
  const service = (row: unknown) => {
    const prisma = {
      mlBaseline: {
        findUnique: jest.fn().mockResolvedValue(row),
        upsert: jest.fn(),
      },
      mlWindowScore: { findMany: jest.fn().mockResolvedValue([]) },
    };
    return {
      prisma,
      svc: new MlBaselineService(prisma as unknown as PrismaService),
    };
  };

  it('ne prétend pas geler quand une baseline existe déjà — et n’écrit rien', async () => {
    const { prisma, svc } = service({
      mean: 3,
      std: 0.5,
      frozenAt: new Date('2026-09-01T00:00:00Z'),
    });
    const result = await svc.freeze('m1', 'v2');
    expect(result).toMatchObject({
      frozen: false,
      alreadyFrozen: true,
      mean: 3,
      std: 0.5,
    });
    expect(prisma.mlWindowScore.findMany).not.toHaveBeenCalled();
    expect(prisma.mlBaseline.upsert).not.toHaveBeenCalled();
  });

  it('une absence n’est gardée en cache que 5 minutes (gel CLI vu sans redémarrage)', async () => {
    const { prisma, svc } = service(null);
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    try {
      await expect(svc.forMachine('m1', 'v2')).resolves.toBeNull();
      await svc.forMachine('m1', 'v2');
      expect(prisma.mlBaseline.findUnique).toHaveBeenCalledTimes(1);

      prisma.mlBaseline.findUnique.mockResolvedValue({ mean: 3, std: 0.5 });
      now.mockReturnValue(1_000_000 + 5 * 60_000 + 1);
      await expect(svc.forMachine('m1', 'v2')).resolves.toEqual({
        mean: 3,
        std: 0.5,
      });
      expect(prisma.mlBaseline.findUnique).toHaveBeenCalledTimes(2);
    } finally {
      now.mockRestore();
    }
  });

  it('une baseline trouvée reste en cache sans expiration', async () => {
    const { prisma, svc } = service({ mean: 3, std: 0.5 });
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    try {
      await svc.forMachine('m1', 'v2');
      now.mockReturnValue(1_000_000 + 24 * 3_600_000);
      await svc.forMachine('m1', 'v2');
      expect(prisma.mlBaseline.findUnique).toHaveBeenCalledTimes(1);
    } finally {
      now.mockRestore();
    }
  });
});
