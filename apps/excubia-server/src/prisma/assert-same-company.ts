import { BadRequestException } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * Defence in depth for the linking mutations (machine <-> zone,
 * machine <-> technician).
 *
 * TenantPrisma already stops a CLIENT_ADMIN from *loading* another company's
 * rows, but a link is written as a plain id on the machine: `UPDATE Machine
 * SET zoneId = '<zone of company B>'` never reads the zone, so the extension
 * has nothing to filter. These checks close that gap by verifying the
 * referenced rows belong to the same company before the link is written.
 *
 * Takes the RAW client on purpose: the point is to look the target up
 * unfiltered and compare its company explicitly, rather than infer ownership
 * from an empty scoped result.
 */

export const assertZoneInCompany = async (
  prisma: PrismaService,
  zoneId: string,
  companyId: string,
): Promise<{ id: string; name: string }> => {
  const zone = await prisma.zone.findUnique({
    where: { id: zoneId },
    select: { id: true, name: true, companyId: true },
  });
  if (!zone || zone.companyId !== companyId) {
    throw new BadRequestException(`Zone ${zoneId} inconnue dans cette societe`);
  }
  return { id: zone.id, name: zone.name };
};

export const assertTechnicianInCompany = async (
  prisma: PrismaService,
  userId: string,
  companyId: string,
): Promise<void> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, companyId: true },
  });
  if (!user || user.companyId !== companyId) {
    throw new BadRequestException(
      `Utilisateur ${userId} inconnu dans cette societe`,
    );
  }
  if (user.role !== 'TECHNICIAN') {
    throw new BadRequestException(
      `Utilisateur ${userId} n'est pas un technicien`,
    );
  }
};

export const assertMachineInCompany = async (
  prisma: PrismaService,
  machineId: string,
  companyId: string,
): Promise<void> => {
  const machine = await prisma.machine.findUnique({
    where: { id: machineId },
    select: { id: true, companyId: true },
  });
  if (!machine || machine.companyId !== companyId) {
    throw new BadRequestException(
      `Machine ${machineId} inconnue dans cette societe`,
    );
  }
};
