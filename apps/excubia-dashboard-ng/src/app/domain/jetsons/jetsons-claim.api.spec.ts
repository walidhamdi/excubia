import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JetsonsApi } from './jetsons.api';
import { MachineDetailApi } from '@domain/machines/machine-detail.api';

describe('Liaison boîtier — transport', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('claimJetson poste le code et la machine sur /jetsons/claim', async () => {
    const done = firstValueFrom(TestBed.inject(MachineDetailApi).claimJetson(' K7QM-4XZT ', 'm1'));
    const req = http.expectOne('/jetsons/claim');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ code: 'K7QM-4XZT', machineId: 'm1' });
    req.flush({ id: 'j1', status: 'BOUND' });
    await expect(done).resolves.toBeUndefined();
  });

  it('enrollmentToken : sans société pour un admin d’usine, avec pour un super-admin', async () => {
    const api = TestBed.inject(JetsonsApi);

    const own = firstValueFrom(api.enrollmentToken(null));
    http.expectOne('/jetsons/enrollment-token').flush({ companyId: 'c1', enrollmentToken: 'tok' });
    await expect(own).resolves.toBe('tok');

    const chosen = firstValueFrom(api.enrollmentToken('c2'));
    http.expectOne('/jetsons/enrollment-token?companyId=c2').flush({ companyId: 'c2', enrollmentToken: 'tok2' });
    await expect(chosen).resolves.toBe('tok2');
  });
});
