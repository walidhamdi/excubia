import { createActionGroup, emptyProps, props } from '@ngrx/store';
import type { AuthenticatedUser } from '@core/models/authenticated-user.model';
import type { ApiFailure } from '@core/models/api-failure.model';

/**
 * Actions nommees d'apres l'EVENEMENT qui les provoque, jamais d'apres la
 * mutation qu'elles entrainent ("Login Page > Submitted", pas "Set User").
 * Un evenement peut ainsi declencher plusieurs consequences sans qu'on ait a
 * le renommer, et le journal Devtools se lit comme un recit.
 */
export const authActions = createActionGroup({
  source: 'Auth',
  events: {
    'Login Submitted': props<{ email: string; password: string }>(),
    // Aucun jeton ici : ecrits par l'effect AVANT l'emission, ils ne transitent
    // jamais par le Store (ni, donc, par les Devtools).
    'Login Succeeded': props<{ user: AuthenticatedUser }>(),
    'Login Failed': props<{ failure: ApiFailure }>(),

    'Session Restore Requested': emptyProps(),
    'Session Restored': props<{ user: AuthenticatedUser }>(),
    'Session Restore Failed': emptyProps(),

    'Logout Requested': emptyProps(),
    'Session Expired': emptyProps(),
    'Session Ended': emptyProps(),
  },
});
