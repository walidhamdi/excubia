import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { TourService } from './tour.service';

describe('TourService', () => {
  const user = signal<{ id: string } | null>({ id: 'u1' });
  let service: TourService;

  beforeEach(() => {
    localStorage.clear();
    user.set({ id: 'u1' });
    TestBed.configureTestingModule({
      providers: [{ provide: AuthFacade, useValue: { user } }],
    });
    service = TestBed.inject(TourService);
  });

  it('ne demarre pas tout seul sans connexion prealable', () => {
    expect(service.consumeAutoStart('dashboard')).toBe(false);
  });

  it('demarre une seule fois par connexion', () => {
    service.armAutoStart();
    expect(service.consumeAutoStart('dashboard')).toBe(true);
    expect(service.consumeAutoStart('dashboard')).toBe(false);
  });

  it('chaque page a sa propre visite dans la meme session', () => {
    service.armAutoStart();
    expect(service.consumeAutoStart('dashboard')).toBe(true);
    expect(service.consumeAutoStart('machines')).toBe(true);
    expect(service.consumeAutoStart('machines')).toBe(false);
  });

  it('ecarter une page n empeche pas les autres', () => {
    service.setDismissed('machines', true);
    service.armAutoStart();
    expect(service.consumeAutoStart('machines')).toBe(false);
    expect(service.consumeAutoStart('dashboard')).toBe(true);
  });

  it('redemarre a chaque nouvelle connexion tant que "J ai compris" n est pas coche', () => {
    service.armAutoStart();
    service.consumeAutoStart('dashboard');
    service.armAutoStart();
    expect(service.consumeAutoStart('dashboard')).toBe(true);
  });

  it('ne demarre plus une fois ecartee, et le flag arme est quand meme consomme', () => {
    service.setDismissed('dashboard', true);
    service.armAutoStart();
    expect(service.consumeAutoStart('dashboard')).toBe(false);
    service.setDismissed('dashboard', false);
    expect(service.consumeAutoStart('dashboard')).toBe(false);
  });

  it('decocher annule le choix', () => {
    service.setDismissed('dashboard', true);
    service.setDismissed('dashboard', false);
    service.armAutoStart();
    expect(service.consumeAutoStart('dashboard')).toBe(true);
  });

  it('memorise le choix par utilisateur et par visite', () => {
    service.setDismissed('dashboard', true);
    expect(service.isDismissed('dashboard')).toBe(true);
    expect(service.isDismissed('machines')).toBe(false);
    user.set({ id: 'u2' });
    expect(service.isDismissed('dashboard')).toBe(false);
  });

  it('sans utilisateur connecte, rien n est memorise', () => {
    user.set(null);
    service.setDismissed('dashboard', true);
    expect(service.isDismissed('dashboard')).toBe(false);
    expect(localStorage.length).toBe(0);
  });
});
