import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { LEARNING_MODE } from '@shared/labels';
import { StatusTag } from '@shared/ui/status-tag';
import { ErrorState } from '@shared/ui/state-views';
import type { Machine } from '@domain/machines/machine.model';
import { LEARNING_MODES, LEARNING_MODE_HINTS, type LearningMode } from '@domain/learning/learning.model';
import { LearningStore } from '../../learning.store';

const MODE_OPTIONS = LEARNING_MODES.map((mode) => ({
  mode,
  label: LEARNING_MODE[mode]?.label ?? mode,
  hint: LEARNING_MODE_HINTS[mode],
}));

/**
 * Apprentissage — par machine, parce que chaque machine a son propre
 * historique : observer (aucune alerte), faire valider (alertes soumises aux
 * techniciens), puis activer (seuils appliques, escalade declenchee).
 */
@Component({
  selector: 'app-learning-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    ButtonModule,
    TableModule,
    InputTextModule,
    IconFieldModule,
    InputIconModule,
    StatusTag,
    ErrorState,
  ],
  providers: [LearningStore],
  styles: `
    .legend {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: 0.5rem;
      margin-bottom: 1rem;
    }
    .legend div {
      padding: 0.5rem 0.75rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md);
      font-size: 0.8125rem;
    }
    .legend .count {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      margin-left: 0.25rem;
    }
    .legend p {
      margin: 0.25rem 0 0;
      color: var(--p-text-muted-color);
      font-size: 0.75rem;
    }
    .toolbar {
      display: flex;
      align-items: flex-end;
      gap: 1rem;
      flex-wrap: wrap;
      margin-bottom: 0.75rem;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    label {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .duration {
      width: 8rem;
    }
    .error {
      font-size: 0.75rem;
      color: var(--p-red-500);
    }
    .modes {
      display: flex;
      gap: 0.25rem;
      flex-wrap: wrap;
      justify-content: flex-end;
    }
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.8125rem;
    }
  `,
  template: `
    <div class="legend">
      @for (option of modeOptions; track option.mode) {
        <div>
          <app-status-tag kind="learning" [value]="option.mode" />
          <span class="count">{{ store.counts()[option.mode] }}</span>
          <p>{{ option.hint }}</p>
        </div>
      }
    </div>

    <div class="toolbar">
      <p-iconfield>
        <p-inputicon styleClass="pi pi-search" />
        <input
          pInputText
          type="search"
          placeholder="Rechercher une machine"
          aria-label="Rechercher une machine"
          [value]="store.search()"
          (input)="store.setSearch($any($event.target).value)"
        />
      </p-iconfield>
      <div class="field">
        <label for="learningDuration">Durée d'apprentissage (jours, facultatif)</label>
        <input
          pInputText
          id="learningDuration"
          class="duration"
          type="number"
          min="1"
          max="365"
          placeholder="Par défaut"
          [formControl]="duration"
        />
        @if (duration.invalid) {
          <span class="error" role="alert">Entre 1 et 365 jours.</span>
        }
      </div>
    </div>

    @if (store.loadFailure() && !store.machines().length) {
      <app-error-state [message]="store.loadFailure()!.message" (retry)="store.reload()" />
    } @else {
      <p-table
        [value]="rows()"
        [loading]="store.loading() && !store.loaded()"
        dataKey="id"
        size="small"
        [rowTrackBy]="trackById"
        [tableStyle]="{ 'min-width': '36rem' }"
      >
        <ng-template #header>
          <tr>
            <th scope="col">Machine</th>
            <th scope="col">Zone</th>
            <th scope="col">Mode actuel</th>
            <th scope="col" style="text-align: right">Changer de mode</th>
          </tr>
        </ng-template>
        <ng-template #body let-machine>
          <tr>
            <td>{{ machine.name }}</td>
            <td class="muted">{{ machine.zone?.name ?? '—' }}</td>
            <td><app-status-tag kind="learning" [value]="machine.learningMode" /></td>
            <td>
              <div class="modes" role="group" [attr.aria-label]="'Mode d’apprentissage de ' + machine.name">
                @for (option of modeOptions; track option.mode) {
                  <p-button
                    size="small"
                    [label]="option.label"
                    [outlined]="machine.learningMode !== option.mode"
                    [severity]="machine.learningMode === option.mode ? 'primary' : 'secondary'"
                    [disabled]="store.saving() || machine.learningMode === option.mode || duration.invalid"
                    [loading]="store.busyId() === machine.id && store.busyMode() === option.mode"
                    [attr.aria-pressed]="machine.learningMode === option.mode"
                    (onClick)="apply(machine, option.mode)"
                  />
                }
              </div>
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage>
          <tr>
            <td colspan="4" style="text-align: center; padding: 2rem">
              {{ store.search() ? 'Aucune machine ne correspond.' : 'Aucune machine.' }}
            </td>
          </tr>
        </ng-template>
      </p-table>
    }
  `,
})
export class LearningPage {
  protected readonly store = inject(LearningStore);
  protected readonly modeOptions = MODE_OPTIONS;

  protected readonly duration = new FormControl<number | null>(null, [Validators.min(1), Validators.max(365)]);
  private readonly durationValue = toSignal(this.duration.valueChanges, { initialValue: null });

  protected readonly rows = computed((): Machine[] => [...this.store.machines()]);
  protected readonly trackById = (_: number, machine: Machine) => machine.id;

  protected apply(machine: Machine, mode: LearningMode): void {
    const days = this.durationValue();
    void this.store.setMode(machine.id, mode, days ? Math.round(Number(days)) : null);
  }
}
