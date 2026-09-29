import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TagModule } from 'primeng/tag';
import { present, type PresentationKind } from '../labels';

/** Etiquette coloree d'une valeur d'enumeration serveur (statut, priorite…). */
@Component({
  selector: 'app-status-tag',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TagModule],
  template: `<p-tag [value]="presentation().label" [severity]="presentation().severity" />`,
})
export class StatusTag {
  readonly kind = input.required<PresentationKind>();
  readonly value = input<string | null | undefined>(null);
  protected readonly presentation = computed(() => present(this.kind(), this.value()));
}
