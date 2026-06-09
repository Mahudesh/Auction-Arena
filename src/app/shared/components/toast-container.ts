import { Component, inject } from '@angular/core';

import { ToastService } from '../../core/services/toast.service';

/**
 * Renders the live toast stack in the bottom-right corner.
 * Mount once at the app root; everything else just calls ToastService.
 */
@Component({
  selector: 'app-toast-container',
  template: `
    <div class="pointer-events-none fixed left-1/2 top-4 z-[100] flex w-full max-w-sm -translate-x-1/2 flex-col items-center gap-2.5 px-4">
      @for (toast of toasts(); track toast.id) {
        <div
          role="status"
          class="animate-slide-in-down pointer-events-auto flex w-full items-start gap-3 overflow-hidden rounded-xl border border-l-4 bg-white px-4 py-3 shadow-lg shadow-slate-900/5 ring-1 ring-black/5"
          [class]="borderClass(toast.type)"
        >
          <span class="mt-0.5 shrink-0" [class]="iconClass(toast.type)">
            @switch (toast.type) {
              @case ('success') {
                <svg class="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fill-rule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.857-9.809a.75.75 0 0 0-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 1 0-1.06 1.061l2.5 2.5a.75.75 0 0 0 1.137-.089l4-5.5Z" clip-rule="evenodd" />
                </svg>
              }
              @case ('error') {
                <svg class="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fill-rule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8.28 7.22a.75.75 0 0 0-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 1 0 1.06 1.06L10 11.06l1.72 1.72a.75.75 0 1 0 1.06-1.06L11.06 10l1.72-1.72a.75.75 0 0 0-1.06-1.06L10 8.94 8.28 7.22Z" clip-rule="evenodd" />
                </svg>
              }
              @default {
                <svg class="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fill-rule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM9 9a1 1 0 0 1 2 0v4a1 1 0 1 1-2 0V9Zm1-4a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" clip-rule="evenodd" />
                </svg>
              }
            }
          </span>
          <p class="flex-1 text-sm text-slate-700">{{ toast.message }}</p>
          <button
            type="button"
            (click)="toastService.dismiss(toast.id)"
            class="shrink-0 text-slate-400 transition hover:text-slate-600"
            aria-label="Dismiss"
          >
            <svg class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
            </svg>
          </button>
        </div>
      }
    </div>
  `,
})
export class ToastContainer {
  protected readonly toastService = inject(ToastService);
  protected readonly toasts = this.toastService.toasts;

  protected borderClass(type: string): string {
    if (type === 'success') return 'border-emerald-100 border-l-emerald-500';
    if (type === 'error') return 'border-red-100 border-l-red-500';
    return 'border-slate-100 border-l-slate-400';
  }

  protected iconClass(type: string): string {
    if (type === 'success') return 'text-emerald-500';
    if (type === 'error') return 'text-red-500';
    return 'text-slate-400';
  }
}
