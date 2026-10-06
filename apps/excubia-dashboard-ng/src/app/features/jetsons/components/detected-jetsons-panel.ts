import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import type { DetectedJetson } from '@domain/jetsons/jetsons.model';
import { CopyButton } from './copy-button';

/**
 * Boitiers qui parlent sur le reseau sans etre enregistres. Presentationnel.
 *
 * Rien n'est en base tant qu'on n'adopte pas : la liste est en memoire cote
 * serveur et repart de zero a son redemarrage.
 */
@Component({
  selector: 'app-detected-jetsons-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, TagModule, RelativeTimePipe, CopyButton],
  styles: `
    :host {
      display: block;
      margin-bottom: 1rem;
      border: 1px solid var(--p-orange-300);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
    }
    header {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
      padding: 0.625rem 0.875rem;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    h2 {
      font-size: 0.9375rem;
      margin: 0;
      flex: 1;
    }
    .intro {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      padding: 0.5rem 0.875rem 0;
      margin: 0;
      line-height: 1.5;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0.5rem 0.875rem 0.75rem;
      display: grid;
      gap: 0.375rem;
    }
    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      padding: 0.5rem 0.625rem;
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-hover-background);
    }
    .identity {
      min-width: 0;
      flex: 1;
    }
    .name {
      display: flex;
      align-items: center;
      gap: 0.375rem;
      flex-wrap: wrap;
      font-weight: 600;
    }
    .matricule {
      display: flex;
      align-items: center;
      gap: 0.25rem;
    }
    code,
    .meta {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      word-break: break-all;
    }
    .actions {
      display: flex;
      gap: 0.375rem;
    }
  `,
  template: `
    <header>
      <h2>Détectés — non configurés</h2>
      <p-tag [value]="'' + devices().length" severity="warn" />
      <p-button
        icon="pi pi-refresh"
        [text]="true"
        size="small"
        severity="secondary"
        ariaLabel="Relire les boîtiers détectés"
        [loading]="loading()"
        (onClick)="refresh.emit()"
      />
    </header>
    <p class="intro">
      Ces boîtiers émettent sur le réseau mais ne sont pas enregistrés : rien n'est écrit tant que vous ne les
      adoptez pas. La liste est tenue en mémoire par le serveur.
    </p>
    <ul>
      @for (device of devices(); track device.matricule) {
        <li>
          <div class="identity">
            <div class="name">
              {{ device.label ?? 'Sans nom' }}
              <p-tag [value]="device.online ? 'En ligne' : 'Hors ligne'" [severity]="device.online ? 'success' : 'secondary'" />
              <p-tag [value]="device.source" severity="secondary" />
            </div>
            <div class="matricule">
              <code>{{ device.matricule }}</code>
              <app-copy-button [value]="device.matricule" />
            </div>
            <div class="meta">
              {{ device.ip ?? 'IP inconnue' }} · vu {{ device.lastSeenAt | relativeTime }}
              @if (device.sensors.length) {
                · {{ device.sensors.join(', ') }}
              }
            </div>
          </div>
          @if (canAdopt()) {
            <div class="actions">
              <p-button label="Adopter" icon="pi pi-check" size="small" (onClick)="adopt.emit(device)" />
              @if (canDismiss()) {
                <p-button
                  label="Ignorer"
                  size="small"
                  severity="secondary"
                  [text]="true"
                  [disabled]="busy()"
                  (onClick)="dismiss.emit(device.matricule)"
                />
              }
            </div>
          }
        </li>
      }
    </ul>
  `,
})
export class DetectedJetsonsPanel {
  readonly devices = input.required<readonly DetectedJetson[]>();
  readonly canAdopt = input(false);
  /** Ecarter un detecte reste un geste plateforme. */
  readonly canDismiss = input(false);
  readonly loading = input(false);
  readonly busy = input(false);

  readonly adopt = output<DetectedJetson>();
  readonly dismiss = output<string>();
  readonly refresh = output<void>();
}
