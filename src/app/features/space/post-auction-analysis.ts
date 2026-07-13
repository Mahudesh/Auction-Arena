import { Component, computed, inject, signal, effect, OnDestroy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas-pro';

import { AuthService } from '../../core/services/auth.service';
import { SpaceService } from '../../core/services/space.service';
import { AuctionService } from '../../core/services/auction.service';
import { AnalysisService } from '../../core/services/analysis.service';
import { ToastService } from '../../core/services/toast.service';
import { AuctionPlayer, AuctionParticipant, IPL_TEAMS } from '../../models/auction.model';
import { AnalysisResult, AnalysisTeamInput, TeamReport } from '../../models/analysis.model';
import { AiScoutReport } from './ai-scout-report';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-post-auction-analysis',
  imports: [AiScoutReport],
  templateUrl: './post-auction-analysis.html',
})
export class PostAuctionAnalysis implements OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly spaces = inject(SpaceService);
  private readonly auctionService = inject(AuctionService);
  private readonly analysisService = inject(AnalysisService);
  private readonly toast = inject(ToastService);

  protected readonly spaceId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly user = this.auth.currentUser;

  protected readonly space = toSignal(this.spaces.getSpace(this.spaceId));
  protected readonly players = toSignal(this.auctionService.watchPlayers(this.spaceId), { initialValue: [] as AuctionPlayer[] });
  protected readonly participants = toSignal(this.auctionService.watchParticipants(this.spaceId), { initialValue: [] as AuctionParticipant[] });

  // Track the currently expanded team uid. If null, no accordion is open.
  protected readonly expandedTeamUid = signal<string | null>(null);

  // Track which team card is currently exporting to PDF
  protected readonly exportingTeamUid = signal<string | null>(null);

  // --- AI Draft Analysis ---------------------------------------------------

  /** Live analysis doc for this space (doubles as the cache). */
  private readonly analysisDoc = toSignal(this.analysisService.watchAnalysis(this.spaceId));

  /**
   * Whether the Generate button stays available after a report is "done".
   * Tied to the build: dev (ng serve) → true (regenerate freely while testing);
   * production build → false (button locks once a report succeeds). Mirrors the
   * Worker's ALLOW_REGENERATE env var, which is the real server-side enforcement.
   */
  protected readonly allowRegenerate = !environment.production;

  // --- Dynamic Loader Enhancements ---
  protected readonly loadingSteps = [
    'Preparing your analysis  report...',
    'Gathering franchise squad rosters and budgets...',
    'Comparing purse spending across teams...',
    'Identifying value-for-money steals...',
    'Highlighting overspent player purchases...',
    'Simulating team playing XIs on home venues...',
    'Assessing squad balance...',
    'Scouting pace vs spin dynamics...',
    'Predicting team risk factors and winning chances...',
    'Formulating overall grades and report cards...',
    'Finalizing comprehensive scouting write-ups...'
  ];
  protected readonly currentStepIndex = signal(0);
  protected readonly loadingProgress = signal(0);
  protected readonly displayProgress = computed(() => Math.round(this.loadingProgress()));
  protected readonly animatingCompletion = signal(false);
  protected readonly showOverviewModal = signal(false);
  protected readonly particles = Array.from({ length: 10 }, () => ({
    left:  Math.random() * 100,
    size:  2 + Math.random() * 3,
    dur:   (5 + Math.random() * 5).toFixed(1) + 's',
    delay: (Math.random() * 8).toFixed(1) + 's',
  }));
  protected readonly activeLoadingStep = computed(() => 
    this.animatingCompletion() 
      ? 'Scouting report finalized and ready!' 
      : this.loadingSteps[this.currentStepIndex()]
  );
  private stepInterval: any;
  private progressInterval: any;

  constructor() {
    effect(() => {
      const status = this.analysisStatus();
      const isGenerating = this.generating();
      
      if (status === 'done' && (isGenerating || this.loadingProgress() > 0) && !this.animatingCompletion()) {
        this.triggerCompletionTransition();
      } else if (status === 'pending' || isGenerating) {
        if (this.loadingProgress() === 0 && !this.animatingCompletion()) {
          this.startLoadingSimulation();
        }
      } else if (!isGenerating && !this.animatingCompletion()) {
        this.stopLoadingSimulation();
      }
    });
  }

  private triggerCompletionTransition() {
    clearInterval(this.stepInterval);
    clearInterval(this.progressInterval);
    
    this.animatingCompletion.set(true);
    this.loadingProgress.set(100);
    
    setTimeout(() => {
      this.animatingCompletion.set(false);
      this.generating.set(false);
      this.loadingProgress.set(0);
      this.showOverviewModal.set(true);
    }, 1000);
  }

  private startLoadingSimulation() {
    this.currentStepIndex.set(0);
    this.loadingProgress.set(0);
    
    clearInterval(this.stepInterval);
    clearInterval(this.progressInterval);

    // Rotate step text every 4 seconds, holding on the last step
    this.stepInterval = setInterval(() => {
      this.currentStepIndex.update(idx => {
        if (idx < this.loadingSteps.length - 1) {
          return idx + 1;
        }
        return idx;
      });
    }, 4000);

    // Simulate progress: count up to 99% over ~60-80 seconds
    this.progressInterval = setInterval(() => {
      this.loadingProgress.update(p => {
        if (p < 30) return p + 2;        // Fast start
        if (p < 70) return p + 1.2;      // Steady analysis
        if (p < 95) return p + 0.6;      // Deep thinking
        if (p < 99) return p + 0.1;      // Finalizing
        return p;
      });
    }, 1000);
  }

  private stopLoadingSimulation() {
    clearInterval(this.stepInterval);
    clearInterval(this.progressInterval);
  }

  ngOnDestroy(): void {
    this.stopLoadingSimulation();
  }

  /** True while a generate request is in flight from THIS client. */
  protected readonly generating = signal(false);

  /** 'idle' | 'pending' | 'done' | 'error' — drives the UI state. */
  protected readonly analysisStatus = computed(() => this.analysisDoc()?.status ?? 'idle');

  /** Error message when the last run failed. */
  protected readonly analysisError = computed(() => this.analysisDoc()?.error ?? '');

  /** The parsed report, or null until one is successfully generated. */
  protected readonly report = computed<AnalysisResult | null>(() => {
    const d = this.analysisDoc();
    if (d?.status === 'done' && d.resultJson) {
      try {
        return JSON.parse(d.resultJson) as AnalysisResult;
      } catch {
        return null;
      }
    }
    return null;
  });

  /** Only the space's creator (host) may trigger generation. */
  protected readonly isHost = computed(() => {
    const s = this.space();
    const u = this.user();
    return !!s && !!u && s.createdBy === u.uid;
  });

  /** The per-team scout report for a given IPL team id (for nesting in accordions). */
  protected reportForTeam(teamId?: string | null): TeamReport | null {
    if (!teamId) return null;
    return this.report()?.teams.find((t) => t.teamId === teamId) ?? null;
  }

  // --- AI Analysis preview modal (not part of PDF export) ---
  protected readonly selectedTeamReport = signal<TeamReport | null>(null);

  protected openReport(teamId?: string | null): void {
    const r = this.reportForTeam(teamId);
    if (r) this.selectedTeamReport.set(r);
  }

  protected closeReport(): void {
    this.selectedTeamReport.set(null);
  }

  /** Build the Worker payload from the current squads. */
  private buildTeamsPayload(): AnalysisTeamInput[] {
    const maxBudget = this.space()?.maxBudget ?? 12000;
    const pList = this.players() || [];
    return (this.participants() || [])
      .filter((p) => !!p.teamId)
      .map((p) => {
        const squad = pList
          .filter((pl) => pl.status === 'SOLD' && pl.soldTo === p.uid)
          .map((pl) => ({
            name: pl.name,
            role: pl.role,
            nationality: pl.nationality,
            price: pl.soldPrice || 0,
            basePrice: pl.basePrice || 0,
          }));
        return {
          teamId: p.teamId!,
          teamName: p.teamName || 'Unclaimed Team',
          managerName: p.displayName.split(' (')[0],
          purseSpent: maxBudget - p.budget,
          purseLeft: p.budget,
          squad,
        };
      });
  }

  protected async generateAnalysis(): Promise<void> {
    if (this.generating() || this.analysisStatus() === 'pending') return;
    const s = this.space();
    if (!s) return;

    const teams = this.buildTeamsPayload();
    if (!teams.length) {
      this.toast.error('No teams with squads to analyse yet.');
      return;
    }

    this.generating.set(true);
    try {
      await this.analysisService.generate({
        spaceId: this.spaceId,
        spaceName: s.name,
        maxBudget: s.maxBudget ?? 12000,
        teams,
      });
      this.toast.success('AI Draft Analysis is ready!');
    } catch (e: unknown) {
      console.error('AI Draft Analysis failed:', e);
      this.toast.error('Seems some technical issue. Please retry AI analysis again.');
    } finally {
      this.generating.set(false);
    }
  }

  protected toggleAccordion(uid: string): void {
    if (this.expandedTeamUid() === uid) {
      this.expandedTeamUid.set(null); // Close if clicked again
    } else {
      this.expandedTeamUid.set(uid);
    }
  }

  protected async exportToPdf(participant: AuctionParticipant, event: Event): Promise<void> {
    event.stopPropagation();
    if (this.exportingTeamUid() !== null) return;

    this.exportingTeamUid.set(participant.uid);

    try {
      const element = document.getElementById(`team-card-${participant.uid}`);
      if (!element) {
        throw new Error('Team card element not found');
      }

      // Capture element with html2canvas using proper dark theme configs and CORS enabled
      const canvas = await html2canvas(element, {
        useCORS: true,
        allowTaint: false,
        scale: 2, // Retain high visual quality
        backgroundColor: '#020617', // Match application slate-950 theme
        logging: false,
        onclone: (clonedDoc) => {
          const clonedCard = clonedDoc.getElementById(`team-card-${participant.uid}`);
          if (clonedCard) {
            // Apply solid print background to prevent transparent overlay rendering as black/white
            clonedCard.style.backgroundColor = '#0b0f19';
            clonedCard.style.backgroundImage = 'none';

            // Find scroll container elements and make them wrap natively for the canvas capture
            const scrollContainers = clonedCard.querySelectorAll('.overflow-x-auto');
            scrollContainers.forEach((container) => {
              container.classList.remove('overflow-x-auto', 'pb-2', 'scrollbar-thin');
              container.classList.add('overflow-visible');

              const innerFlex = container.querySelector('.flex');
              if (innerFlex) {
                innerFlex.classList.remove('min-w-max');
                innerFlex.classList.add('flex-wrap');
                (innerFlex as HTMLElement).style.flexWrap = 'wrap';
                (innerFlex as HTMLElement).style.width = '100%';
              }
            });
          }
        }
      });

      const imgData = canvas.toDataURL('image/png');

      // Convert canvas dimensions to millimeters
      const pxToMm = 0.2645833;
      const pdfWidth = (canvas.width * pxToMm) / 2; // Offset the 2x scale factor
      const pdfHeight = (canvas.height * pxToMm) / 2;

      // Create PDF matching card aspects exactly so pagination doesn't split content
      const pdf = new jsPDF({
        orientation: pdfWidth > pdfHeight ? 'l' : 'p',
        unit: 'mm',
        format: [pdfWidth, pdfHeight]
      });

      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);

      const safeName = (participant.teamName || 'Team')
        .replace(/[^a-z0-9]/gi, '_')
        .replace(/_{2,}/g, '_');

      pdf.save(`${safeName}_Franchise.pdf`);
    } catch (err) {
      console.error('Failed to export PDF:', err);
    } finally {
      this.exportingTeamUid.set(null);
    }
  }

  protected getProxiedPhotoUrl(url?: string | null): string {
    if (!url) return '';
    if (url.startsWith('data:') || url.includes('images.weserv.nl')) return url;
    return `https://images.weserv.nl/?url=${encodeURIComponent(url)}`;
  }

  protected getTeamLogo(teamId?: string | null): string {
    if (!teamId) return '👤';
    const team = IPL_TEAMS.find(t => t.id === teamId);
    return team ? team.logo : '👤';
  }

  protected getTeamLogoUrl(teamId?: string | null): string | null {
    if (!teamId) return null;
    const team = IPL_TEAMS.find(t => t.id === teamId);
    return team?.logoUrl || null;
  }

  protected getTeamColor(teamId?: string | null): string {
    if (!teamId) return 'from-slate-700 to-slate-800';
    const team = IPL_TEAMS.find(t => t.id === teamId);
    return team ? team.color : 'from-slate-700 to-slate-800';
  }

  protected getTeamHex(teamId?: string | null): string {
    const team = teamId ? IPL_TEAMS.find(t => t.id === teamId) : null;
    return team?.bgHex || '#6366f1';
  }

  protected formatPrice(lakhs: number): string {
    if (lakhs >= 100) {
      const cr = lakhs / 100;
      return `${cr.toFixed(2)} Cr`;
    }
    return `${lakhs} Lakhs`;
  }

  // Helper to get squad stats and categorized players
  protected getFranchiseData(participant: AuctionParticipant) {
    const pList = this.players() || [];
    const bought = pList.filter(p => p.status === 'SOLD' && p.soldTo === participant.uid);

    const batsmen = bought.filter(p => p.role === 'Batsman');
    const bowlers = bought.filter(p => p.role === 'Bowler');
    const allrounders = bought.filter(p => p.role === 'All-Rounder');
    const wicketkeepers = bought.filter(p => p.role === 'Wicketkeeper');

    const topBuy = bought.reduce<{ name: string; price: number } | null>(
      (top, p) => ((p.soldPrice || 0) > (top?.price || 0) ? { name: p.name, price: p.soldPrice || 0 } : top),
      null
    );

    return {
      batsmen,
      bowlers,
      allrounders,
      wicketkeepers,
      totalCount: bought.length,
      overseasCount: bought.filter(p => p.nationality !== 'India').length,
      spent: (this.space()?.maxBudget || 12000) - participant.budget,
      topBuy
    };
  }

  protected goBack(): void {
    this.router.navigate(['/dashboard']);
  }
}
