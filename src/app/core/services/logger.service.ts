import { Injectable, inject, Injector } from '@angular/core';
import posthog from 'posthog-js';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class LoggerService {
  private readonly injector = inject(Injector);
  private isPostHogInitialized = false;
  private authService?: AuthService;

  constructor() {
    this.initializePostHog();

    // Dynamically resolve AuthService to avoid circular dependency
    setTimeout(() => {
      const auth = this.injector.get(AuthService);
      auth.user$.subscribe((user) => {
        if (user) {
          this.identifyUser(user.uid, user.email, user.displayName);
        } else {
          this.resetUser();
        }
      });
    }, 0);
  }

  /**
   * Initializes PostHog with configuration from environments.
   */
  private initializePostHog(): void {
    if (environment.posthogApiKey) {
      try {
        posthog.init(environment.posthogApiKey, {
          api_host: environment.posthogHost || 'https://us.i.posthog.com',
          capture_pageview: true,
          persistence: 'localStorage',
          autocapture: false, // Disable automatic generic clicks to save event usage
        });
        this.isPostHogInitialized = true;
      } catch (err) {
        console.warn('Failed to initialize PostHog analytics:', err);
      }
    }
  }

  /**
   * Links event history to a unique signed-in user profile.
   */
  private identifyUser(uid: string, email: string | null, displayName: string | null): void {
    if (this.isPostHogInitialized) {
      try {
        posthog.identify(uid, {
          email: email || '',
          name: displayName || '',
        });
      } catch (err) {
        // Safe catch to ensure analytics never interrupt core application logic
      }
    }
  }

  /**
   * Clears user identification state on logout.
   */
  private resetUser(): void {
    if (this.isPostHogInitialized) {
      try {
        posthog.reset();
      } catch (err) {
        // Safe catch
      }
    }
  }

  /**
   * Logs a custom event to PostHog, automatically attaching standard metadata
   * including the exact timestamp with seconds, user details, and email.
   *
   * @param event The name of the event (e.g., 'user_login', 'player_sold')
   * @param properties Optional custom metadata properties to attach
   */
  logEvent(event: string, properties: Record<string, any> = {}): void {
    try {
      if (!this.authService) {
        this.authService = this.injector.get(AuthService);
      }
      const user = this.authService.currentUser();
      const timestamp = this.getFormattedTimestamp();

      const mergedProperties = {
        ...properties,
        timestampWithSeconds: timestamp,
        userEmail: user?.email || 'Anonymous',
        userId: user?.uid || null,
        userDisplayName: user?.displayName || 'Anonymous',
      };

      // 1. Send to PostHog if configured
      if (this.isPostHogInitialized) {
        posthog.capture(event, mergedProperties);
      }

      // 2. Dev mode logging helper (only prints in console when posthog is NOT enabled during local development)
      if (!environment.production && !this.isPostHogInitialized) {
        const email = user?.email || 'anonymous';
        console.log(`[${timestamp}] [${email}] Event: "${event}"`, JSON.stringify(properties));
      }
    } catch {
      // Suppress all errors to guarantee analytics calls never crash the client UI
    }
  }

  /**
   * Generate a highly readable local timestamp in YYYY-MM-DD HH:mm:ss format.
   */
  private getFormattedTimestamp(): string {
    const now = new Date();
    const pad = (num: number) => num.toString().padStart(2, '0');
    
    const year = now.getFullYear();
    const month = pad(now.getMonth() + 1);
    const day = pad(now.getDate());
    const hours = pad(now.getHours());
    const minutes = pad(now.getMinutes());
    const seconds = pad(now.getSeconds());

    return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
  }
}
