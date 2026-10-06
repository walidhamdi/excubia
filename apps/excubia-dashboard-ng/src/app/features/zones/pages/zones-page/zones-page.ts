import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { MessageModule } from 'primeng/message';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { PasswordConfirmService } from '@core/auth/password-confirm.service';
import { PageHeader } from '@shared/ui/page-header';
import { ErrorState } from '@shared/ui/state-views';
import type { Zone } from '@domain/zones/zone.model';
import { ZoneEditorDialog } from '../../components/zone-editor-dialog/zone-editor-dialog';
import { ZonesStore } from '../../zones.store';
import { TourButton } from '@core/tour/tour-button';
import { buildZonesTourSteps } from '../../zones-tour.steps';

/**
 * CRUD des zones — composant CONTENEUR, et page de reference du motif :
 * `providers: [ZonesStore]` (store detruit avec la page), le template ne lit
 * que des signals, les actions passent par le store.
 *
 * Un SUPER_ADMIN doit avoir designe une societe avant de creer : il n'en
 * possede aucune, et le serveur refuserait la creation en 400. On desactive
 * donc l'action plutot que de laisser partir une requete vouee a echouer.
 */
@Component({
  selector: 'app-zones-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    TableModule,
    TagModule,
    MessageModule,
    InputTextModule,
    IconFieldModule,
    InputIconModule,
    PageHeader,
    ErrorState,
    ZoneEditorDialog,
    TourButton,
  ],
  providers: [ZonesStore],
  styles: `
    .toolbar {
      margin-bottom: 0.75rem;
    }
    .actions {
      display: flex;
      gap: 0.375rem;
      justify-content: flex-end;
    }
    p-message {
      display: block;
      margin-bottom: 0.75rem;
    }
  `,
  template: `
    <app-page-header
      title="Zones"
      [subtitle]="store.entities().length + ' zone(s)'"
      data-tour="zones-header"
    >
      <app-tour-button tourId="zones" [steps]="tourSteps" [ready]="tourReady()" />
      <p-button
        data-tour="zones-create"
        label="Ajouter une zone"
        icon="pi pi-plus"
        [disabled]="!canCreate() || tenant.requiresCompanySelection()"
        (onClick)="openCreate()"
      />
    </app-page-header>

    @if (tenant.requiresCompanySelection()) {
      <p-message
        data-tour="zones-company-warning"
        severity="warn"
        text="Sélectionnez une société dans l'en-tête pour pouvoir créer une zone."
      />
    }

    <div class="toolbar">
      <p-iconfield>
        <p-inputicon styleClass="pi pi-search" />
        <input
          data-tour="zones-search"
          pInputText
          type="search"
          placeholder="Rechercher une zone"
          aria-label="Rechercher une zone"
          [value]="store.search()"
          (input)="store.setSearch($any($event.target).value)"
        />
      </p-iconfield>
    </div>

    @if (store.failure() && !store.entities().length) {
      <app-error-state [message]="store.failure()!.message" (retry)="store.load(null)" />
    } @else {
      <p-table [value]="rows()" [loading]="store.loading()" dataKey="id" size="small" [rowTrackBy]="trackById">
        <ng-template #header>
          <tr>
            <th scope="col">Zone</th>
            <th scope="col">Machines</th>
            <th scope="col" style="width: 12rem"><span class="p-hidden-accessible">Actions</span></th>
          </tr>
        </ng-template>
        <ng-template #body let-zone>
          <tr>
            <td data-tour="zone-name">
              {{ zone.name }}
              @if (zone.companyName) {
                <p-tag [value]="zone.companyName" severity="secondary" />
              }
            </td>
            <td data-tour="zone-machines">{{ zone.machineCount }}</td>
            <td>
              <div class="actions">
                @if (canRename()) {
                  <p-button
                    data-tour="zone-rename"
                    label="Renommer"
                    severity="secondary"
                    [outlined]="true"
                    size="small"
                    (onClick)="openRename(zone)"
                  />
                }
                @if (canDelete()) {
                  <p-button
                    data-tour="zone-delete"
                    icon="pi pi-trash"
                    severity="danger"
                    [text]="true"
                    size="small"
                    [ariaLabel]="'Supprimer la zone ' + zone.name"
                    (onClick)="confirmDelete(zone)"
                  />
                }
              </div>
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage>
          <tr>
            <td colspan="3" style="text-align: center; padding: 2rem">
              {{ store.search() ? 'Aucune zone ne correspond.' : 'Aucune zone.' }}
            </td>
          </tr>
        </ng-template>
      </p-table>
    }

    <app-zone-editor-dialog
      [visible]="editorOpen()"
      [zone]="editedZone()"
      [saving]="store.saving()"
      [failureMessage]="store.failure()?.message ?? null"
      (submitted)="save($event)"
      (close)="editorOpen.set(false)"
    />
  `,
})
export class ZonesPage {
  protected readonly store = inject(ZonesStore);
  protected readonly tenant = inject(TenantFacade);
  private readonly passwordConfirm = inject(PasswordConfirmService);

  private readonly permissions = inject(PermissionService);
  protected readonly canCreate = this.permissions.can('zone:create');
  protected readonly canRename = this.permissions.can('zone:update');
  protected readonly canDelete = this.permissions.can('zone:delete');

  protected readonly editorOpen = signal(false);

  protected readonly tourSteps = buildZonesTourSteps;
  /** Table remplie (ou echec de lecture) : les etapes visent la premiere ligne. */
  protected readonly tourReady = computed(() => !this.store.loading());
  protected readonly editedZone = signal<Zone | null>(null);

  /** p-table attend un tableau mutable ; copie a la frontiere. */
  protected readonly rows = computed(() => [...this.store.filtered()]);
  protected readonly trackById = (_: number, zone: Zone) => zone.id;

  protected openCreate(): void {
    this.editedZone.set(null);
    this.editorOpen.set(true);
  }

  protected openRename(zone: Zone): void {
    this.editedZone.set(zone);
    this.editorOpen.set(true);
  }

  /** Le dialogue ne se ferme qu'une fois l'ecriture acceptee : en cas d'echec, il affiche l'erreur. */
  protected async save(name: string): Promise<void> {
    const zone = this.editedZone();
    const saved = zone
      ? await this.store.rename({ id: zone.id, name })
      : await this.store.create({ name, companyId: this.tenant.targetCompanyId() });
    if (saved) this.editorOpen.set(false);
  }

  protected async confirmDelete(zone: Zone): Promise<void> {
    const confirmed = await this.passwordConfirm.ask({
      title: 'Supprimer la zone',
      message: `La zone « ${zone.name} » sera supprimée définitivement.`,
      confirmLabel: 'Supprimer',
    });
    if (confirmed) await this.store.remove(zone.id);
  }
}
