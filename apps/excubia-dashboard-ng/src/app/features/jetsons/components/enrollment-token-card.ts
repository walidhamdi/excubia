import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of, switchMap } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { JetsonsApi } from '@domain/jetsons/jetsons.api';
import { CopyButton } from './copy-button';

const MASK = '••••••••-••••-••••-••••-••••••••••••';

/**
 * Jeton d'enrolement de la societe — l'enrolement AUTOMATIQUE.
 *
 * Configure sur un boitier, il le fait entrer dans la flotte de la societe des
 * son demarrage : il apparait alors dans l'onglet Boitier des machines, pret
 * a etre affecte, sans passer par la plateforme. Masque par defaut : c'est
 * un secret de rattachement.
 */
@Component({
  selector: 'app-enrollment-token-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, CopyButton],
  styles: `
    :host {
      display: block;
      margin-bottom: 1rem;
      padding: 0.875rem 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md);
      background: var(--p-content-background);
    }
    h2 {
      font-size: 0.9375rem;
      margin: 0 0 0.25rem;
    }
    p {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin: 0 0 0.625rem;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      flex-wrap: wrap;
    }
    code {
      font-size: 0.8125rem;
      word-break: break-all;
    }
  `,
  template: `
    <h2>Enrôlement automatique</h2>
    <p>
      Configurez ce jeton sur un boîtier : à son démarrage il rejoint votre société et apparaît
      dans l'onglet Boîtier de vos machines. Sans jeton, le boîtier affiche un code d'appairage à
      saisir dans ce même onglet.
    </p>
    @if (token(); as value) {
      <div class="row">
        <code>{{ revealed() ? value : mask }}</code>
        <p-button
          [icon]="revealed() ? 'pi pi-eye-slash' : 'pi pi-eye'"
          [text]="true"
          severity="secondary"
          size="small"
          [ariaLabel]="revealed() ? 'Masquer le jeton' : 'Afficher le jeton'"
          (onClick)="revealed.set(!revealed())"
        />
        <app-copy-button [value]="value" ariaLabel="Copier le jeton d'enrôlement" />
      </div>
    } @else if (token() === null) {
      <p>Jeton indisponible.</p>
    }
  `,
})
export class EnrollmentTokenCard {
  /** Societe visee — requise pour un SUPER_ADMIN, ignoree sinon (le serveur l'impose). */
  readonly companyId = input<string | null>(null);

  private readonly api = inject(JetsonsApi);
  protected readonly mask = MASK;
  protected readonly revealed = signal(false);

  /** `undefined` pendant le chargement, `null` en cas d'echec. */
  protected readonly token = toSignal(
    toObservable(this.companyId).pipe(
      switchMap((companyId) =>
        this.api.enrollmentToken(companyId).pipe(
          map((t): string | null => t),
          catchError(() => of(null)),
        ),
      ),
    ),
  );
}
