import { FormControl, FormGroup, Validators } from '@angular/forms';
import type { LevelDraft } from '@domain/escalation/escalation.model';

/** Bornes du schema Joi (`ruleLevelSchema`, `addLevelSchema`). */
export const MAX_DELAY_MINUTES = 10_080;
export const MAX_RANK = 20;
export const MAX_LEVELS = 20;
export const MAX_ATTEMPTS = 10;

export type LevelForm = FormGroup<{
  id: FormControl<string | null>;
  name: FormControl<string>;
  level: FormControl<number>;
  delayMinutes: FormControl<number>;
  maxAttempts: FormControl<number>;
  remindPrevious: FormControl<boolean>;
  channels: FormControl<string[]>;
  userIds: FormControl<string[]>;
}>;

export const createLevelForm = (draft: Partial<LevelDraft> & { level?: number } = {}): LevelForm =>
  new FormGroup({
    id: new FormControl<string | null>(draft.id ?? null),
    name: new FormControl(draft.name ?? '', { nonNullable: true, validators: [Validators.maxLength(255)] }),
    level: new FormControl(draft.level ?? 1, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), Validators.max(MAX_RANK)],
    }),
    delayMinutes: new FormControl(draft.delayMinutes ?? 10, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0), Validators.max(MAX_DELAY_MINUTES)],
    }),
    maxAttempts: new FormControl(draft.maxAttempts ?? 1, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), Validators.max(MAX_ATTEMPTS)],
    }),
    remindPrevious: new FormControl(draft.remindPrevious ?? true, { nonNullable: true }),
    channels: new FormControl<string[]>([...(draft.channels ?? ['push'])], { nonNullable: true }),
    userIds: new FormControl<string[]>([...(draft.userIds ?? [])], { nonNullable: true }),
  });

export const levelDraftOf = (form: LevelForm): LevelDraft => {
  const value = form.getRawValue();
  return {
    ...(value.id ? { id: value.id } : {}),
    name: value.name,
    delayMinutes: Number(value.delayMinutes),
    maxAttempts: Number(value.maxAttempts),
    remindPrevious: value.remindPrevious,
    channels: value.channels,
    userIds: value.userIds,
  };
};
