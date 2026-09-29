import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';

/**
 * Copie une valeur (matricule) dans le presse-papiers.
 *
 * Le retour est dans le bouton lui-meme (icone coche ~1,5 s) plutot qu'un
 * toast : l'action est frequente et locale, une notification serait du bruit.
 */
@Component({
  selector: 'app-copy-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule],
  template: `
    <p-button
      [icon]="copied() ? 'pi pi-check' : 'pi pi-copy'"
      [label]="label() ?? undefined"
      [text]="!label()"
      [outlined]="!!label()"
      severity="secondary"
      size="small"
      [ariaLabel]="ariaLabel()"
      (onClick)="copy($event)"
    />
  `,
})
export class CopyButton {
  readonly value = input.required<string>();
  readonly label = input<string | null>(null);
  readonly ariaLabel = input('Copier le matricule');

  protected readonly copied = signal(false);
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.timer && clearTimeout(this.timer));
  }

  protected async copy(event: Event): Promise<void> {
    // Dans une ligne cliquable, la copie ne doit pas ouvrir le detail.
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(this.value());
      this.copied.set(true);
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.copied.set(false), 1500);
    } catch {
      // Presse-papiers refuse (contexte non securise) : la valeur reste affichee et selectionnable.
    }
  }
}
