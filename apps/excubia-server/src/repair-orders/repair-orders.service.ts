import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { KnowledgeBaseRecorder } from './knowledge-base-recorder';
import { RepairOrderFeedbackStatsService } from './repair-order-feedback-stats.service';


@Injectable()
export class RepairOrdersService {
  private readonly logger = new Logger(RepairOrdersService.name);

  constructor(
    private prisma: PrismaService,
    private knowledgeBaseRecorder: KnowledgeBaseRecorder,
    private feedbackStats: RepairOrderFeedbackStatsService,
  ) {}

  async findAll() {
    return this.prisma.repairOrder.findMany({
      include: { machine: true, assignedTo: true, escalations: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string) {
    return this.prisma.repairOrder.findUnique({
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
    return this.prisma.repairOrder.create({
      data,
      include: { machine: true },
    });
  }

  async assign(id: string, userId: string) {
    return this.prisma.repairOrder.update({
      where: { id },
      data: { userId, status: 'ASSIGNED' },
    });
  }

  async start(id: string) {
    return this.prisma.repairOrder.update({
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
      this.logger.log(`[FEEDBACK] RepairOrder ${id.substring(0, 8)} → ${data.feedbackType}${data.feedbackSubcategory ? ' / ' + data.feedbackSubcategory : ''}`);
    }

    const repairOrder = await this.prisma.repairOrder.update({
      where: { id },
      data: updateData,
      include: { machine: true },
    });

    // Enrichir la base de connaissances automatiquement
    await this.knowledgeBaseRecorder.recordResolution(repairOrder);

    return repairOrder;
  }

  async close(id: string) {
    return this.prisma.repairOrder.update({
      where: { id },
      data: { status: 'CLOSED', closedAt: new Date() },
    });
  }

  async findByStatus(status: 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED') {
    return this.prisma.repairOrder.findMany({
      where: { status },
      include: { machine: true, assignedTo: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findByMachine(machineId: string) {
    return this.prisma.repairOrder.findMany({
      where: { machineId },
      include: { assignedTo: true, escalations: true },
      orderBy: { createdAt: 'desc' },
    });
  }
  async delete(id: string) {
    return this.prisma.repairOrder.delete({ where: { id } });
  }
  async getFeedbackStats(machineId?: string) {
    return this.feedbackStats.compute(machineId);
  }
}
