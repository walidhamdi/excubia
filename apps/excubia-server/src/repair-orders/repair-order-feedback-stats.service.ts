import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Computes repair-order feedback KPIs (true-positive / false-positive /
 * preventive rates and per-machine breakdowns). Extracted from the public
 * RepairOrdersService to give the read-only aggregation a focused home.
 * Behavior preserved byte-for-byte from the original inline implementation
 * (pre-Phase-2: tickets.service.ts:146-208).
 *
 * Note: this is in-memory aggregation. Pushing it to SQL via Prisma group-by
 * is canonical Phase 4 hygiene and intentionally deferred. The response
 * payload still uses the historical `totalTickets` field name for backward
 * compatibility with dashboards / mobile.
 */
@Injectable()
export class RepairOrderFeedbackStatsService {
  constructor(private prisma: PrismaService) {}

  async compute(machineId?: string) {
    const where: any = { feedbackType: { not: null } };
    if (machineId) where.machineId = machineId;

    const repairOrders = await this.prisma.repairOrder.findMany({
      where,
      select: {
        id: true,
        machineId: true,
        feedbackType: true,
        feedbackSubcategory: true,
        machine: { select: { name: true, brand: true, type: true } },
      },
    });

    // Statistiques globales
    const totalWithFeedback = repairOrders.length;
    const truePositives = repairOrders.filter(t => t.feedbackType === 'TRUE_POSITIVE').length;
    const falsePositives = repairOrders.filter(t => t.feedbackType?.startsWith('FALSE_POSITIVE')).length;
    const preventive = repairOrders.filter(t => t.feedbackType === 'PREVENTIVE').length;

    const fpRate = totalWithFeedback > 0 ? Math.round((falsePositives / totalWithFeedback) * 100) : 0;
    const tpRate = totalWithFeedback > 0 ? Math.round((truePositives / totalWithFeedback) * 100) : 0;

    // Par type de feedback
    const byType: Record<string, number> = {};
    for (const t of repairOrders) {
      if (!t.feedbackType) continue;
      byType[t.feedbackType] = (byType[t.feedbackType] || 0) + 1;
    }

    // Par machine
    const byMachine: Record<string, { name: string; total: number; truePositive: number; falsePositive: number; fpRate: number }> = {};
    for (const t of repairOrders) {
      const mid = t.machineId;
      if (!byMachine[mid]) byMachine[mid] = { name: t.machine?.name || 'Unknown', total: 0, truePositive: 0, falsePositive: 0, fpRate: 0 };
      byMachine[mid].total++;
      if (t.feedbackType === 'TRUE_POSITIVE') byMachine[mid].truePositive++;
      if (t.feedbackType?.startsWith('FALSE_POSITIVE')) byMachine[mid].falsePositive++;
    }
    for (const m of Object.values(byMachine)) {
      m.fpRate = m.total > 0 ? Math.round((m.falsePositive / m.total) * 100) : 0;
    }

    // Total repair orders sans feedback
    const totalAll = await this.prisma.repairOrder.count({
      where: machineId ? { machineId } : {},
    });
    const withoutFeedback = totalAll - totalWithFeedback;

    // The response field names below intentionally keep `totalTickets` for
    // backward compatibility with already-deployed dashboards / mobile clients.
    return {
      totalTickets: totalAll,
      totalWithFeedback,
      withoutFeedback,
      truePositives,
      falsePositives,
      preventive,
      fpRate,
      tpRate,
      byType,
      byMachine: Object.values(byMachine),
    };
  }
}
