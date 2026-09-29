import { describe, expect, it } from 'vitest';
import { toStaffMember, toZoneField, toZoneLabels } from './staff.mapper';
import type { StaffMemberDto } from './staff.dto';

const dto: StaffMemberDto = {
  id: 'user-1',
  name: 'Ahmed',
  email: 'ahmed@usine.local',
  phone: null,
  role: 'TECHNICIAN',
  zone: ' Atelier A , ,Atelier B',
  skills: ['sertissage'],
  isActive: true,
  companyId: 'company-a',
};

describe('toStaffMember', () => {
  it('decoupe la chaine de zones et ignore les libelles vides', () => {
    expect(toStaffMember(dto).zoneLabels).toEqual(['Atelier A', 'Atelier B']);
  });

  it('expose le role dynamique quand le serveur le fournit', () => {
    const member = toStaffMember({ ...dto, roleId: 'role-9', roleRef: { id: 'role-9', name: "Chef d'équipe" } });
    expect(member.roleId).toBe('role-9');
    expect(member.roleName).toBe("Chef d'équipe");
  });

  it('retombe sur null pour un compte anterieur au RBAC dynamique', () => {
    const member = toStaffMember(dto);
    expect(member.roleId).toBeNull();
    expect(member.roleName).toBeNull();
  });
});

describe('zones — aller-retour', () => {
  it('reconstruit la chaine attendue par le serveur', () => {
    expect(toZoneField(['A', 'B'])).toBe('A,B');
    expect(toZoneLabels(toZoneField(['A', 'B']))).toEqual(['A', 'B']);
    expect(toZoneLabels(null)).toEqual([]);
  });
});
