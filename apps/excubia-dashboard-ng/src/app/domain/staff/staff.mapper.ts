import type { AssignableRole, StaffMember } from './staff-member.model';
import type { AccessRoleDto, StaffMemberDto } from './staff.dto';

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
  roleId: dto.roleId ?? dto.roleRef?.id ?? null,
  roleName: dto.roleRef?.name ?? null,
  zoneLabels: toZoneLabels(dto.zone),
  skills: dto.skills ?? [],
  isActive: dto.isActive,
  companyId: dto.companyId,
});

export const toZoneLabels = (zone: string | null | undefined): string[] =>
  (zone ?? '')
    .split(',')
    .map((label) => label.trim())
    .filter((label) => label.length > 0);

/** Sens inverse, confine au transport : le serveur attend encore la chaine. */
export const toZoneField = (labels: readonly string[]): string => labels.join(',');

export const toAssignableRole = (dto: AccessRoleDto): AssignableRole => ({
  id: dto.id,
  slug: dto.slug,
  name: dto.name,
  isSystem: dto.isSystem,
  permissions: dto.permissions ?? [],
});
