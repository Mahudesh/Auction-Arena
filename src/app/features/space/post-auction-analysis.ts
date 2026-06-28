import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas-pro';

import { AuthService } from '../../core/services/auth.service';
import { SpaceService } from '../../core/services/space.service';
import { AuctionService } from '../../core/services/auction.service';
import { AuctionPlayer, AuctionParticipant, IPL_TEAMS } from '../../models/auction.model';

@Component({
  selector: 'app-post-auction-analysis',
  imports: [],
  templateUrl: './post-auction-analysis.html',
})
export class PostAuctionAnalysis {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly spaces = inject(SpaceService);
  private readonly auctionService = inject(AuctionService);

  protected readonly spaceId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly user = this.auth.currentUser;
  
  protected readonly space = toSignal(this.spaces.getSpace(this.spaceId));
  protected readonly players = toSignal(this.auctionService.watchPlayers(this.spaceId), { initialValue: [] as AuctionPlayer[] });
  protected readonly participants = toSignal(this.auctionService.watchParticipants(this.spaceId), { initialValue: [] as AuctionParticipant[] });

  // Track the currently expanded team uid. If null, no accordion is open.
  protected readonly expandedTeamUid = signal<string | null>(null);

  // Track which team card is currently exporting to PDF
  protected readonly exportingTeamUid = signal<string | null>(null);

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
