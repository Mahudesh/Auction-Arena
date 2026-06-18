import { Injectable, signal, NgZone, inject } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class BreakpointService {
  private readonly ngZone = inject(NgZone);

  /** Standard tailwind-aligned breakpoints */
  readonly isMobile = signal<boolean>(false);
  readonly isTablet = signal<boolean>(false);
  readonly isLaptop = signal<boolean>(false);

  constructor() {
    if (typeof window !== 'undefined') {
      const mobileQuery = window.matchMedia('(max-width: 767px)'); // Screen sizes below md breakpoint (phone)
      const tabletQuery = window.matchMedia('(min-width: 768px) and (max-width: 1023px)'); // md to lg breakpoints (tablet)
      const laptopQuery = window.matchMedia('(min-width: 1024px)'); // lg breakpoint and up (laptop/desktop)

      // Set initial values
      this.isMobile.set(mobileQuery.matches);
      this.isTablet.set(tabletQuery.matches);
      this.isLaptop.set(laptopQuery.matches);

      const update = () => {
        this.ngZone.run(() => {
          this.isMobile.set(mobileQuery.matches);
          this.isTablet.set(tabletQuery.matches);
          this.isLaptop.set(laptopQuery.matches);
        });
      };

      // Support modern and legacy addListener patterns safely
      if (mobileQuery.addEventListener) {
        mobileQuery.addEventListener('change', update);
        tabletQuery.addEventListener('change', update);
        laptopQuery.addEventListener('change', update);
      } else {
        (mobileQuery as any).addListener(update);
        (tabletQuery as any).addListener(update);
        (laptopQuery as any).addListener(update);
      }
    }
  }
}
