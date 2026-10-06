import { TestBed } from '@angular/core/testing';
import type { AccessRole } from '@domain/roles/role.model';
import { RoleCard } from './role-card';

const supervisor: AccessRole = {
  id: 'r-sup',
  slug: 'supervisor',
  name: 'Superviseur',
  description: null,
  companyId: null,
  isSystem: true,
  customized: false,
  scopeKind: 'COMPANY',
  permissions: ['ticket:read'],
  userCount: 2,
};

const render = (role: AccessRole, canEdit: boolean) => {
  const fixture = TestBed.createComponent(RoleCard);
  fixture.componentRef.setInput('role', role);
  fixture.componentRef.setInput('canManage', true);
  fixture.componentRef.setInput('canEdit', canEdit);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const button = (label: string) => el.querySelector(`[aria-label^="${label}"]`);
  return { fixture, el, button };
};

describe('RoleCard', () => {
  it('rôle système, sans droit de modification : dupliquer seulement', () => {
    const { button } = render(supervisor, false);
    expect(button('Dupliquer')).not.toBeNull();
    expect(button('Modifier')).toBeNull();
    expect(button('Supprimer')).toBeNull();
  });

  it('rôle système modifiable : crayon, jamais de suppression', () => {
    const { button } = render(supervisor, true);
    expect(button('Modifier')).not.toBeNull();
    expect(button('Supprimer')).toBeNull();
    expect(button('Rétablir')).toBeNull();
  });

  it('rôle système modifié : étiquette « Modifié » et bouton Rétablir qui émet', () => {
    const { fixture, el, button } = render({ ...supervisor, customized: true }, true);
    expect(el.textContent).toContain('Modifié');
    let emitted = 0;
    fixture.componentInstance.reset.subscribe(() => emitted++);
    (button('Rétablir')!.querySelector('button') ?? (button('Rétablir') as HTMLElement)).dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    expect(emitted).toBe(1);
  });
});
