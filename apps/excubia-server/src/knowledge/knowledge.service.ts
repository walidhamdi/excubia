import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { TENANT_PRISMA, type TenantPrisma } from '../prisma/tenant-prisma';
import { companyIdScope } from '../auth/company-read-scope';
import type { AuthUser } from '../auth/auth-user';

@Injectable()
export class KnowledgeService {
  constructor(@Inject(TENANT_PRISMA) private prisma: TenantPrisma) {}

  async findAll(
    filters?: { machineType?: string; errorCode?: string; brand?: string },
    user?: AuthUser,
    companyId?: string,
  ) {
    return this.prisma.knowledgeBase.findMany({
      where: {
        // Selecteur de societe — n'a d'effet que pour un SUPER_ADMIN, dont les
        // lectures ne sont pas scopees. Les autres roles sont deja bornes par
        // TenantPrisma, et un companyId etranger y est refuse (403).
        ...companyIdScope(user, companyId),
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

  /**
   * Une fiche par son id.
   *
   * 404 et non « 200 null » quand elle est hors societe : le filtre tenant
   * l'ecarte deja, mais renvoyer 200 avec un corps vide laissait l'appelant
   * deviner qu'un id existe. Et les methodes qui enchainaient dessus
   * plantaient en 500 sur un `null` — un 500 en dit plus long qu'un 404.
   */
  private async requireOwned(id: string) {
    const kb = await this.prisma.knowledgeBase.findUnique({ where: { id } });
    if (!kb) throw new NotFoundException('Fiche introuvable');
    return kb;
  }

  async findOne(id: string) {
    return this.requireOwned(id);
  }

  async getInterventions(id: string) {
    // Récupérer la fiche
    const kb = await this.requireOwned(id);
    if (!kb) return [];

    // Les tickets résolus avec ce errorCode, sur les machines de CETTE fiche :
    // même type et même marque quand la fiche les porte (EXCUBIA-46).
    const machineFilter = {
      ...(kb.machineType && { type: kb.machineType }),
      ...(kb.brand && { brand: kb.brand }),
    };
    const tickets = await this.prisma.repairOrder.findMany({
      where: {
        errorCode: kb.errorCode,
        status: { in: ['RESOLVED', 'VERIFIED', 'CLOSED'] },
        report: { not: null },
        ...(Object.keys(machineFilter).length && { machine: machineFilter }),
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
    await this.requireOwned(id);
    return this.prisma.knowledgeBase.update({ where: { id }, data });
  }

  async validate(id: string, validatedBy: string) {
    return this.prisma.knowledgeBase.update({
      where: { id },
      data: { validatedBy, lastValidatedAt: new Date() },
    });
  }

  async addSolution(id: string, solution: string) {
    const kb = await this.requireOwned(id);
    if (!kb) throw new Error('Knowledge not found');
    const solutions = Array.from(new Set([...(kb.solutions || []), solution]));
    return this.prisma.knowledgeBase.update({
      where: { id },
      data: { solutions },
    });
  }

  async removeSolution(id: string, solutionIndex: number) {
    const kb = await this.requireOwned(id);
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

  /** Alimente les filtres marque / type — scope comme la liste elle-meme. */
  async getDistinctMachines(user?: AuthUser, companyId?: string) {
    const list = await this.prisma.knowledgeBase.findMany({
      where: companyIdScope(user, companyId),
      select: { machineType: true, brand: true },
      distinct: ['machineType'],
    });
    return list.filter(l => l.machineType).map(l => ({ machineType: l.machineType, brand: l.brand }));
  }
}