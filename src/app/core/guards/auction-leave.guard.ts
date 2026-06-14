import { CanDeactivateFn } from '@angular/router';
import { Observable } from 'rxjs';

/**
 * Interface that components must implement to use this guard.
 * The guard calls `canDeactivate()` before allowing route navigation.
 */
export interface CanDeactivateComponent {
  canDeactivate(): boolean | Observable<boolean>;
}

/**
 * Route guard that prevents the host from silently navigating away
 * during a live auction. Delegates the decision to the component's
 * own `canDeactivate()` method, which shows a confirmation modal
 * when the host tries to leave.
 */
export const auctionLeaveGuard: CanDeactivateFn<CanDeactivateComponent> = (component) => {
  return component.canDeactivate ? component.canDeactivate() : true;
};
