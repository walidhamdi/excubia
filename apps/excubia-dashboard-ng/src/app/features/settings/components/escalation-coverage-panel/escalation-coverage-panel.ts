import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TagModule } from 'primeng/tag';
import type { CoverageReport } from '@domain/escalation/escalation.model';
import { ErrorState, LoadingState } from '@shared/ui/state-views';

/**
 * Couverture d'escalade du parc — presentationnel.
 *
 * Une machine sans politique ne previendra personne, et comme l'etiquette
 * d'apprentissage nait a la resolution d'un ordre, elle cesse aussi
 * silencieusement d'alimenter le jeu de donnees. Ce panneau transforme ce
 * silence en ligne rouge. Quand tout va bien : une seule ligne verte — un
 * ecran qui affiche toujours quelque chose finit par ne plus etre lu.
 */
@Component({
  selector: 'app-escalation-coverage-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, ButtonModule, MessageModule, TagModule, ErrorState, LoadingState],
  styles: `
    :host {
      display: block;
      padding: 0.75rem 0.875rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md);
      background: var(--p-content-background);
      margin-bottom: 1rem;
    }
    h2 {
      font-size: 0.875rem;
      font-weight: 600;
      margin: 0 0 0.5rem;
    }
    .ok {
      color: var(--p-green-600);
      font-size: 0.875rem;
    }
    .badges {
      display: flex;
      gap: 0.375rem;
      flex-wrap: wrap;
      align-items: center;
      margin-bottom: 0.5rem;
    }
    .spacer {
      flex: 1;
    }
    p-message {
      display: block;
      margin-bottom: 0.5rem;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.25rem;
    }
    li {
      display: grid;
      grid-template-columns: minmax(8rem, 1.2fr) minmax(5rem, 1fr) minmax(6rem, 1fr) minmax(8rem, 1.4fr);
      gap: 0.5rem;
      align-items: center;
      padding: 0.375rem 0.625rem;
      border-left: 3px solid var(--status);
      background: var(--p-content-hover-background);
      border-radius: var(--p-border-radius-sm);
      font-size: 0.8125rem;
    }
    @media (max-width: 640px) {
      li {
        grid-template-columns: 1fr 1fr;
      }
    }
    li.ok-row {
      --status: var(--p-green-500);
    }
    li.fallback {
      --status: var(--p-amber-500);
    }
    li.missing {
      --status: var(--p-red-500);
    }
    .name {
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .muted {
      color: var(--p-text-muted-color);
    }
    .verdict {
      text-align: right;
    }
    li.missing .verdict {
      color: var(--p-red-500);
    }
    li.fallback .verdict {
      color: var(--p-amber-600);
    }
  `,
  template: `
    <h2>Couverture d'escalade</h2>
    @if (failureMessage(); as message) {
      <app-error-state [message]="message" (retry)="retry.emit()" />
    } @else if (!coverage()) {
      <app-loading-state [rows]="2" />
    } @else if (allCovered()) {
      <div class="ok" role="status" data-tour="coverage-ok">
        <i class="pi pi-check-circle" aria-hidden="true"></i>
        Les {{ coverage()!.total }} machines ont leur politique d'escalade.
      </div>
    } @else {
      <div class="badges" data-tour="coverage-badges">
        @if (coverage()!.missingAndActive) {
          <p-tag severity="danger" [value]="coverage()!.missingAndActive + ' active(s) sans politique'" />
        }
        @if (coverage()!.missingSilent) {
          <p-tag severity="warn" [value]="coverage()!.missingSilent + ' sans politique (silencieuses)'" />
        }
        @if (coverage()!.fallbackOnly) {
          <p-tag severity="warn" [value]="coverage()!.fallbackOnly + ' sur règle par défaut'" />
        }
        <span class="spacer"></span>
        <p-button
          data-tour="coverage-toggle"
          size="small"
          [text]="true"
          [label]="showAll() ? 'Voir seulement les problèmes' : 'Voir les ' + coverage()!.total + ' machines'"
          (onClick)="showAll.set(!showAll())"
        />
      </div>

      @if (coverage()!.missingAndActive) {
        <p-message data-tour="coverage-alert" severity="error" size="small">
          Ces machines produisent de la télémétrie mais aucune règle ne leur correspond : en cas de panne,
          personne ne sera prévenu — et aucune étiquette d'apprentissage ne sera produite.
        </p-message>
      }

      <ul>
        @for (row of rows(); track row.machineId) {
          <li
            data-tour="coverage-row"
            [class.ok-row]="row.status === 'ok'"
            [class.fallback]="row.status === 'fallback'"
            [class.missing]="row.status === 'missing'"
          >
            <span class="name">{{ row.machine }}</span>
            <span class="muted">{{ row.zone ?? '—' }}@if (row.company) { · {{ row.company }}}</span>
            <span class="muted">
              {{ row.eventCount ? (row.eventCount | number) + ' relevés' : 'silencieuse' }}
            </span>
            <span class="verdict">
              @switch (row.status) {
                @case ('ok') { {{ row.rule }} }
                @case ('fallback') { Règle par défaut seulement }
                @default { Aucune politique }
              }
            </span>
          </li>
        }
      </ul>
    }
  `,
})
export class EscalationCoveragePanel {
  readonly coverage = input<CoverageReport | null>(null);
  readonly failureMessage = input<string | null>(null);
  readonly retry = output<void>();

  protected readonly showAll = signal(false);
  protected readonly allCovered = computed(() => {
    const coverage = this.coverage();
    return !!coverage && coverage.missing === 0 && coverage.fallbackOnly === 0;
  });
  protected readonly rows = computed(() => {
    const machines = this.coverage()?.machines ?? [];
    return this.showAll() ? machines : machines.filter((row) => row.status !== 'ok');
  });
}
