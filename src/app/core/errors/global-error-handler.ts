import { ErrorHandler, Injectable, Injector, inject } from '@angular/core';
import { LoggerService } from '../services/logger.service';

@Injectable()
export class GlobalErrorHandler implements ErrorHandler {
  private readonly injector = inject(Injector);
  private logger?: LoggerService;

  handleError(error: any): void {
    // Ensure default browser console error logging still works so you can debug locally
    console.error('Unhandled Exception caught by Global Handler:', error);

    try {
      if (!this.logger) {
        this.logger = this.injector.get(LoggerService);
      }

      const message = error instanceof Error ? error.message : String(error);
      const stack = error instanceof Error ? error.stack : '';

      // Send the exception telemetry securely to PostHog
      this.logger.logEvent('error_global_exception', {
        error: message,
        stack: stack,
        logLevel: 'ERROR'
      });
    } catch {
      // Fail-silent to prevent infinite loops if telemetry fails
    }
  }
}
