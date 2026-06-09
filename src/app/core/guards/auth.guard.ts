import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map, take } from 'rxjs';

import { AuthService } from '../services/auth.service';

/**
 * Route guard: allows navigation only when a user is signed in, otherwise
 * redirects to the landing page.
 *
 * `take(1)` waits for the FIRST auth emission then completes — on a cold page
 * load this lets Firebase finish restoring the persisted session before we
 * decide, so a logged-in user isn't briefly bounced away on refresh.
 */
export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return auth.user$.pipe(
    take(1),
    map((currentUser) => (currentUser ? true : router.createUrlTree(['/']))),
  );
};
