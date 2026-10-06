import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import type { Jetson } from '@domain/jetsons/jetsons.model';
import { presentJetsonStatus } from '../jetson-labels';
import { CopyButton } from './copy-button';

/** Au-dela, la table passe en defilement virtuel : le DOM reste borne quelle que soit la flotte. */
const VIRTUAL_THRESHOLD = 100;

interface JetsonRow {
  readonly jetson: Jetson;
  readonly statusLabel: string;
  readonly statusSeverity: ReturnType<typeof presentJetsonStatus>['severity'];
}

/** Inventaire de la flotte — presentationnel. */
@Component({
  selector: 'app-jetson-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ButtonModule, TableModule, TagModule, RelativeTimePipe, CopyButton],
  styles: `
    .name {
      font-weight: 600;
      color: var(--p-text-color);
      text-decoration: none;
    }
    .name:hover {
      text-decoration: underline;
    }
    .matricule {
      display: flex;
      align-items: center;
      gap: 0.25rem;
    }
    code,
    .muted {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      word-break: break-all;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.25rem;
    }
  `,
  template: `
    <p-table
      [value]="rows()"
      [loading]="loading()"
      dataKey="jetson.id"
      size="small"
      [virtualScroll]="virtual()"
      [virtualScrollItemSize]="56"
      [scrollHeight]="virtual() ? '65vh' : undefined"
      [tableStyle]="{ 'min-width': '44rem' }"
    >
      <ng-template #header>
        <tr>
          <th scope="col">Boîtier</th>
          <th scope="col">Statut</th>
          <th scope="col">Présence</th>
          <th scope="col">Machine</th>
          @if (showCompany()) {
            <th scope="col">Société</th>
          }
          <th scope="col" style="width: 6rem"><span class="p-hidden-accessible">Actions</span></th>
        </tr>
      </ng-template>
      <ng-template #body let-row>
        <tr style="height: 56px">
          <td data-tour="jetson-identity">
            <a class="name" [routerLink]="[row.jetson.id]">{{ row.jetson.label ?? 'Sans nom' }}</a>
            <!-- Matricule COMPLET : c'est la cle d'alignement avec l'appareil. -->
            <div class="matricule">
              <code>{{ row.jetson.matricule }}</code>
              <app-copy-button [value]="row.jetson.matricule" />
            </div>
          </td>
          <td data-tour="jetson-status"><p-tag [value]="row.statusLabel" [severity]="row.statusSeverity" /></td>
          <td data-tour="jetson-presence">
            <p-tag [value]="row.jetson.online ? 'En ligne' : 'Hors ligne'" [severity]="row.jetson.online ? 'success' : 'secondary'" />
            <div class="muted">{{ row.jetson.lastSignalAt ? (row.jetson.lastSignalAt | relativeTime) : 'jamais' }}</div>
          </td>
          <td data-tour="jetson-machine">
            @if (row.jetson.machine; as machine) {
              {{ machine.name }}
            } @else {
              <span class="muted">—</span>
            }
          </td>
          @if (showCompany()) {
            <td data-tour="jetson-company">
              @if (row.jetson.companyName) {
                {{ row.jetson.companyName }}
              } @else {
                <p-tag value="Pool" severity="secondary" />
              }
            </td>
          }
          <td>
            <div class="actions">
              <p-button
                data-tour="jetson-config"
                icon="pi pi-cog"
                [text]="true"
                size="small"
                severity="secondary"
                [routerLink]="[row.jetson.id]"
                [ariaLabel]="'Configurer le boîtier ' + (row.jetson.label ?? row.jetson.matricule)"
              />
              @if (canDelete()) {
                <p-button
                  data-tour="jetson-delete"
                  icon="pi pi-trash"
                  [text]="true"
                  size="small"
                  severity="danger"
                  [ariaLabel]="'Supprimer le boîtier ' + (row.jetson.label ?? row.jetson.matricule)"
                  (onClick)="remove.emit(row.jetson)"
                />
              }
            </div>
          </td>
        </tr>
      </ng-template>
      <ng-template #emptymessage>
        <tr>
          <td [attr.colspan]="showCompany() ? 6 : 5" style="text-align: center; padding: 2rem">{{ emptyMessage() }}</td>
        </tr>
      </ng-template>
    </p-table>
  `,
})
export class JetsonTable {
  readonly jetsons = input.required<readonly Jetson[]>();
  readonly loading = input(false);
  readonly showCompany = input(false);
  readonly canDelete = input(false);
  readonly emptyMessage = input('Aucun boîtier.');

  readonly remove = output<Jetson>();

  /** Presentation precalculee : aucune fonction appelee depuis le template. */
  protected readonly rows = computed<JetsonRow[]>(() =>
    this.jetsons().map((jetson) => {
      const presentation = presentJetsonStatus(jetson.status);
      return { jetson, statusLabel: presentation.label, statusSeverity: presentation.severity };
    }),
  );
  protected readonly virtual = computed(() => this.rows().length > VIRTUAL_THRESHOLD);
}
