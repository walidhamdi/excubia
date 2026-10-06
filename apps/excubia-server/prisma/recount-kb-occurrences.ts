/**
 * Recalcule `KnowledgeBase.occurrences` à partir des ordres résolus (EXCUBIA-46).
 *
 *     npx ts-node prisma/recount-kb-occurrences.ts [--apply] [--backup FICHIER]
 *
 * Sans `--apply`, le script CALCULE et AFFICHE sans rien écrire.
 *
 * POURQUOI : avant EXCUBIA-46, une panne était comptée deux fois (à
 * l'ouverture par `fetchHint`, puis à la résolution), et les fiches étaient
 * dédupliquées par code erreur seul. Les compteurs en base sont donc gonflés.
 *
 * RÈGLE : `occurrences` = nombre d'ordres résolus (RESOLVED, VERIFIED, CLOSED)
 * portant un code erreur, chacun attribué à LA fiche que choisirait la règle
 * actuelle (`pickCard` : même société + code + type + marque, sinon la fiche
 * générique de la société). Même code que la production : aucune règle
 * parallèle ici.
 *
 * Un ordre sans fiche correspondante est signalé, pas créé : le script corrige
 * des compteurs, il ne fabrique pas de fiches.
 *
 * `--apply` écrit d'abord les anciennes valeurs dans un fichier JSON (par
 * défaut `kb-occurrences-backup-<horodatage>.json` dans le dossier courant)
 * pour pouvoir revenir en arrière. Idempotent : relancer donne le même
 * résultat.
 */
import { writeFileSync } from 'fs';
import { PrismaClient } from '@prisma/client';
import { pickCard } from '../src/knowledge/knowledge-card-key';

const RESOLVED = ['RESOLVED', 'VERIFIED', 'CLOSED'] as const;

async function main() {
  const apply = process.argv.includes('--apply');
  const backupArg = process.argv.indexOf('--backup');
  const backupPath =
    backupArg > 0
      ? process.argv[backupArg + 1]
      : `kb-occurrences-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;

  const prisma = new PrismaClient();
  try {
    // `select` explicite : le script ne dépend que de ces colonnes, même sur
    // une base en retard d'une migration.
    const cards = await prisma.knowledgeBase.findMany({
      select: {
        id: true,
        companyId: true,
        errorCode: true,
        machineType: true,
        brand: true,
        occurrences: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    const orders = await prisma.repairOrder.findMany({
      where: { errorCode: { not: null }, status: { in: [...RESOLVED] } },
      select: {
        id: true,
        errorCode: true,
        machine: { select: { type: true, brand: true, companyId: true } },
      },
    });

    const counts = new Map<string, number>();
    const orphans: string[] = [];
    for (const order of orders) {
      const machine = order.machine;
      const candidates = cards.filter(
        (c) => c.errorCode === order.errorCode && c.companyId === machine?.companyId,
      );
      const card = machine ? pickCard(candidates, machine) : undefined;
      if (!card) {
        orphans.push(`${order.id.slice(0, 8)} #${order.errorCode} (${machine?.type ?? '?'} / ${machine?.brand ?? '?'})`);
        continue;
      }
      counts.set(card.id, (counts.get(card.id) ?? 0) + 1);
    }

    const changes = cards
      .map((c) => ({ ...c, next: counts.get(c.id) ?? 0 }))
      .filter((c) => c.next !== c.occurrences);

    console.log(`${cards.length} fiche(s), ${orders.length} ordre(s) résolu(s) avec code erreur.`);
    for (const c of changes) {
      console.log(
        `  #${c.errorCode} [${c.machineType || '—'} / ${c.brand || '—'}] société ${c.companyId?.slice(0, 8) ?? '—'} : ${c.occurrences} → ${c.next}`,
      );
    }
    console.log(`${changes.length} compteur(s) à corriger, ${cards.length - changes.length} déjà juste(s).`);
    if (orphans.length) {
      console.log(`${orphans.length} ordre(s) résolu(s) sans fiche correspondante (non comptés) :`);
      orphans.slice(0, 20).forEach((o) => console.log(`  ${o}`));
    }

    if (!apply) {
      console.log('\nLecture seule. Relancer avec --apply pour écrire.');
      return;
    }
    if (!changes.length) {
      console.log('\nRien à écrire.');
      return;
    }

    writeFileSync(
      backupPath,
      JSON.stringify(changes.map(({ id, occurrences }) => ({ id, occurrences })), null, 2),
    );
    console.log(`\nAnciennes valeurs sauvegardées : ${backupPath}`);
    await prisma.$transaction(
      changes.map((c) =>
        prisma.knowledgeBase.update({ where: { id: c.id }, data: { occurrences: c.next } }),
      ),
    );
    console.log(`${changes.length} compteur(s) écrit(s).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
