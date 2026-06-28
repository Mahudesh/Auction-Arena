import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { ToastContainer } from './shared/components/toast-container';
import { BreakpointService } from './core/services/breakpoint.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ToastContainer],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  private readonly breakpoint = inject(BreakpointService);
  protected readonly isMobile = this.breakpoint.isMobile;
}
