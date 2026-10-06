import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { JetsonPanel } from './jetson-panel';

const render = (canBind: boolean) => {
  const fixture = TestBed.createComponent(JetsonPanel);
  fixture.componentRef.setInput('jetson', null);
  fixture.componentRef.setInput('available', []);
  fixture.componentRef.setInput('canBind', canBind);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const input = el.querySelector<HTMLInputElement>('input[aria-label="Code d\'appairage"]');
  const submit = () => el.querySelector<HTMLButtonElement>('form.claim button[type="submit"]');
  const type = (value: string) => {
    input!.value = value;
    input!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  return { fixture, el, input, submit, type };
};

describe('JetsonPanel — liaison par code d’appairage', () => {
  it('sans droit d’affectation : aucun champ de code', () => {
    const { input } = render(false);
    expect(input).toBeNull();
  });

  it('aucun boîtier disponible : le message oriente vers le jeton ou le code', () => {
    const { el } = render(true);
    expect(el.textContent).toContain('jeton d\'enrôlement');
    expect(el.textContent).toContain('code');
  });

  it('bouton inactif tant que le code n’a pas 8 symboles utiles', () => {
    const { type, submit } = render(true);
    type('K7QM-4X');
    expect(submit()!.disabled).toBe(true);
    type('k7qm 4xzt');
    expect(submit()!.disabled).toBe(false);
  });

  it('soumettre émet le code saisi', () => {
    const { fixture, el, type } = render(true);
    const emitted: string[] = [];
    fixture.componentInstance.claim.subscribe((c) => emitted.push(c));
    type(' K7QM-4XZT ');
    el.querySelector('form.claim')!.dispatchEvent(new Event('submit'));
    expect(emitted).toEqual(['K7QM-4XZT']);
  });
});
