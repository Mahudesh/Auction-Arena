import { Injectable, Injector, inject, runInInjectionContext } from '@angular/core';
import { Firestore, doc, docData } from '@angular/fire/firestore';
import { Observable, catchError, of } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';
import { AnalysisDoc, AnalysisRequest } from '../../models/analysis.model';

/**
 * Drives the AI Draft Analysis feature.
 *
 * - `watchAnalysis` reads the `analyses/{spaceId}` doc (same live docData read the
 *   rest of the app uses). It doubles as the cache: an already-generated report
 *   loads instantly with no Worker call, updates live as the Worker flips status
 *   pending → done, and is visible to every viewer, not just the host.
 * - `generate` sends the auction payload to the Worker, authenticated with the
 *   host's Firebase ID token. The Worker writes the result; we only read it.
 */
import { LoggerService } from './logger.service';

/**
 * Drives the AI Draft Analysis feature.
 *
 * - `watchAnalysis` reads the `analyses/{spaceId}` doc (same live docData read the
 *   rest of the app uses). It doubles as the cache: an already-generated report
 *   loads instantly with no Worker call, updates live as the Worker flips status
 *   pending → done, and is visible to every viewer, not just the host.
 * - `generate` sends the auction payload to the Worker, authenticated with the
 *   host's Firebase ID token. The Worker writes the result; we only read it.
 */
@Injectable({ providedIn: 'root' })
export class AnalysisService {
  private readonly firestore = inject(Firestore);
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);
  private readonly logger = inject(LoggerService);

  /** LIVE read of the analysis doc for a space (undefined until first generated). */
  watchAnalysis(spaceId: string): Observable<AnalysisDoc | undefined> {
    return runInInjectionContext(this.injector, () => {
      const ref = doc(this.firestore, 'analyses', spaceId);
      return (docData(ref) as Observable<AnalysisDoc | undefined>).pipe(
        // A read error (e.g. rules) must not throw into the template and break
        // the page — degrade to "no analysis yet" instead.
        catchError((err) => {
          console.error('watchAnalysis read failed:', err);
          return of(undefined);
        })
      );
    });
  }

  /**
   * Ask the Worker to generate (or regenerate) the analysis. Resolves once the
   * Worker responds ok; rejects with the Worker's error message otherwise. The
   * component is also watching the doc, so the UI updates from the snapshot
   * regardless of this promise.
   */
  async generate(request: AnalysisRequest): Promise<void> {
    const token = await this.auth.getIdToken();
    const startTime = Date.now();

    this.logger.logEvent('ai_analysis_requested', { spaceId: request.spaceId });

    const res = await fetch(`${environment.aiWorkerUrl}/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(request),
    });

    if (!res.ok) {
      let message = `Request failed (${res.status})`;
      try {
        const body = await res.json();
        if (body?.error) message = body.error;
      } catch {
        /* non-JSON error body — keep the status message */
      }
      this.logger.logEvent('error_ai_analysis', {
        spaceId: request.spaceId,
        error: message,
        logLevel: 'ERROR',
      });
      throw new Error(message);
    }

    this.logger.logEvent('ai_analysis_completed', {
      spaceId: request.spaceId,
      durationMs: Date.now() - startTime,
    });
  }
}
