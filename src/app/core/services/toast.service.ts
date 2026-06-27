import { Injectable, signal } from '@angular/core';

export type ToastType = 'success' | 'error' | 'info';

export interface Toast {
  id: number;
  message: string;
  type: ToastType;
  /** How long (ms) the toast stays up — drives the countdown progress bar. */
  durationMs: number;
}

/**
 * Lightweight, app-wide toast notifications.
 *
 * Any component injects this and calls `success`/`error`/`info`. A single
 * <app-toast-container> (mounted at the app root) renders the live list.
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly _toasts = signal<Toast[]>([]);
  readonly toasts = this._toasts.asReadonly();

  private nextId = 0;

  show(message: string, type: ToastType = 'info', durationMs = 3000): void {
    const id = ++this.nextId;
    this._toasts.update((list) => [...list, { id, message, type, durationMs }]);
    setTimeout(() => this.dismiss(id), durationMs);
  }

  success(message: string): void {
    this.show(message, 'success', 3500);
  }

  /** Errors linger longer — they're easier to miss and more important to read. */
  error(message: string): void {
    this.show(message, 'error', 5000);
  }

  info(message: string): void {
    this.show(message, 'info', 3500);
  }

  dismiss(id: number): void {
    this._toasts.update((list) => list.filter((t) => t.id !== id));
  }

  /** Remove all visible toasts at once (e.g. when a full-screen overlay opens). */
  clear(): void {
    this._toasts.set([]);
  }
}
