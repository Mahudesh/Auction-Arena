import { Component, inject } from '@angular/core';

import { ToastService } from '../../core/services/toast.service';

/**
 * Renders the live toast stack in the bottom-right corner.
 * Mount once at the app root; everything else just calls ToastService.
 */
@Component({
  selector: 'app-toast-container',
  template: `
    <div class="pointer-events-none fixed left-1/2 top-5 z-[100] flex w-full max-w-[calc(100vw-2rem)] sm:max-w-md -translate-x-1/2 flex-col items-center gap-2 sm:gap-3 px-2 sm:px-4">
      @for (toast of toasts(); track toast.id) {
        <div
          role="status"
          class="animate-slide-in-down pointer-events-auto relative flex w-full items-center gap-2 sm:gap-3.5 overflow-hidden rounded-xl sm:rounded-2xl border bg-slate-900/90 px-2.5 py-2 sm:px-4 sm:py-3.5 shadow-2xl backdrop-blur-md"
          [class]="cardClass(toast.type)"
        >
          <!-- Tinted icon disc -->
          <span class="grid h-6 w-6 sm:h-9 sm:w-9 shrink-0 place-items-center rounded-full" [class]="iconWrapClass(toast.type)">
            @switch (toast.type) {
              @case ('success') {
                <svg class="h-3.5 w-3.5 sm:h-5 sm:w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fill-rule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.857-9.809a.75.75 0 0 0-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 1 0-1.06 1.061l2.5 2.5a.75.75 0 0 0 1.137-.089l4-5.5Z" clip-rule="evenodd" />
                </svg>
              }
              @case ('error') {
                <svg class="h-3.5 w-3.5 sm:h-5 sm:w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fill-rule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8.28 7.22a.75.75 0 0 0-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 1 0 1.06 1.06L10 11.06l1.72 1.72a.75.75 0 1 0 1.06-1.06L11.06 10l1.72-1.72a.75.75 0 0 0-1.06-1.06L10 8.94 8.28 7.22Z" clip-rule="evenodd" />
                </svg>
              }
              @default {
                <svg class="h-3.5 w-3.5 sm:h-5 sm:w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fill-rule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM9 9a1 1 0 0 1 2 0v4a1 1 0 1 1-2 0V9Zm1-4a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" clip-rule="evenodd" />
                </svg>
              }
            }
          </span>
          <p class="flex-1 text-[11px] sm:text-sm font-semibold text-slate-100 leading-snug">{{ toast.message }}</p>
          <button
            type="button"
            (click)="toastService.dismiss(toast.id)"
            class="shrink-0 rounded-lg p-1 text-slate-500 transition hover:bg-white/10 hover:text-slate-200"
            aria-label="Dismiss"
          >
            <svg class="h-3 w-3 sm:h-4 sm:w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
            </svg>
          </button>

          <!-- Countdown progress bar: shrinks over the toast's lifetime -->
          <span
            class="toast-progress absolute bottom-0 left-0 h-1 w-full origin-left"
            [class]="barClass(toast.type)"
            [style.animation-duration.ms]="toast.durationMs"
          ></span>
        </div>
      }
    </div>
  `,
})
export class ToastContainer {
  protected readonly toastService = inject(ToastService);
  protected readonly toasts = this.toastService.toasts;

  /** Card border + ambient glow, tinted per type. */
  protected cardClass(type: string): string {
    if (type === 'success')
      return 'border-emerald-500/30 shadow-emerald-500/10';
    if (type === 'error') return 'border-red-500/30 shadow-red-500/10';
    return 'border-indigo-500/30 shadow-indigo-500/10';
  }

  protected iconWrapClass(type: string): string {
    if (type === 'success') return 'bg-emerald-500/15 text-emerald-400';
    if (type === 'error') return 'bg-red-500/15 text-red-400';
    return 'bg-indigo-500/15 text-indigo-400';
  }

  protected barClass(type: string): string {
    if (type === 'success') return 'bg-emerald-500';
    if (type === 'error') return 'bg-red-500';
    return 'bg-indigo-500';
  }
}
