import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import type { AuthenticatedUser } from '@core/models/authenticated-user.model';
import type { AuthenticatedUserDto, LoginRequestDto, LoginResponseDto, RefreshResponseDto } from './auth.dto';
import { toAuthenticatedUser } from './auth.mapper';

/**
 * Transport pur : une requete, un mapping, rien d'autre.
 *
 * Aucune logique de session ici (ni ecriture de jeton, ni navigation) — cela
 * appartient aux effects. Ce service reste ainsi trivialement testable et
 * reutilisable.
 */
@Injectable({ providedIn: 'root' })
export class AuthApiService {
  private readonly http = inject(HttpClient);

  login(
    credentials: LoginRequestDto,
  ): Observable<{ token: string; refreshToken: string | null; user: AuthenticatedUser }> {
    return this.http.post<LoginResponseDto>('/auth/login', credentials).pipe(
      map((dto) => ({
        token: dto.token,
        refreshToken: dto.refreshToken ?? null,
        user: toAuthenticatedUser(dto.user),
      })),
    );
  }

  /** Echange le refresh token contre une session neuve (rotation). */
  refresh(refreshToken: string): Observable<RefreshResponseDto> {
    return this.http.post<RefreshResponseDto>('/auth/refresh', { refreshToken });
  }

  /** Restaure une session a partir d'un jeton deja present. */
  me(): Observable<AuthenticatedUser> {
    return this.http.get<AuthenticatedUserDto>('/auth/me').pipe(map(toAuthenticatedUser));
  }
}
