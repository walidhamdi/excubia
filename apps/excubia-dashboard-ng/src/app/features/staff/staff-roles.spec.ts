import { describe, expect, it } from 'vitest';
import type { AssignableRole, StaffMember } from '@domain/staff/staff-member.model';
import {
  buildRoleOptions,
  defaultRoleValue,
  isRoleSelectable,
  memberRoleValue,
  planRoleOnCreate,
  planRoleOnEdit,
  roleLabelOf,
} from './staff-roles';

const role = (overrides: Partial<AssignableRole>): AssignableRole => ({
  id: 'r',
  slug: null,
  name: 'Rôle',
  isSystem: false,
  permissions: [],
  ...overrides,
});

const ROLES: AssignableRole[] = [
  role({ id: 'r-super', slug: 'super_admin', name: 'Super Admin', isSystem: true, permissions: ['company:create'] }),
  role({ id: 'r-tech', slug: 'technician', name: 'Technicien', isSystem: true, permissions: ['ticket:read'] }),
  role({ id: 'r-sup', slug: 'supervisor', name: 'Superviseur', isSystem: true, permissions: ['ticket:read', 'ticket:assign'] }),
  role({ id: 'r-chef', name: "Chef d'équipe", permissions: ['ticket:read'] }),
];

const member = (overrides: Partial<StaffMember> = {}): StaffMember => ({
  id: 'u1',
  name: 'Ahmed',
  email: 'a@x',
  phone: null,
  role: 'TECHNICIAN',
  roleId: 'r-tech',
  roleName: 'Technicien',
  zoneLabels: [],
  skills: [],
  isActive: true,
  companyId: 'c',
  ...overrides,
});

describe('buildRoleOptions', () => {
  it('ecarte le Super Admin, qui ne s attribue jamais par l API', () => {
    const options = buildRoleOptions(ROLES, new Set(['ticket:read', 'ticket:assign', 'company:create']));
    expect(options.map((o) => o.roleId)).toEqual(['r-tech', 'r-sup', 'r-chef']);
  });

  it('marque hors de portee un role dont l acteur ne detient pas toutes les permissions', () => {
    const options = buildRoleOptions(ROLES, new Set(['ticket:read']));
    const supervisor = options.find((o) => o.roleId === 'r-sup')!;
    expect(supervisor.outOfReach).toBe(true);
    expect(supervisor.label).toContain('hors de votre portée');
  });

  it('associe l enum historique aux seuls roles systeme', () => {
    const options = buildRoleOptions(ROLES, new Set(['ticket:read']));
    expect(options.find((o) => o.roleId === 'r-tech')!.legacyRole).toBe('TECHNICIAN');
    expect(options.find((o) => o.roleId === 'r-chef')!.legacyRole).toBeNull();
  });

  it('retombe sur les trois roles systeme quand GET /roles est indisponible', () => {
    const options = buildRoleOptions([], new Set());
    expect(options.map((o) => o.legacyRole)).toEqual(['TECHNICIAN', 'CONTROLLER', 'SUPERVISOR']);
    expect(options.every((o) => o.roleId === null)).toBe(true);
  });
});

describe('selection', () => {
  const options = buildRoleOptions(ROLES, new Set(['ticket:read']));
  const chef = options.find((o) => o.roleId === 'r-chef')!;
  const tech = options.find((o) => o.roleId === 'r-tech')!;

  it('sans role:assign, seul un role systeme reste possible, et seulement a la creation', () => {
    expect(isRoleSelectable(tech, 'create', false)).toBe(true);
    expect(isRoleSelectable(chef, 'create', false)).toBe(false);
    expect(isRoleSelectable(tech, 'edit', false)).toBe(false);
  });

  it('pre-selectionne Technicien a la creation', () => {
    expect(defaultRoleValue(options, true)).toBe('r-tech');
  });

  it('retrouve le role courant du membre', () => {
    expect(memberRoleValue(member({ roleId: 'r-chef' }), options)).toBe('r-chef');
    expect(memberRoleValue(member({ roleId: 'inconnu' }), options)).toBeNull();
  });
});

describe('planRoleOnCreate', () => {
  const options = buildRoleOptions(ROLES, new Set(['ticket:read']));

  it('un role systeme part dans POST /users, sans attribution separee', () => {
    const tech = options.find((o) => o.roleId === 'r-tech');
    expect(planRoleOnCreate(tech, true)).toEqual({ role: 'TECHNICIAN', assignRoleId: null });
  });

  it('un role personnalise est attribue apres creation', () => {
    const chef = options.find((o) => o.roleId === 'r-chef');
    expect(planRoleOnCreate(chef, true)).toEqual({ role: null, assignRoleId: 'r-chef' });
    expect(planRoleOnCreate(chef, false)).toEqual({ role: null, assignRoleId: null });
  });
});

describe('planRoleOnEdit', () => {
  const options = buildRoleOptions(ROLES, new Set(['ticket:read']));
  const chef = options.find((o) => o.roleId === 'r-chef');

  it('n attribue que si le role change et que l acteur en a le droit', () => {
    expect(planRoleOnEdit(member(), chef, true)).toBe('r-chef');
    expect(planRoleOnEdit(member({ roleId: 'r-chef' }), chef, true)).toBeNull();
    expect(planRoleOnEdit(member(), chef, false)).toBeNull();
  });
});

describe('roleLabelOf', () => {
  it('prefere le role dynamique a l enum', () => {
    expect(roleLabelOf(member({ roleName: "Chef d'équipe" }))).toBe("Chef d'équipe");
    expect(roleLabelOf(member({ roleName: null, role: 'SUPERVISOR' }))).toBe('Superviseur');
  });
});
