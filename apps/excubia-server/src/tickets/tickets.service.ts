import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';


@Injectable()
export class TicketsService {
  constructor(private prisma: PrismaService) {}

  async findAll() {
    return this.prisma.ticket.findMany({
      include: { machine: true, assignedTo: true, escalations: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string) {
    return this.prisma.ticket.findUnique({
      where: { id },
      include: { machine: true, assignedTo: true, event: true, escalations: true },
    });
  }

  async create(data: {
    machineId: string;
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    description?: string;
    errorCode?: string;
  }) {
    return this.prisma.ticket.create({
      data,
      include: { machine: true },
    });
  }

  async assign(id: string, userId: string) {
    return this.prisma.ticket.update({
      where: { id },
      data: { userId, status: 'ASSIGNED' },
    });
  }

  async start(id: string) {
    return this.prisma.ticket.update({
      where: { id },
      data: { status: 'IN_PROGRESS' },
    });
  }

  async resolve(id: string, data: {
    report: string;
    photos?: string[];
    audioUrl?: string;
    feedbackType?: string;
    feedbackSubcategory?: string;
    feedbackComment?: string;
    feedbackBy?: string;
  }) {
    const updateData: any = {
      status: 'RESOLVED',
      report: data.report,
      resolvedAt: new Date(),
    }
    if (data.photos && data.photos.length > 0) updateData.reportImages = data.photos
    if (data.audioUrl) updateData.reportAudio = data.audioUrl

    // Feedback Loop
    if (data.feedbackType) {
      updateData.feedbackType = data.feedbackType;
      updateData.feedbackSubcategory = data.feedbackSubcategory || null;
      updateData.feedbackComment = data.feedbackComment || null;
      updateData.feedbackBy = data.feedbackBy || null;
      updateData.feedbackAt = new Date();
      console.log(`[FEEDBACK] Ticket ${id.substring(0, 8)} → ${data.feedbackType}${data.feedbackSubcategory ? ' / ' + data.feedbackSubcategory : ''}`);
    }

    const ticket = await this.prisma.ticket.update({
      where: { id },
      data: updateData,
      include: { machine: true },
    });

    // Enrichir la base de connaissances automatiquement
    if (ticket.errorCode) {
      const existing = await this.prisma.knowledgeBase.findFirst({
        where: { errorCode: ticket.errorCode },
      });

      if (existing) {
        // Incrémenter juste les occurrences — les solutions sont validées manuellement par l'admin
        await this.prisma.knowledgeBase.update({
          where: { id: existing.id },
          data: {
            occurrences: { increment: 1 },
          },
        });
        console.log(`[KNOWLEDGE] Fiche #${ticket.errorCode} — ${existing.occurrences + 1} occurrences`);
      } else {
        // Créer une fiche vide, l'admin la complétera
        await this.prisma.knowledgeBase.create({
          data: {
            errorCode: ticket.errorCode,
            title: ticket.description || `Erreur ${ticket.errorCode}`,
            machineType: ticket.machine?.type || '',
            brand: ticket.machine?.brand || '',
            solutions: [],
            symptoms: [],
            causes: [],
            partsNeeded: [],
            occurrences: 1,
          },
        });
        console.log(`[KNOWLEDGE] Nouvelle fiche créée pour #${ticket.errorCode} — à compléter par l'admin`);
      }
    }

    return ticket;
  }

  async close(id: string) {
    return this.prisma.ticket.update({
      where: { id },
      data: { status: 'CLOSED', closedAt: new Date() },
    });
  }

  async findByStatus(status: 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED') {
    return this.prisma.ticket.findMany({
      where: { status },
      include: { machine: true, assignedTo: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findByMachine(machineId: string) {
    return this.prisma.ticket.findMany({
      where: { machineId },
      include: { assignedTo: true, escalations: true },
      orderBy: { createdAt: 'desc' },
    });
  }
  async delete(id: string) {
    return this.prisma.ticket.delete({ where: { id } });
  }
  async getFeedbackStats(machineId?: string) {
    const where: any = { feedbackType: { not: null } };
    if (machineId) where.machineId = machineId;

    const tickets = await this.prisma.ticket.findMany({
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
    const totalWithFeedback = tickets.length;
    const truePositives = tickets.filter(t => t.feedbackType === 'TRUE_POSITIVE').length;
    const falsePositives = tickets.filter(t => t.feedbackType?.startsWith('FALSE_POSITIVE')).length;
    const preventive = tickets.filter(t => t.feedbackType === 'PREVENTIVE').length;

    const fpRate = totalWithFeedback > 0 ? Math.round((falsePositives / totalWithFeedback) * 100) : 0;
    const tpRate = totalWithFeedback > 0 ? Math.round((truePositives / totalWithFeedback) * 100) : 0;

    // Par type de feedback
    const byType: Record<string, number> = {};
    for (const t of tickets) {
      if (!t.feedbackType) continue;
      byType[t.feedbackType] = (byType[t.feedbackType] || 0) + 1;
    }

    // Par machine
    const byMachine: Record<string, { name: string; total: number; truePositive: number; falsePositive: number; fpRate: number }> = {};
    for (const t of tickets) {
      const mid = t.machineId;
      if (!byMachine[mid]) byMachine[mid] = { name: t.machine?.name || 'Unknown', total: 0, truePositive: 0, falsePositive: 0, fpRate: 0 };
      byMachine[mid].total++;
      if (t.feedbackType === 'TRUE_POSITIVE') byMachine[mid].truePositive++;
      if (t.feedbackType?.startsWith('FALSE_POSITIVE')) byMachine[mid].falsePositive++;
    }
    for (const m of Object.values(byMachine)) {
      m.fpRate = m.total > 0 ? Math.round((m.falsePositive / m.total) * 100) : 0;
    }

    // Total tickets sans feedback
    const totalAll = await this.prisma.ticket.count({
      where: machineId ? { machineId } : {},
    });
    const withoutFeedback = totalAll - totalWithFeedback;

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