import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { PageHeader } from './page-header';
import { EmptyState } from './state-views';

/** Section declaree dans le routage mais pas encore livree. */
@Component({
  selector: 'app-under-construction',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageHeader, EmptyState],
  template: `
    <app-page-header [title]="title()" />
    <app-empty-state icon="pi pi-hammer" message="Cette section arrive bientôt dans la nouvelle interface." />
  `,
})
export class UnderConstruction {
  readonly title = input('En construction');
}
