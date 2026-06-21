import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class KnowledgeService {
  constructor(private prisma: PrismaService) {}

  async findAll(filters?: { machineType?: string; errorCode?: string; brand?: string }) {
    return this.prisma.knowledgeBase.findMany({
      where: {
        ...(filters?.machineType && { machineType: filters.machineType }),
        ...(filters?.errorCode && { errorCode: filters.errorCode }),
        ...(filters?.brand && { brand: filters.brand }),
      },
      orderBy: { occurrences: 'desc' },
    });
  }

  async findByError(errorCode: string) {
    return this.prisma.knowledgeBase.findFirst({ where: { errorCode } });
  }

  async findOne(id: string) {
    return this.prisma.knowledgeBase.findUnique({ where: { id } });
  }

  async getInterventions(id: string) {
    // Récupérer la fiche
    const kb = await this.prisma.knowledgeBase.findUnique({ where: { id } });
    if (!kb) return [];

    // Récupérer tous les tickets résolus avec ce errorCode
    const tickets = await this.prisma.repairOrder.findMany({
      where: {
        errorCode: kb.errorCode,
        status: { in: ['RESOLVED', 'VERIFIED', 'CLOSED'] },
        report: { not: null },
        ...(kb.brand && { machine: { brand: kb.brand } }),
      },
      include: {
        machine: true,
        assignedTo: true,
      },
      orderBy: { resolvedAt: 'desc' },
    });

    // Stats par action
    const actionStats: Record<string, { count: number; durations: number[]; technicians: Set<string> }> = {};
    tickets.forEach(t => {
      const action = (t as any).resolutionAction || 'Autre';
      if (!actionStats[action]) {
        actionStats[action] = { count: 0, durations: [], technicians: new Set() };
      }
      actionStats[action].count++;
      if (t.resolvedAt && t.createdAt) {
        const dur = Math.round((new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 60000);
        actionStats[action].durations.push(dur);
      }
      if (t.assignedTo?.name) actionStats[action].technicians.add(t.assignedTo.name);
    });

    const actionSummary = Object.entries(actionStats).map(([action, s]) => ({
      action,
      count: s.count,
      avgDuration: s.durations.length ? Math.round(s.durations.reduce((a, b) => a + b, 0) / s.durations.length) : null,
      technicians: Array.from(s.technicians),
    }));

    return {
      knowledge: kb,
      interventions: tickets,
      actionSummary,
      total: tickets.length,
    };
  }

  async create(data: {
    errorCode: string; title: string; machineType?: string; brand?: string;
    symptoms?: string[]; causes?: string[]; solutions?: string[];
    avgRepairTime?: number; partsNeeded?: string[];
  }) {
    return this.prisma.knowledgeBase.create({ data: data as any });
  }

  async update(id: string, data: any) {
    return this.prisma.knowledgeBase.update({ where: { id }, data });
  }

  async validate(id: string, validatedBy: string) {
    return this.prisma.knowledgeBase.update({
      where: { id },
      data: { validatedBy, lastValidatedAt: new Date() },
    });
  }

  async addSolution(id: string, solution: string) {
    const kb = await this.prisma.knowledgeBase.findUnique({ where: { id } });
    if (!kb) throw new Error('Knowledge not found');
    const solutions = Array.from(new Set([...(kb.solutions || []), solution]));
    return this.prisma.knowledgeBase.update({
      where: { id },
      data: { solutions },
    });
  }

  async removeSolution(id: string, solutionIndex: number) {
    const kb = await this.prisma.knowledgeBase.findUnique({ where: { id } });
    if (!kb) throw new Error('Knowledge not found');
    const solutions = [...(kb.solutions || [])];
    solutions.splice(solutionIndex, 1);
    return this.prisma.knowledgeBase.update({
      where: { id },
      data: { solutions },
    });
  }

  async delete(id: string) {
    return this.prisma.knowledgeBase.delete({ where: { id } });
  }

  async getDistinctMachines() {
    const list = await this.prisma.knowledgeBase.findMany({
      select: { machineType: true, brand: true },
      distinct: ['machineType'],
    });
    return list.filter(l => l.machineType).map(l => ({ machineType: l.machineType, brand: l.brand }));
  }
}