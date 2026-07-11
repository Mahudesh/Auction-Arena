import { Component, input, signal } from '@angular/core';

/**
 * A small pointing popover shown once to first-time users to explain a feature,
 * anchored next to whatever control it documents. Dismissal is remembered in
 * localStorage under `tour_seen_{storageKey}` so it never reappears for that browser.
 *
 * Usage — wrap the anchor button in `class="relative"` and drop this alongside it:
 *   <div class="relative">
 *     <button ...>Accelerate</button>
 *     <app-feature-tour storageKey="accelerate" title="⚡ Accelerate the Auction"
 *       description="..." arrowClass="right-6" panelClass="top-full mt-3 right-0" />
 *   </div>
 */
@Component({
  selector: 'app-feature-tour',
  standalone: true,
  template: `
    @if (visible()) {
      <div class="absolute z-40 w-72 animate-pop-in" [class]="panelClass()">
        <div class="absolute -top-2 z-10 h-3.5 w-3.5 rotate-45 bg-slate-900 border-l-2 border-t-2 border-indigo-500" [class]="arrowClass()"></div>
        <div class="relative overflow-hidden rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl p-4">
          <div class="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-indigo-500 via-purple-500 to-fuchsia-500"></div>
          <div class="flex items-start justify-between gap-2">
            <h3 class="text-sm font-black text-white tracking-tight">{{ title() }}</h3>
            <button
              type="button"
              (click)="dismiss()"
              class="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 border border-slate-700/60 text-slate-400 hover:text-white transition active:scale-95"
              aria-label="Close tip"
            >
              <svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <p class="mt-1.5 text-xs leading-relaxed text-slate-400">{{ description() }}</p>
          <div class="mt-3 flex justify-end">
            <button
              type="button"
              (click)="dismiss()"
              class="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-1.5 text-xs font-bold text-white transition active:scale-95"
            >
              Got it
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class FeatureTourComponent {
  readonly storageKey = input.required<string>();
  readonly title = input.required<string>();
  readonly description = input.required<string>();
  /** Positions the popover panel relative to the `relative` ancestor. */
  readonly panelClass = input<string>('top-full mt-3 left-0');
  /** Positions the pointing arrow; should line up with the anchor control. */
  readonly arrowClass = input<string>('left-6');

  protected readonly visible = signal(false);

  ngOnInit(): void {
    try {
      this.visible.set(!localStorage.getItem(this.storageKeyName()));
    } catch {
      this.visible.set(false);
    }
  }

  private storageKeyName(): string {
    return `tour_seen_${this.storageKey()}`;
  }

  protected dismiss(): void {
    this.visible.set(false);
    try {
      localStorage.setItem(this.storageKeyName(), '1');
    } catch {
      // ignore storage failures (private browsing etc.)
    }
  }
}
