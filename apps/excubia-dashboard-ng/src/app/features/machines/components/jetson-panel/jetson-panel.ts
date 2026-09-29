import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import type { MachineJetsonRef } from '@domain/machines/machine.model';
import type { AvailableJetson, JetsonHealth } from '@domain/machines/machine-detail.model';
import { EmptyState, LoadingState } from '@shared/ui/state-views';
import { DurationPipe } from '@shared/pipes/duration.pipe';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';

/**
 * Boitier d'une machine : ce qu'il rapporte de lui-meme, et son affectation —
 * presentationnel.
 *
 * Le serveur dit POURQUOI il n'a rien : un boitier jamais entendu et un
 * boitier devenu muet ne s'interpretent pas pareil, et un « 0 % CPU » invente
 * les confondrait.
 */
@Component({
  selector: 'app-jetson-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    ButtonModule,
    TagModule,
    EmptyState,
    LoadingState,
    DurationPipe,
    RelativeTimePipe,
  ],
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
    .name {
      font-weight: 700;
    }
    .meta {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      margin-top: 0.25rem;
      word-break: break-all;
    }
    .cells {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr));
      gap: 0.5rem;
    }
    .cell {
      padding: 0.5rem 0.625rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md);
    }
    .cell__label {
      font-size: 0.6875rem;
      color: var(--p-text-muted-color);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .cell__value {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      margin-top: 0.125rem;
    }
    .hot {
      color: var(--p-red-500);
    }
    .note {
      font-size: 0.8125rem;
      color: var(--p-orange-600);
    }
    h3 {
      font-size: 0.875rem;
      margin: 0 0 0.5rem;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      padding: 0.5rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
      font-size: 0.8125rem;
    }
  `,
  template: `
    @if (jetson(); as current) {
      <div class="head">
        <div>
          <div class="name">{{ current.label }}</div>
          <div class="meta">
            IP {{ current.lastKnownIp ?? '—' }} · matricule {{ current.matricule }}
          </div>
        </div>
        @if (canBind()) {
          <p-button
            label="Détacher"
            icon="pi pi-link"
            severity="warn"
            [outlined]="true"
            size="small"
            [disabled]="saving()"
            (onClick)="unbind.emit(current.id)"
          />
        }
      </div>

      <div>
        <h3>Signal de vie</h3>
        @switch (health()?.kind) {
          @case ('reported') {
            @if (reported(); as h) {
              <div class="meta" style="margin-bottom: 0.5rem">
                <p-tag
                  [value]="h.online ? 'En ligne' : 'Hors ligne'"
                  [severity]="h.online ? 'success' : 'secondary'"
                />
                vu {{ h.lastSeenAt | relativeTime }}
              </div>
              <div class="cells">
                <div class="cell">
                  <div class="cell__label">Fonctionnement</div>
                  <div class="cell__value">{{ h.uptimeSec | duration }}</div>
                </div>
                <div class="cell">
                  <div class="cell__label">Temp. CPU</div>
                  <div class="cell__value" [class.hot]="(h.cpuTempC ?? 0) > 80">
                    {{ h.cpuTempC === null ? '—' : (h.cpuTempC | number: '1.1-1') + ' °C' }}
                  </div>
                </div>
                <div class="cell">
                  <div class="cell__label">CPU</div>
                  <div class="cell__value">
                    {{ h.cpuPercent === null ? '—' : (h.cpuPercent | number: '1.0-0') + ' %' }}
                  </div>
                </div>
                <div class="cell">
                  <div class="cell__label">Mémoire</div>
                  <div class="cell__value">
                    {{
                      h.memoryPercent === null ? '—' : (h.memoryPercent | number: '1.0-0') + ' %'
                    }}
                  </div>
                </div>
                <div class="cell">
                  <div class="cell__label">Caméras</div>
                  <div class="cell__value">{{ h.cameras }}</div>
                </div>
                <div class="cell">
                  <div class="cell__label">OCR</div>
                  <div class="cell__value">{{ h.ocrActive ? 'actif' : 'inactif' }}</div>
                </div>
              </div>
            }
          }
          @case ('no-heartbeat') {
            <div class="note">
              Ce boîtier n'a encore jamais émis de heartbeat. Ce n'est pas une mesure à zéro, c'est
              une absence de mesure.
            </div>
          }
          @case ('no-jetson') {
            <div class="meta">Le serveur ne voit aucun boîtier lié à cette machine.</div>
          }
          @default {
            <app-loading-state [rows]="2" />
          }
        }
      </div>
    } @else {
      <app-empty-state
        icon="pi pi-microchip"
        message="Aucun boîtier n'est affecté à cette machine."
      />

      @if (canBind()) {
        <div>
          <h3>Boîtiers disponibles dans la société</h3>
          @if (available().length === 0) {
            <div class="meta">
              Aucun boîtier disponible — allouez-en un depuis la flotte de boîtiers.
            </div>
          } @else {
            <ul>
              @for (candidate of available(); track candidate.id) {
                <li>
                  <span>
                    {{ candidate.label }}
                    <p-tag
                      [value]="candidate.online ? 'En ligne' : 'Hors ligne'"
                      [severity]="candidate.online ? 'success' : 'secondary'"
                    />
                  </span>
                  <p-button
                    label="Affecter"
                    severity="secondary"
                    [outlined]="true"
                    size="small"
                    [disabled]="saving()"
                    (onClick)="bind.emit(candidate.id)"
                  />
                </li>
              }
            </ul>
          }
        </div>
      }
    }
  `,
})
export class JetsonPanel {
  readonly jetson = input<MachineJetsonRef | null>(null);
  readonly health = input<JetsonHealth | null>(null);
  readonly available = input<readonly AvailableJetson[]>([]);
  readonly canBind = input(false);
  readonly saving = input(false);

  readonly bind = output<string>();
  readonly unbind = output<string>();

  /** Rapport effectif, pour ne pas re-tester le type dans chaque cellule du template. */
  protected readonly reported = computed(() => {
    const health = this.health();
    return health?.kind === 'reported' ? health : null;
  });
}
