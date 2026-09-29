import type { Zone } from './zone.model';
import type { ZoneDto } from './zone.dto';

/**
 * Aplatit `_count.machines` et `company.name`, tous deux optionnels selon la
 * projection renvoyee. Le domaine expose des champs toujours presents : aucune
 * vue n'a a tester une chaine de proprietes facultatives.
 */
export const toZone = (dto: ZoneDto): Zone => ({
  id: dto.id,
  name: dto.name,
  companyId: dto.companyId,
  machineCount: dto._count?.machines ?? 0,
  companyName: dto.company?.name ?? null,
});
