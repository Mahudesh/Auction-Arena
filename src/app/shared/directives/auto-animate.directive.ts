import { Directive, ElementRef, OnInit, inject } from '@angular/core';
import autoAnimate from '@formkit/auto-animate';

/**
 * Attaches FormKit's auto-animate to the host element so its direct children
 * animate when added, removed, or reordered — ideal for real-time lists where
 * Firestore pushes changes. Auto-animate respects `prefers-reduced-motion`.
 *
 * Usage: <ul appAutoAnimate> ... </ul>
 */
@Directive({
  selector: '[appAutoAnimate]',
})
export class AutoAnimateDirective implements OnInit {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  ngOnInit(): void {
    autoAnimate(this.host.nativeElement);
  }
}
