import { Routes } from '@angular/router';

import { authGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./features/landing/landing').then((m) => m.Landing),
  },
  {
    path: 'dashboard',
    canActivate: [authGuard],
    loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
  },
  {
    path: 'spaces/:id',
    canActivate: [authGuard],
    loadComponent: () => import('./features/space/space-detail').then((m) => m.SpaceDetail),
  },
  {
    path: 'spaces/:id/post-auction-analysis',
    canActivate: [authGuard],
    loadComponent: () => import('./features/space/post-auction-analysis').then((m) => m.PostAuctionAnalysis),
  },
  { path: '**', redirectTo: '' },
]; // Trigger rebuild

