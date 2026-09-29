import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import type { MachineSleep } from '@domain/machines/machine.model';
import { LiveDuration } from '../live-duration/live-duration';

/**
 * Delai de confirmation d'un reveil en attente, avant reveil automatique.
 * Valeur serveur en dur (pas encore exposee par les reglages) — meme borne
 * que le tableau de bord React.
 */
const PENDING_TIMEOUT_MS = 15 * 60_000;

const SOURCE_LABELS: Readonly<Record<string, string>> = {
  ADMIN_DASHBOARD: 'administrateur (tableau de bord)',
  TECH_JETSON: 'technicien (boîtier)',
  TECH_MOBILE: 'technicien (mobile)',
};

/**
 * Bandeau de veille — presentationnel.
 *
 * Deux etats : en veille (echeance a venir ou depassee), et reveil EN ATTENTE
 * de decision, prioritaire a l'affichage. Les comptes a rebours passent par
 * `app-live-duration`, seul composant qui bat a la seconde.
 */
@Component({
  selector: 'app-sleep-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, ButtonModule, LiveDuration],
  styles: `
    :host {
      display: block;
    }
    .banner {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
      flex-wrap: wrap;
      padding: 0.875rem 1rem;
      border-radius: var(--p-content-border-radius);
      border-left: 4px solid var(--p-purple-500);
      background: var(--p-content-background);
      border-top: 1px solid var(--p-content-border-color);
      border-right: 1px solid var(--p-content-border-color);
      border-bottom: 1px solid var(--p-content-border-color);
    }
    .banner--warn {
      border-left-color: var(--p-orange-500);
    }
    .banner--danger {
      border-left-color: var(--p-red-500);
    }
    .title {
      font-weight: 700;
      margin-bottom: 0.25rem;
    }
    .detail {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin-top: 0.125rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
  `,
  template: `
    @if (sleep(); as s) {
      <div
        class="banner"
        [class.banner--warn]="pending() || overdue()"
        [class.banner--danger]="pending()"
        role="status"
      >
        <div>
          @if (pending()) {
            <div class="title"><i class="pi pi-bell" aria-hidden="true"></i> Décision requise</div>
            <div>La durée de veille est dépassée. La maintenance est-elle terminée ?</div>
            @if (pendingDeadline(); as deadline) {
              <div class="detail">
                Réveil automatique dans <app-live-duration [anchor]="deadline" mode="until" /> sans
                action.
              </div>
            }
          } @else {
            <div class="title">
              <i class="pi pi-moon" aria-hidden="true"></i> En veille{{
                overdue() ? ' — durée dépassée' : ''
              }}
            </div>
            @if (expectedEnd(); as end) {
              <div class="detail">
                @if (overdue()) {
                  Dépassement : <app-live-duration [anchor]="end" />
                } @else {
                  Temps restant : <app-live-duration [anchor]="end" mode="until" />
                }
                · fin prévue {{ end | date: 'short' }}
              </div>
            } @else {
              <div class="detail">Veille manuelle sans durée définie — réveil manuel requis.</div>
            }
          }
          @if (s.reason) {
            <div class="detail">Motif : {{ s.reason }}</div>
          }
          @if (source(); as from) {
            <div class="detail">Activée par : {{ from }}</div>
          }
          @if (s.autoWake) {
            <div class="detail">Réveil automatique si une activité capteur est détectée.</div>
          }
        </div>
        @if (canAct()) {
          <div class="actions">
            <p-button
              label="Réveiller maintenant"
              icon="pi pi-sun"
              size="small"
              [loading]="saving()"
              (onClick)="wake.emit()"
            />
            <p-button
              label="+30 min"
              severity="secondary"
              [outlined]="true"
              size="small"
              [disabled]="saving()"
              (onClick)="extend.emit(30)"
            />
            <p-button
              label="+1 h"
              severity="secondary"
              [outlined]="true"
              size="small"
              [disabled]="saving()"
              (onClick)="extend.emit(60)"
            />
          </div>
        }
      </div>
    }
  `,
})
export class SleepBanner {
  readonly sleep = input<MachineSleep | null>(null);
  readonly canAct = input(false);
  readonly saving = input(false);

  readonly wake = output<void>();
  readonly extend = output<number>();

  protected readonly pending = computed(() => this.sleep()?.wakePending ?? false);

  protected readonly expectedEnd = computed(() => {
    const end = this.sleep()?.expectedEndAt;
    return end ? Date.parse(end) : null;
  });

  /**
   * Evalue a l'arrivee de chaque version de la machine, pas a la seconde : le
   * passage « restant -> depasse » est rattrape par le serveur (reveil en
   * attente, pousse par le socket).
   */
  protected readonly overdue = computed(() => {
    const end = this.expectedEnd();
    return end !== null && end < Date.now();
  });

  protected readonly pendingDeadline = computed(() => {
    const since = this.sleep()?.wakePendingSince;
    return since ? Date.parse(since) + PENDING_TIMEOUT_MS : null;
  });

  protected readonly source = computed(() => {
    const from = this.sleep()?.startedFrom;
    return from ? (SOURCE_LABELS[from] ?? from) : null;
  });
}
