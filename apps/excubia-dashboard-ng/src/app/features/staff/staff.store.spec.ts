import { describe, expect, it } from 'vitest';
import type { StaffMember } from '@domain/staff/staff-member.model';
import { filterStaff, mergeZoneLabels } from './staff.store';

const member = (overrides: Partial<StaffMember>): StaffMember => ({
  id: 'u',
  name: 'X',
  email: 'x@usine.local',
  phone: null,
  role: 'TECHNICIAN',
  roleId: null,
  roleName: null,
  zoneLabels: [],
  skills: [],
  isActive: true,
  companyId: 'c',
  ...overrides,
});

const members = [
  member({ id: '1', name: 'Zoé', zoneLabels: ['Peinture'], skills: ['électrique'] }),
  member({ id: '2', name: 'Ahmed', roleName: "Chef d'équipe" }),
];

describe('filterStaff', () => {
  it('trie par nom sans filtre', () => {
    expect(filterStaff(members, '').map((m) => m.id)).toEqual(['2', '1']);
  });

  it('cherche dans le role, les zones et les competences, sans tenir compte des accents', () => {
    expect(filterStaff(members, 'chef').map((m) => m.id)).toEqual(['2']);
    expect(filterStaff(members, 'peinture').map((m) => m.id)).toEqual(['1']);
    expect(filterStaff(members, 'electrique').map((m) => m.id)).toEqual(['1']);
  });
});

describe('mergeZoneLabels', () => {
  it('complete le referentiel par les libelles deja portes, sans doublon', () => {
    expect(mergeZoneLabels(['Peinture', 'Assemblage'], members)).toEqual(['Assemblage', 'Peinture']);
    expect(mergeZoneLabels([], members)).toEqual(['Peinture']);
  });
});
