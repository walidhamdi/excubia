import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { MessageModule } from 'primeng/message';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import { DurationPipe } from '@shared/pipes/duration.pipe';
import type { CompanyRef } from '@core/models/company-ref.model';
import type { Jetson } from '@domain/jetsons/jetsons.model';
import { CopyButton } from './copy-button';

export interface BindableMachine {
  readonly id: string;
  readonly label: string;
}

/**
 * Onglet Identite — presentationnel : renommage, allocation, affectation,
 * suppression. Les brouillons (nom, societe, machine) suivent le boitier via
 * `linkedSignal` : une ecriture acceptee les realigne sur le serveur.
 */
@Component({
  selector: 'app-jetson-identity-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, InputTextModule, SelectModule, MessageModule, RelativeTimePipe, DurationPipe, CopyButton],
  styles: `
    section {
      padding: 0.875rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    section:last-child {
      border-bottom: 0;
    }
    h2 {
      font-size: 0.8125rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--p-text-muted-color);
      margin: 0 0 0.5rem;
    }
    label {
      display: block;
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
      margin-bottom: 0.375rem;
    }
    .row {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
      align-items: center;
    }
    .row > input,
    .row > p-select {
      flex: 1 1 14rem;
      min-width: 0;
    }
    .matricule {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    code {
      word-break: break-all;
      font-size: 0.875rem;
    }
    .hint {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      line-height: 1.5;
      margin: 0.375rem 0 0;
    }
    dl {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
      gap: 0.5rem 1rem;
      margin: 0.75rem 0 0;
      font-size: 0.8125rem;
    }
    dt {
      color: var(--p-text-muted-color);
      font-size: 0.75rem;
    }
    dd {
      margin: 0;
    }
  `,
  template: `
    <section>
      <h2>Matricule — non modifiable</h2>
      <div class="matricule">
        <code>{{ jetson().matricule }}</code>
        <app-copy-button [value]="jetson().matricule" label="Copier" />
      </div>
      <p class="hint">
        C'est l'identité que l'appareil émet. La changer ici ne changerait rien de son côté : elle se fixe à la
        déclaration ou à l'adoption, jamais après.
      </p>
      <dl>
        <div><dt>Dernier signe de vie</dt><dd>{{ jetson().lastSignalAt ? (jetson().lastSignalAt | relativeTime) : 'jamais' }}</dd></div>
        <div><dt>Dernière IP</dt><dd>{{ jetson().lastKnownIp ?? '—' }}</dd></div>
        <div><dt>Source</dt><dd>{{ jetson().source }}</dd></div>
        @if (jetson().health; as health) {
          <div><dt>Disponibilité</dt><dd>{{ health.uptimeSeconds | duration }}</dd></div>
          <div><dt>Température CPU</dt><dd>{{ health.cpuTempC === null ? '—' : health.cpuTempC + ' °C' }}</dd></div>
        }
      </dl>
    </section>

    @if (canRename()) {
      <section>
        <label for="jetsonLabel">Nom du boîtier</label>
        <div class="row">
          <input pInputText id="jetsonLabel" maxlength="255" placeholder="Jetson atelier 3" [(ngModel)]="labelDraft" />
          <p-button label="Renommer" size="small" [disabled]="!labelChanged() || saving()" (onClick)="rename.emit(labelDraft())" />
        </div>
        <p class="hint">Le renommage n'affecte que l'inventaire — l'appareil ne s'en aperçoit pas.</p>
      </section>
    }

    @if (canAllocate() && companies().length) {
      <section>
        <label for="jetsonCompany">Usine propriétaire</label>
        <div class="row">
          <p-select
            inputId="jetsonCompany"
            [options]="companyOptions()"
            optionLabel="name"
            optionValue="id"
            placeholder="Pool plateforme"
            [showClear]="true"
            appendTo="body"
            [disabled]="!!jetson().machine"
            [(ngModel)]="companyDraft"
          />
          <p-button
            label="Transférer"
            size="small"
            [disabled]="!companyChanged() || !!jetson().machine || saving()"
            (onClick)="allocate.emit(companyDraft())"
          />
        </div>
        @if (jetson().machine) {
          <p class="hint">Détachez-le de sa machine avant de le transférer.</p>
        }
      </section>
    }

    <section>
      <h2>Machine surveillée</h2>
      @if (jetson().status === 'UNALLOCATED') {
        <p-message severity="warn" text="Ce boîtier n'appartient à aucune usine — allouez-le d'abord." />
      } @else {
        <p class="hint" style="margin: 0 0 0.5rem">
          Actuellement : <strong>{{ jetson().machine?.name ?? 'aucune (disponible)' }}</strong>
        </p>
        @if (canBind()) {
          <label for="jetsonMachine">Affecter à</label>
          <div class="row">
            <p-select
              inputId="jetsonMachine"
              [options]="machineOptions()"
              optionLabel="label"
              optionValue="id"
              placeholder="Choisir une machine"
              [filter]="machineOptions().length > 8"
              [loading]="machinesLoading()"
              appendTo="body"
              [(ngModel)]="machineDraft"
            />
            <p-button
              label="Affecter"
              size="small"
              [disabled]="!machineDraft() || machineDraft() === jetson().machine?.id || saving()"
              (onClick)="bind.emit(machineDraft()!)"
            />
            @if (jetson().machine) {
              <p-button label="Détacher" size="small" severity="secondary" [outlined]="true" [disabled]="saving()" (onClick)="unbind.emit()" />
            }
          </div>
          @if (!machinesLoading() && !machineOptions().length) {
            <p class="hint">
              Aucune machine libre dans la société de ce boîtier.
              @if (isSuperAdmin()) {
                Si la liste est vide, sélectionnez cette société dans l'en-tête.
              }
            </p>
          }
        }
      }
    </section>

    @if (canDelete()) {
      <section>
        <p-button
          label="Supprimer ce boîtier de la flotte"
          icon="pi pi-trash"
          severity="danger"
          [text]="true"
          size="small"
          [disabled]="saving()"
          (onClick)="remove.emit()"
        />
      </section>
    }
  `,
})
export class JetsonIdentityPanel {
  readonly jetson = input.required<Jetson>();
  readonly companies = input<readonly CompanyRef[]>([]);
  readonly machines = input<readonly BindableMachine[]>([]);
  readonly machinesLoading = input(false);
  readonly saving = input(false);
  readonly isSuperAdmin = input(false);
  readonly canRename = input(false);
  readonly canAllocate = input(false);
  readonly canBind = input(false);
  readonly canDelete = input(false);

  readonly rename = output<string>();
  readonly allocate = output<string | null>();
  readonly bind = output<string>();
  readonly unbind = output<void>();
  readonly remove = output<void>();

  protected readonly labelDraft = linkedSignal(() => this.jetson().label ?? '');
  protected readonly companyDraft = linkedSignal<string | null>(() => this.jetson().companyId);
  protected readonly machineDraft = linkedSignal<string | null>(() => this.jetson().machine?.id ?? null);

  protected readonly labelChanged = computed(() => this.labelDraft().trim() !== (this.jetson().label ?? ''));
  protected readonly companyChanged = computed(() => (this.companyDraft() ?? null) !== this.jetson().companyId);

  protected readonly companyOptions = computed(() => [...this.companies()]);
  protected readonly machineOptions = computed(() => [...this.machines()]);
}
