import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TagModule } from 'primeng/tag';
import type { Machine } from '@domain/machines/machine.model';
import type { LatestReading } from '@core/realtime/live-machines.store';
import { StatusTag } from '@shared/ui/status-tag';
import { Sparkline } from '@shared/ui/sparkline';

/** Seuils d'affichage (A pour le courant, score 0–1 pour la vibration), repris de la version React. */
export const CURRENT_THRESHOLDS = { warn: 5, danger: 8 } as const;
export const VIBRATION_THRESHOLDS = { warn: 0.5, danger: 0.8 } as const;

type Level = 'ok' | 'warn' | 'danger' | 'none';

const levelOf = (reading: LatestReading | null, t: { warn: number; danger: number }): Level =>
  reading === null
    ? 'none'
    : reading.value > t.danger
      ? 'danger'
      : reading.value > t.warn
        ? 'warn'
        : 'ok';

/**
 * Carte machine du tableau de bord — PRESENTATIONNELLE : elle recoit la
 * machine et ses mesures, n'injecte rien. La page lui passe les signaux par
 * machine du store temps reel, donc au plus une mise a jour par seconde.
 */
@Component({
  selector: 'app-machine-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, DecimalPipe, TagModule, StatusTag, Sparkline],
  styles: `
    a {
      display: block;
      height: 100%;
      padding: 0.75rem 0.875rem;
      border: 1px solid var(--p-content-border-color);
      border-left: 3px solid var(--p-text-muted-color);
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-background);
      color: inherit;
      text-decoration: none;
    }
    a:hover {
      border-color: var(--p-primary-color);
    }
    a:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: 2px;
    }
    .s-RUNNING {
      border-left-color: var(--p-green-500);
    }
    .s-IDLE {
      border-left-color: var(--p-blue-400);
    }
    .s-ERROR,
    .s-wake {
      border-left-color: var(--p-red-500);
    }
    .s-PLANNED_STOP,
    .s-MAINTENANCE,
    .s-SLEEP {
      border-left-color: var(--p-orange-400);
    }
    .head {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      align-items: flex-start;
      margin-bottom: 0.5rem;
    }
    .name {
      font-weight: 700;
      font-size: 0.875rem;
      overflow-wrap: anywhere;
    }
    .meta {
      font-size: 0.6875rem;
      color: var(--p-text-muted-color);
      margin-top: 0.125rem;
    }
    .tags {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 0.25rem;
    }
    .dot {
      display: inline-block;
      width: 0.5rem;
      height: 0.5rem;
      border-radius: 50%;
      background: var(--p-text-muted-color);
      margin-right: 0.25rem;
    }
    .dot.on {
      background: var(--p-green-500);
    }
    .dot.off {
      background: var(--p-red-500);
    }
    .metric {
      display: grid;
      grid-template-columns: 5.5rem 3.5rem 1fr;
      align-items: center;
      gap: 0.5rem;
      padding: 0.25rem 0.5rem;
      border-radius: var(--p-content-border-radius);
      background: var(--p-content-hover-background);
      font-size: 0.75rem;
      margin-top: 0.25rem;
    }
    .metric .value {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
    app-sparkline {
      height: 1.25rem;
    }
    .ok {
      color: var(--p-green-600);
    }
    .warn {
      color: var(--p-orange-500);
    }
    .danger {
      color: var(--p-red-500);
    }
    .none {
      color: var(--p-text-muted-color);
    }
  `,
  template: `
    @let m = machine();
    <a [routerLink]="['/machines', m.id]" [class]="'s-' + stateClass()">
      <div class="head">
        <div>
          <div class="name">{{ m.name }}</div>
          <div class="meta">
            {{ m.zone?.name ?? 'Sans zone' }}
            @if (m.line) {
              · {{ m.line }}
            }
          </div>
          <div class="meta">
            <span
              class="dot"
              [class.on]="jetsonState() === 'on'"
              [class.off]="jetsonState() === 'off'"
              aria-hidden="true"
            ></span>
            {{ jetsonText() }}
          </div>
        </div>
        <div class="tags" data-tour="machine-state">
          @if (m.state) {
            <app-status-tag kind="state" [value]="m.state.category" />
          } @else {
            <app-status-tag kind="machine" [value]="m.status" />
          }
          @if (m.sleep) {
            <p-tag
              [severity]="m.sleep.wakePending ? 'danger' : 'secondary'"
              [value]="m.sleep.wakePending ? 'Réveil en attente' : 'En veille'"
              icon="pi pi-moon"
            />
          }
        </div>
      </div>

      <div class="metric" data-tour="machine-current">
        <span>Courant</span>
        <span class="value" [class]="currentLevel()">
          {{ current() === null ? '—' : (current()!.value | number: '1.1-1') + ' A' }}
        </span>
        <app-sparkline
          [values]="currentSeries()"
          [threshold]="currentDanger"
          [color]="currentLevel() === 'danger' ? 'var(--p-red-500)' : 'var(--p-primary-color)'"
          label="Tendance du courant"
        />
      </div>
      <div class="metric" data-tour="machine-vibration">
        <span>Vibration</span>
        <span class="value" [class]="vibrationLevel()">
          {{ vibration() === null ? '—' : (vibration()!.value | number: '1.2-2') }}
        </span>
        <app-sparkline
          [values]="vibrationSeries()"
          [threshold]="vibrationDanger"
          [color]="vibrationLevel() === 'danger' ? 'var(--p-red-500)' : 'var(--p-orange-500)'"
          label="Tendance du score de vibration"
        />
      </div>
    </a>
  `,
})
export class MachineCard {
  readonly machine = input.required<Machine>();
  readonly current = input<LatestReading | null>(null);
  readonly currentSeries = input<readonly number[]>([]);
  readonly vibration = input<LatestReading | null>(null);
  readonly vibrationSeries = input<readonly number[]>([]);

  protected readonly currentDanger = CURRENT_THRESHOLDS.danger;
  protected readonly vibrationDanger = VIBRATION_THRESHOLDS.danger;

  protected readonly currentLevel = computed(() => levelOf(this.current(), CURRENT_THRESHOLDS));
  protected readonly vibrationLevel = computed(() =>
    levelOf(this.vibration(), VIBRATION_THRESHOLDS),
  );

  protected readonly stateClass = computed(() => {
    const m = this.machine();
    if (m.sleep?.wakePending) return 'wake';
    if (m.sleep) return 'SLEEP';
    return m.state?.category ?? m.status;
  });

  protected readonly jetsonState = computed(() => {
    const jetson = this.machine().jetson;
    return jetson === null ? 'none' : jetson.online ? 'on' : 'off';
  });

  protected readonly jetsonText = computed(() => {
    const jetson = this.machine().jetson;
    if (!jetson) return 'Aucun boîtier';
    return `${jetson.label} · ${jetson.online ? 'en ligne' : 'hors ligne'}`;
  });
}
