/**
 * Gele la baseline ML (CURRENT) d'une machine — pendant CLI de
 * `POST /ml/baselines/:machineId/freeze` (EXCUBIA-21).
 *
 *     npx ts-node prisma/freeze-ml-baseline.ts --machine <id|matricule> --model-version <v>
 *         [--min-windows N] [--min-days N]
 *
 * `--model-version` est OBLIGATOIRE ici : le script ne parle pas au sidecar, et
 * une baseline gelee sous une mauvaise version ne serait jamais lue.
 *
 * Memes criteres que le service (c'est lui qui tranche) ; une baseline deja
 * gelee n'est pas remplacee. Le serveur en marche la verra sous 5 minutes
 * (duree de mise en cache d'une absence), sans redemarrage.
 */
import { PrismaClient } from '@prisma/client';
import { MlBaselineService } from '../src/ml/ml-baseline.service';
import type { PrismaService } from '../src/prisma/prisma.service';

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const machineRef = arg('machine');
  const modelVersion = arg('model-version');
  if (!machineRef || !modelVersion) {
    console.error(
      'Usage : npx ts-node prisma/freeze-ml-baseline.ts --machine <id|matricule> --model-version <v> [--min-windows N] [--min-days N]',
    );
    process.exit(2);
  }

  const prisma = new PrismaClient();
  try {
    const machine = await prisma.machine.findFirst({
      where: { OR: [{ id: machineRef }, { matricule: machineRef }] },
      select: { id: true, name: true },
    });
    if (!machine) {
      console.error(`Machine introuvable : ${machineRef}`);
      process.exit(1);
    }

    const service = new MlBaselineService(prisma as unknown as PrismaService);
    const minWindows = arg('min-windows');
    const minDays = arg('min-days');
    const result = await service.freeze(machine.id, modelVersion, {
      minWindows: minWindows ? Number(minWindows) : undefined,
      minDays: minDays ? Number(minDays) : undefined,
    });

    if (result.frozen) {
      console.log(
        `Baseline gelee — ${machine.name} @ ${modelVersion} : mean=${result.mean} std=${result.std}`,
      );
    } else {
      console.error(
        `Non gelee — ${machine.name} @ ${modelVersion} : ${result.reason}`,
      );
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
