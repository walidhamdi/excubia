import type { AssignedTechnician, Machine } from './machine.model';
import type { AssignedTechnicianDto, MachineDto } from './machine.dto';

/**
 * DTO -> domaine.
 *
 * `technicians` arrive sous forme de lignes de table de jointure
 * (`{ technician: {...} }`) : detail de persistance Prisma qui n'a rien a
 * faire dans une vue. On l'aplatit ici, une fois pour toutes.
 */
export const toMachine = (dto: MachineDto): Machine => ({
  id: dto.id,
  name: dto.name,
  type: dto.type,
  brand: dto.brand,
  line: dto.line,
  status: dto.status,
  matricule: dto.matricule,
  companyId: dto.companyId,
  zone: dto.assignedZone ? { id: dto.assignedZone.id, name: dto.assignedZone.name } : null,
  technicians: (dto.technicians ?? []).map((row) => row.technician),
  jetson: dto.jetson
    ? {
        id: dto.jetson.id,
        matricule: dto.jetson.matricule,
        label: dto.jetson.label || dto.jetson.matricule,
        lastKnownIp: dto.jetson.lastKnownIp,
        // Absent = le serveur n'a pas su statuer : on n'affiche pas "en ligne".
        online: dto.jetson.online ?? false,
      }
    : null,
});

export const toAssignedTechnician = (dto: AssignedTechnicianDto): AssignedTechnician => ({
  id: dto.id,
  name: dto.name,
  email: dto.email,
});
