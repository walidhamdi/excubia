import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { toApiFailure } from './http-failure.mapper';

const failure = (status: number, error: unknown, headers?: HttpHeaders) =>
  toApiFailure(new HttpErrorResponse({ status, error, headers }));

describe('toApiFailure', () => {
  it('garde le delai du verrouillage de connexion', () => {
    const result = failure(429, { statusCode: 429, message: 'Trop de tentatives.', retryAfter: 30 });
    expect(result).toMatchObject({ status: 429, message: 'Trop de tentatives.', retryAfterSec: 30 });
  });

  it("lit l'en-tete Retry-After quand le corps ne le porte pas", () => {
    expect(failure(429, {}, new HttpHeaders({ 'Retry-After': '12' })).retryAfterSec).toBe(12);
  });

  it('expose les messages de validation Joi un par un', () => {
    const result = failure(400, { error: 'VALIDATION_FAILED', message: ['"name" is required', '"x" is not allowed'] });
    expect(result.code).toBe('VALIDATION_FAILED');
    expect(result.details).toEqual(['"name" is required', '"x" is not allowed']);
  });

  it("ne montre jamais le detail d'une erreur serveur", () => {
    expect(failure(500, { message: 'PrismaClientKnownRequestError at ...' }).message).not.toContain('Prisma');
  });
});
