import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { toApiFailure } from '@core/errors/http-failure.mapper';

export interface PasswordConfirmRequest {
  readonly title: string;
  readonly message: string;
  /** Libelle du bouton de confirmation (defaut : "Confirmer"). */
  readonly confirmLabel?: string;
}

interface Pending extends PasswordConfirmRequest {
  readonly resolve: (confirmed: boolean) => void;
}

/**
 * Redemande le mot de passe avant une action destructive (suppression…).
 *
 * `await confirm.ask({...})` -> vrai si le mot de passe a ete verifie par le
 * serveur (`POST /auth/verify-password`), faux si l'utilisateur annule.
 *
 * LIMITE CONNUE : c'est un garde-fou d'interface. Le serveur ne lie pas la
 * verification a l'action qui suit ; la vraie protection (mot de passe exige
 * PAR l'endpoint destructif) est dans la liste des changements backend.
 */
@Injectable({ providedIn: 'root' })
export class PasswordConfirmService {
  private readonly http = inject(HttpClient);
  private readonly pendingSignal = signal<Pending | null>(null);

  /** Demande en cours, lue par le dialogue monte dans le shell. */
  readonly pending = this.pendingSignal.asReadonly();

  ask(request: PasswordConfirmRequest): Promise<boolean> {
    this.pendingSignal()?.resolve(false);
    return new Promise((resolve) => this.pendingSignal.set({ ...request, resolve }));
  }

  /** Verifie aupres du serveur. Renvoie un message d'erreur, ou null si c'est bon. */
  async submit(password: string): Promise<string | null> {
    const pending = this.pendingSignal();
    if (!pending) return null;
    try {
      const { valid } = await firstValueFrom(this.http.post<{ valid: boolean }>('/auth/verify-password', { password }));
      if (!valid) return 'Mot de passe incorrect.';
      this.pendingSignal.set(null);
      pending.resolve(true);
      return null;
    } catch (error: unknown) {
      return toApiFailure(error).message;
    }
  }

  cancel(): void {
    this.pendingSignal()?.resolve(false);
    this.pendingSignal.set(null);
  }
}
