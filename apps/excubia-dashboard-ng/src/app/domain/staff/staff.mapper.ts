import type { StaffMember } from './staff-member.model';
import type { StaffMemberDto } from './staff.dto';

/**
 * `zone` est cote serveur une chaine de libelles separes par des virgules —
 * heritage de l'epoque ou les zones n'etaient pas des entites. Le domaine
 * expose une liste : les vues n'ont jamais a decouper une chaine, et le jour
 * ou le serveur renverra un tableau, seul ce mapper changera.
 */
export const toStaffMember = (dto: StaffMemberDto): StaffMember => ({
  id: dto.id,
  name: dto.name,
  email: dto.email,
  phone: dto.phone,
  role: dto.role,
  zoneLabels: (dto.zone ?? '')
    .split(',')
    .map((label) => label.trim())
    .filter((label) => label.length > 0),
  skills: dto.skills ?? [],
  isActive: dto.isActive,
  companyId: dto.companyId,
});
