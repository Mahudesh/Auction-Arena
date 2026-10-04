import { Component, computed, inject, signal, effect, untracked, OnDestroy, HostListener, ViewChild, ElementRef, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import 'emoji-picker-element';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, NavigationStart } from '@angular/router';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { switchMap, tap } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';
import { SpaceService } from '../../core/services/space.service';
import { AnnouncementService } from '../../core/services/announcement.service';
import { UserService } from '../../core/services/user.service';
import { ToastService } from '../../core/services/toast.service';
import { AuctionService } from '../../core/services/auction.service';
import { BreakpointService } from '../../core/services/breakpoint.service';
import { LoggerService } from '../../core/services/logger.service';
import { Announcement, REACTION_EMOJIS } from '../../models/announcement.model';
import { AppUser } from '../../models/user.model';
import { AuctionPlayer, AuctionParticipant, AcceleratePick, IPL_TEAMS, IPLTeam, ChatMessage } from '../../models/auction.model';
import { CanDeactivateComponent } from '../../core/guards/auction-leave.guard';
import confetti from 'canvas-confetti';

const CATEGORY_ORDER = ['BA', 'AL', 'WK', 'FA', 'SP', 'UBA', 'UAL', 'UWK', 'UFA', 'USP'];

export function parseSet(s: string) {
  const match = s.match(/^([A-Za-z]+)(\d+)$/);
  if (!match) return { prefix: s, num: 999 };
  return { prefix: match[1], num: parseInt(match[2], 10) };
}

export function compareSets(s1: string, s2: string): number {
  const p1 = parseSet(s1);
  const p2 = parseSet(s2);

  const isM1 = p1.prefix === 'M';
  const isM2 = p2.prefix === 'M';

  if (isM1 && !isM2) return -1;
  if (!isM1 && isM2) return 1;
  if (isM1 && isM2) {
    return p1.num - p2.num;
  }

  if (p1.num !== p2.num) {
    return p1.num - p2.num;
  }

  const idx1 = CATEGORY_ORDER.indexOf(p1.prefix);
  const idx2 = CATEGORY_ORDER.indexOf(p2.prefix);
  const val1 = idx1 === -1 ? 999 : idx1;
  const val2 = idx2 === -1 ? 999 : idx2;

  return val1 - val2;
}

export function getSetLabel(setCode: string): string {
  const p = parseSet(setCode);
  if (p.prefix === 'M') {
    return `Marquee Set ${p.num}`;
  }
  const labels: Record<string, string> = {
    'BA': 'Batter Set',
    'AL': 'All-Rounder Set',
    'WK': 'Wicketkeeper Set',
    'FA': 'Fast Bowler Set',
    'SP': 'Spin Bowler Set',
    'UBA': 'Uncapped Batter Set',
    'UAL': 'Uncapped All-Rounder Set',
    'UWK': 'Uncapped Wicketkeeper Set',
    'UFA': 'Uncapped Fast Bowler Set',
    'USP': 'Uncapped Spin Bowler Set'
  };
  const base = labels[p.prefix] || `${p.prefix} Set`;
  return `${base} ${p.num}`;
}

export function getBowlerSubtype(player: AuctionPlayer): 'Spinner' | 'Fast Bowler' {
  const setCode = player.set || '';
  if (setCode.startsWith('SP') || setCode.startsWith('USP')) {
    return 'Spinner';
  }
  if (setCode.startsWith('M')) {
    const spinMarquees = ['Yuzvendra Chahal', 'Kuldeep Yadav', 'Rashid Khan', 'Varun Chakaravarthy'];
    return spinMarquees.includes(player.name) ? 'Spinner' : 'Fast Bowler';
  }
  return 'Fast Bowler';
}

export function matchesAccelerateRole(p: AuctionPlayer, role: string): boolean {
  if (role === 'ALL') return true;
  if (role === 'Spinner') {
    return p.role === 'Bowler' && getBowlerSubtype(p) === 'Spinner';
  }
  if (role === 'Fast Bowler') {
    return p.role === 'Bowler' && getBowlerSubtype(p) === 'Fast Bowler';
  }
  return p.role === role;
}

import { RulesBoardComponent } from '../../shared/components/rules-board';
import { FeatureTourComponent } from '../../shared/components/feature-tour';
import { WordmarkComponent } from '../../shared/components/wordmark';
import { RtmFloaterComponent } from './rtm-floater';
import { RtmSceneComponent } from './rtm-scene';

@Component({
  selector: 'app-space-detail',
  imports: [FormsModule, DatePipe, RulesBoardComponent, FeatureTourComponent, WordmarkComponent, RtmFloaterComponent, RtmSceneComponent],
  templateUrl: './space-detail.html',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class SpaceDetail implements OnDestroy, CanDeactivateComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly spaces = inject(SpaceService);
  private readonly announcements = inject(AnnouncementService);
  private readonly users = inject(UserService);
  private readonly toast = inject(ToastService);
  private readonly auctionService = inject(AuctionService);
  private readonly breakpoint = inject(BreakpointService);
  private readonly logger = inject(LoggerService);

  protected readonly isMobile = this.breakpoint.isMobile;
  protected readonly isTablet = this.breakpoint.isTablet;
  protected readonly isLaptop = this.breakpoint.isLaptop;
  protected readonly spaceId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly emojis = REACTION_EMOJIS;
  protected readonly bars = Array.from({ length: 80 }, () => ({
    height: 8 + Math.random() * 52,
    dur:    (1.2 + Math.random() * 1.8).toFixed(2) + 's',
    delay:  (Math.random() * 2).toFixed(2) + 's',
  }));

  protected readonly user = this.auth.currentUser;
  protected readonly space = toSignal(this.spaces.getSpace(this.spaceId));

  // --- Navigation Tabs ---
  protected readonly activeTab = signal<'auction' | 'chat'>('auction');
  protected readonly mobileTab = signal<'chat' | 'logs' | 'upcoming' | 'franchises'>('chat');
  protected readonly desktopTab = signal<'chat' | 'logs'>('chat');

  @ViewChild('chatScrollContainer') private chatScrollContainer!: ElementRef;
  protected readonly chatText = signal<string>('');
  protected readonly chatMessages = toSignal(this.auctionService.watchChatMessages(this.spaceId), { initialValue: [] as ChatMessage[] });
  protected readonly showEmojiPicker = signal<boolean>(false);
  protected readonly activeReactionMenuId = signal<string | null>(null);
  private prevMessagesLength = 0;
  private lastDesktopTab = 'chat';
  private lastMobileTab = 'chat';
  private lastActiveTab = 'auction';

  protected readonly lastReadChatCount = signal<number>(0);
  protected readonly lastReadBidCount = signal<number>(0);

  protected readonly unreadChatCount = computed(() => {
    const total = this.chatMessages()?.length || 0;
    const read = this.lastReadChatCount();
    return total > read ? (total - read) : 0;
  });

  protected readonly unreadBidCount = computed(() => {
    const total = this.bids()?.length || 0;
    const read = this.lastReadBidCount();
    return total > read ? (total - read) : 0;
  });

  // --- IPL Team & Overlay Signals ---
  protected readonly iplTeams = IPL_TEAMS;
  protected readonly soldOverlay = signal<{
    show: boolean;
    playerName: string;
    photoUrl?: string;
    status: 'SOLD' | 'UNSOLD' | 'FETCHING';
    price?: number;
    teamName?: string;
    teamId?: string;
    isRtmBuy?: boolean;
  } | null>(null);
  protected readonly showExitWarning = signal(false);
  protected readonly rejoining = signal(false);
  protected readonly selectedFranchiseUid = signal<string | null>(null);
  protected readonly selectedFranchise = computed(() => {
    const uid = this.selectedFranchiseUid();
    if (!uid) return null;
    return this.participants().find(p => p.uid === uid) || null;
  });
  protected readonly setCompletionOverlay = signal<{
    show: boolean;
    setName: string;
  } | null>(null);

  protected readonly selectedFranchisePlayers = computed(() => {
    const franchise = this.selectedFranchise();
    if (!franchise) return null;
    const plist = this.players() || [];

    const bought = plist.filter(p => p.status === 'SOLD' && p.soldTo === franchise.uid);
    const batsmen = bought.filter(p => p.role === 'Batsman');
    const bowlers = bought.filter(p => p.role === 'Bowler');
    const allrounders = bought.filter(p => p.role === 'All-Rounder');
    const wicketkeepers = bought.filter(p => p.role === 'Wicketkeeper');

    // The franchise's marquee buy — highlighted with a ⭐ in the modal.
    const topBuyId = bought.reduce<{ id: string; price: number }>(
      (top, p) => ((p.soldPrice || 0) > top.price ? { id: p.id, price: p.soldPrice || 0 } : top),
      { id: '', price: -1 },
    ).id;

    return {
      batsmen,
      bowlers,
      allrounders,
      wicketkeepers,
      totalCount: bought.length,
      overseasCount: bought.filter(p => p.nationality !== 'India').length,
      // Budget starts at dynamic maxBudget; spent = start − remaining.
      totalBudget: this.startingBudget(),
      spent: this.startingBudget() - franchise.budget,
      topBuyId,
    };
  });

  /** Dynamic starting budget based on space properties (default 120 Cr / 12000 Lakhs). */
  protected readonly startingBudget = computed(() => this.space()?.maxBudget || 12000);

  // --- Real-time Auction Streams ---
  protected readonly players = toSignal(this.auctionService.watchPlayers(this.spaceId), { initialValue: [] as AuctionPlayer[] });
  protected readonly isSeeded = computed(() => {
    const s = this.space();
    return s ? s.auctionStatus === 'LIVE' || s.auctionStatus === 'PAUSED' || s.auctionStatus === 'CONCLUDED' : false;
  });
  protected readonly participants = toSignal(this.auctionService.watchParticipants(this.spaceId), { initialValue: [] as AuctionParticipant[] });
  protected readonly bids = computed(() => (this.space()?.recentBids) || []);

  // --- Derived Auction State Computations ---
  protected readonly myParticipant = computed(() => {
    const u = this.user();
    const plist = this.participants() || [];
    if (!u) return null;
    return plist.find(p => p.uid === u.uid) || null;
  });

  protected readonly myBudget = computed(() => this.myParticipant()?.budget ?? 0);
  protected readonly myOverseasCount = computed(() => {
    const myP = this.myParticipant();
    return myP ? this.getOverseasCount(myP.uid) : 0;
  });

  protected readonly hasSelectedTeam = computed(() => {
    const p = this.myParticipant();
    return !!p && !!p.teamId;
  });

  protected readonly unclaimedTeams = computed(() => {
    const plist = this.participants() || [];
    const claimedTeamIds = new Set(plist.map(p => p.teamId).filter(Boolean));
    return IPL_TEAMS.filter(t => !claimedTeamIds.has(t.id));
  });

  protected readonly currentIncrement = computed(() => {
    const s = this.space();
    if (!s) return 20; // default 20 Lakhs
    const bid = s.currentBid || 0;
    if (bid < 100) {
      return 5;     // Under 1 Crore: +5 Lakhs
    } else if (bid < 500) {
      return 20;    // Between 1 Crore and 5 Crore: +20 Lakhs
    } else if (bid < 1000) {
      return 50;    // Between 5 Crore and 10 Crore: +50 Lakhs
    } else {
      return 100;   // Above 10 Crore: +1 Crore
    }
  });

  protected readonly nextBidAmount = computed(() => {
    const s = this.space();
    const cp = this.currentPlayer();
    if (!s || !cp) return 0;
    const currentBid = s.currentBid || 0;
    const hasPreviousBid = s.currentBidderId !== null;
    return hasPreviousBid ? (currentBid + this.currentIncrement()) : currentBid;
  });

  protected readonly upcomingPlayers = computed(() => {
    const s = this.space();
    const plist = this.players() || [];
    if (!s) return [];
    // Filter all players that are UNBIDDEN and not the current player
    let list = plist.filter(p => p.status === 'UNBIDDEN' && p.id !== s.currentPlayerId);
    // In an active accelerated set, only the chosen players remain in the pool.
    if (s.acceleratePhase === 'ACTIVE' && s.acceleratedPlayerIds?.length) {
      const allow = new Set(s.acceleratedPlayerIds);
      list = list.filter(p => allow.has(p.id));
    }
    return [...list].sort((a, b) => compareSets(a.set || '', b.set || ''));
  });

  protected readonly groupedUpcomingPlayers = computed(() => {
    const list = this.upcomingPlayers();
    if (list.length === 0) return [];

    // Accelerated set is one flat pool — show it as a single "Accelerated Set" group.
    if (this.space()?.acceleratePhase === 'ACTIVE') {
      return [{
        setCode: 'ACCELERATED',
        setName: 'Accelerated Set',
        players: [...list].sort((a, b) => a.name.localeCompare(b.name)),
      }];
    }

    // Group by set
    const groupsMap = new Map<string, AuctionPlayer[]>();
    for (const p of list) {
      const setCode = p.set || 'Other';
      if (!groupsMap.has(setCode)) {
        groupsMap.set(setCode, []);
      }
      groupsMap.get(setCode)!.push(p);
    }

    // Convert to array and sort groups by set code
    const groups = Array.from(groupsMap.entries()).map(([setCode, players]) => {
      return {
        setCode,
        setName: players[0]?.setName || getSetLabel(setCode),
        players
      };
    });

    groups.sort((a, b) => compareSets(a.setCode, b.setCode));
    return groups;
  });

  // --- Derived Auction State Computations ---
  protected readonly currentPlayer = computed(() => {
    const s = this.space();
    const plist = this.players() || [];
    if (!s || !s.currentPlayerId) return null;
    return plist.find(p => p.id === s.currentPlayerId) || null;
  });

  protected readonly unsoldPlayers = computed(() => (this.players() || []).filter(p => p.status === 'UNBIDDEN' || p.status === 'UNSOLD'));
  protected readonly soldPlayers = computed(() => (this.players() || []).filter(p => p.status === 'SOLD'));

  // ===========================================================
  // === ACCELERATE AUCTION MODE ===
  // ===========================================================
  protected readonly acceleratePhase = computed(() => this.space()?.acceleratePhase ?? null);

  /** Roles available as filter chips in the selection modal. */
  protected readonly accelerateRoles = ['ALL', 'Batsman', 'All-Rounder', 'Wicketkeeper', 'Fast Bowler', 'Spinner'] as const;

  protected readonly showAccelerateConfirm = signal(false);
  protected readonly accelerateLimitError = signal<string[]>([]);
  protected readonly requestingAccelerate = signal(false);
  protected readonly showRules = signal(false);
  protected readonly acceleratePicked = signal<Set<string>>(new Set());
  protected readonly accelerateSearch = signal('');
  protected readonly accelerateRoleFilter = signal<string>('ALL');
  protected readonly accelerateSelectionFilter = signal<'ALL' | 'SELECTED' | 'UNSELECTED'>('ALL');

  protected readonly accelerateDisabledPlayerIds = computed(() => {
    const disabledIds = new Set<string>();
    const myP = this.myParticipant();
    if (!myP) {
      const plist = this.players() || [];
      return new Set(plist.map(p => p.id));
    }

    const plist = this.players() || [];
    const myOverseasCount = this.myOverseasCount();
    const picked = this.acceleratePicked();
    const budget = this.myBudget();

    for (const p of plist) {
      if (picked.has(p.id)) continue;
      if (p.basePrice > budget) {
        disabledIds.add(p.id);
        continue;
      }
      const isOverseas = p.nationality.toLowerCase() !== 'india';
      if (isOverseas && myOverseasCount >= 8) {
        disabledIds.add(p.id);
      }
    }

    return disabledIds;
  });

  protected readonly hasSubmittedPicks = signal(false);
  protected readonly submittingPicks = signal(false);
  protected readonly finishingAccelerate = signal(false);
  protected readonly cancellingAccelerate = signal(false);
  protected readonly accelerateRevealStage = signal<'summary' | 'starting' | 'none'>('none');
  private acceleratePicksHydrated = false;
  private accelerateRevealShown = false;

  /** Live stream of everyone's submissions — host panel + counts. */
  protected readonly acceleratePicks = toSignal(
    this.auctionService.watchAcceleratePicks(this.spaceId),
    { initialValue: [] as AcceleratePick[] },
  );

  /**
   * Combined, deduplicated, searchable + role-filtered pool for the selection
   * modal: every UNBIDDEN (upcoming) + UNSOLD player except the one currently on
   * the block. Built entirely from the already-cached `players()` signal — no fetch.
   */
  protected readonly accelerateSelectablePlayers = computed(() => {
    const plist = this.players() || [];
    const currentId = this.space()?.currentPlayerId;
    const seen = new Set<string>();
    const out: AuctionPlayer[] = [];
    for (const p of plist) {
      if (p.id === currentId) continue;
      if (p.status !== 'UNBIDDEN' && p.status !== 'UNSOLD') continue;
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push(p);
    }

    const role = this.accelerateRoleFilter();
    const q = this.accelerateSearch().trim().toLowerCase();
    const selFilter = this.accelerateSelectionFilter();
    const picked = this.acceleratePicked();

    let filtered = out;
    if (role !== 'ALL') {
      filtered = filtered.filter(p => matchesAccelerateRole(p, role));
    }
    if (selFilter === 'SELECTED') {
      filtered = filtered.filter(p => picked.has(p.id));
    } else if (selFilter === 'UNSELECTED') {
      filtered = filtered.filter(p => !picked.has(p.id));
    }
    if (q) {
      filtered = filtered.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.role.toLowerCase().includes(q) ||
        (p.nationality || '').toLowerCase().includes(q),
      );
    }
    return filtered.sort((a, b) => a.name.localeCompare(b.name));
  });

  /** Total selectable players (unfiltered) — for the header count. */
  protected readonly accelerateTotalSelectable = computed(() => {
    const plist = this.players() || [];
    const currentId = this.space()?.currentPlayerId;
    return plist.filter(p => p.id !== currentId && (p.status === 'UNBIDDEN' || p.status === 'UNSOLD')).length;
  });

  protected readonly acceleratePickedCount = computed(() => this.acceleratePicked().size);

  /** How many managers have submitted vs. total managers in the room. */
  protected readonly accelerateSubmittedCount = computed(() => this.acceleratePicks().length);
  protected readonly accelerateManagerCount = computed(() => (this.participants() || []).length);

  /** Union of all submitted picks (deduped) — preview count for the host. */
  protected readonly accelerateUnionCount = computed(() => {
    const ids = new Set<string>();
    for (const pick of this.acceleratePicks()) {
      for (const id of pick.playerIds || []) ids.add(id);
    }
    return ids.size;
  });

  /** Final Accelerated Set size, for the "starting" reveal modal. */
  protected readonly acceleratedSetSize = computed(() => this.space()?.acceleratedPlayerIds?.length ?? 0);

  protected isAcceleratePicked(id: string): boolean {
    return this.acceleratePicked().has(id);
  }

  /** Per-manager submission status row for the host panel. */
  protected acceleratePickFor(uid: string): AcceleratePick | null {
    return this.acceleratePicks().find(p => p.uid === uid) || null;
  }

  protected readonly isHighestBidder = computed(() => {
    const s = this.space();
    const u = this.user();
    return !!s && !!u && s.currentBidderId === u.uid;
  });

  /** True for a beat after the user loses the lead on the active player. */
  protected readonly wasOutbid = signal(false);
  private prevHighest = false;
  private prevPlayerId: string | null = null;
  private hasCheckedRejoin = false;

  // ===========================================================
  // === RIGHT TO MATCH (RTM) ===
  // ===========================================================

  /** The participant (if any) whose franchise matches the current player's `previousTeamId`. */
  protected readonly rtmEligibleParticipant = computed(() => {
    const cp = this.currentPlayer();
    if (!cp?.previousTeamId) return null;
    return (this.participants() || []).find(p => p.teamId === cp.previousTeamId) || null;
  });

  /** Whether *I* am that eligible franchise, and if not why I can't invoke RTM right now. */
  protected readonly myRtmEligibility = computed(() => {
    const cp = this.currentPlayer();
    const myP = this.myParticipant();
    if (!cp || !myP || !myP.teamId || myP.teamId !== cp.previousTeamId) {
      return { eligible: false, participant: null as AuctionParticipant | null, reason: null as string | null };
    }
    return this.auctionService.checkRtmEligibility(cp, [myP]);
  });

  /** Track which player ID the user declined RTM for — once declined, floater hides for that player. */
  protected readonly rtmDeclinedForPlayerId = signal<string | null>(null);

  /** How many RTM cards I have left (for floater display). */
  protected readonly myRtmLeft = computed(() => {
    const myP = this.myParticipant();
    if (!myP) return null;
    return 5 - (myP.rtmCardsUsed ?? 0);
  });

  /** Testing flag: set false for production production behavior so RTM floater only shows when eligible in live auction. */
  protected readonly TEST_FORCE_SHOW_RTM = signal(false);

  /** Show the floating "Exercise RTM?" button on bottom-right of viewport for eligible franchise. */
  protected readonly canShowRtmFloater = computed(() => {
    if (this.TEST_FORCE_SHOW_RTM()) return true;

    const cp = this.currentPlayer();
    if (!cp || cp.status !== 'IN_PROGRESS') return false;
    const rtm = this.rtmState();
    // If negotiation started (COUNTER_PENDING, etc.), hide floater (scene is active)
    if (rtm && rtm.phase !== 'CLAIMED') return false;
    // If user already declined RTM for this player, don't show floater again
    if (this.rtmDeclinedForPlayerId() === cp.id) return false;
    // If user has consumed all 5 RTM cards, hide floater entirely
    const myP = this.myParticipant();
    if (myP && (myP.rtmCardsUsed ?? 0) >= 5) return false;

    // If I'm eligible to exercise or I already claimed it
    const isClaimedByMe = rtm?.phase === 'CLAIMED' && rtm.claimantUid === this.user()?.uid;
    return this.myRtmEligibility().eligible || isClaimedByMe;
  });

  protected readonly isRtmClaimedForCurrentPlayer = computed(() => {
    const rtm = this.rtmState();
    const cp = this.currentPlayer();
    return !!rtm && rtm.playerId === cp?.id && rtm.phase === 'CLAIMED';
  });

  /** Private "why you can't RTM this player" banner text — only I should ever see this. */
  protected readonly rtmDeniedReason = computed(() => {
    const cp = this.currentPlayer();
    const myP = this.myParticipant();
    if (!cp || !myP || !myP.teamId || myP.teamId !== cp.previousTeamId) return '';
    if (this.space()?.rtm) return '';
    return this.myRtmEligibility().reason || '';
  });

  protected readonly rtmState = computed(() => this.space()?.rtm ?? null);

  /**
   * The player an in-flight RTM negotiation refers to, looked up from the
   * full players() list rather than currentPlayer(). `finalizeRtmSale`
   * clears `currentPlayerId` the moment it commits the sale, but deliberately
   * leaves `rtm` in its resolved phase for a few seconds afterwards — so the
   * scene needs a player source that survives that gap.
   */
  protected readonly rtmScenePlayer = computed(() => {
    const rtm = this.rtmState();
    if (!rtm) return null;
    return (this.players() || []).find(p => p.id === rtm.playerId) || null;
  });

  protected readonly isRtmWinner = computed(() => {
    const rtm = this.rtmState();
    const u = this.user();
    return !!rtm && !!u && rtm.winnerUid === u.uid;
  });

  protected readonly isRtmClaimant = computed(() => {
    const rtm = this.rtmState();
    const u = this.user();
    return !!rtm && !!u && rtm.claimantUid === u.uid;
  });

  /** Full-screen RTM scene takes over column 1 once negotiation actually starts. */
  protected readonly rtmSceneActive = computed(() => {
    const rtm = this.rtmState();
    return !!rtm && rtm.phase !== 'CLAIMED';
  });

  protected readonly showRtmFullscreenOverlay = signal(false);
  protected readonly claimingRtm = signal(false);
  protected readonly submittingRtmCounter = signal(false);
  protected readonly decidingRtm = signal(false);
  protected readonly rtmSeconds = signal<number | null>(null);
  protected readonly rtmPct = signal<number>(100);

  protected counterInput: number | null = null;

  protected readonly counterError = computed(() => {
    const rtm = this.rtmState();
    const amount = this.counterInput;
    if (amount === null || amount === undefined || Number.isNaN(amount)) return 'Enter a price in Lakhs.';
    const min = rtm?.originalBid ?? 0;
    if (amount < min) return `Must be at least ${this.formatPrice(min)}.`;
    if (amount > this.myBudget()) return `Exceeds remaining budget (${this.formatPrice(this.myBudget())}).`;
    return '';
  });

  protected addCounterAmount(lakhs: number): void {
    const min = this.rtmState()?.originalBid ?? 0;
    const current = this.counterInput ?? min;
    const maxBudget = this.myBudget();
    if (maxBudget < min) {
      this.counterInput = min;
      return;
    }
    this.counterInput = Math.min(maxBudget, Math.max(min, current + lakhs));
  }

  private currentRtmPlayerId: string | null = null;

  private rtmFinalizing = false;
  private finalizedRtmPlayerIds = new Set<string>();
  private rtmTickInterval: any = null;
  private prevRtmActive = false;
  private isInitialPageLoadRtm = true;
  private rtmOverlayTimeout: any = null;



  // --- Local Timer Signals ---
  protected readonly timeLeft = signal<number>(0);
  protected readonly timePercentage = signal<number>(0);
  private timerInterval: any = null;

  // --- Action Loading Indicators ---
  protected readonly seeding = signal(false);
  protected readonly seedingBatch = signal(0);
  protected readonly seedingTotalBatches = signal(0);
  protected readonly resetting = signal(false);
  protected readonly bidding = signal(false);
  protected readonly startingPlayer = signal(false);
  protected readonly closingPlayer = signal(false);

  // --- Speech & Audio State ---
  private lastAnnouncedPlayerId: string | null = null;
  private lastAnnouncedBidAmount = 0;
  private lastAnnouncedBidderId: string | null = null;
  private speechUtterance: SpeechSynthesisUtterance | null = null;
  private redirectTimeout: any = null;
  private autoCloseTimeout: any = null;
  private overlayTimeout1: any = null;
  private overlayTimeout2: any = null;

  // Track player statuses to prevent Firestore snapshot race condition closures
  private readonly announcedCompletedPlayers = new Set<string>();
  private isFirstPlayersLoad = true;

  // --- Space Deletion State ---
  protected readonly spaceDeleted = signal(false);
  protected readonly spaceDeletedCountdown = signal(5);
  private spaceDeletedInterval: any = null;

  // --- Post-Auction Signals ---
  protected readonly concludingAuction = signal(false);
  protected readonly confirmEndAuction = signal(false);
  protected readonly endingAuction = signal(false);
  protected readonly confirmResetPool = signal(false);
  protected readonly confirmBanParticipant = signal<AuctionParticipant | null>(null);

  // --- Host Leave Guard State ---
  protected readonly showHostLeaveWarning = signal(false);
  protected readonly terminatingAuction = signal(false);

  // --- Host Tab Switch Warning State ---
  protected readonly showHostTabWarning = signal(false);
  protected readonly tabWarningCountdown = signal(3);
  private tabWarningTimer: any = null;
  private wasHidden = false;

  // --- Timer Adjustment Signals ---
  protected readonly showTimerSelector = signal(false);
  protected readonly updatingTimer = signal(false);
  private pendingNavigationUrl: string | null = null;

  private readonly onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      this.wasHidden = true;
    }
    if (document.visibilityState === 'visible') {
      const s = this.space();
      if (s && s.biddingEndTime) {
        this.startLocalTimer(s.biddingEndTime);
      }
      if (this.wasHidden && this.isOwner() && this.isAuctionLive() && this.isLaptop()) {
        this.showHostTabWarningDialog();
      }
      this.wasHidden = false;
    }
  };

   constructor() {
    // Scroll to bottom when messages update or tabs switch to chat
    effect(() => {
      const msgs = this.chatMessages();
      const dTab = this.desktopTab();
      const mTab = this.mobileTab();
      const aTab = this.activeTab();
      const len = msgs?.length || 0;
      untracked(() => {
        const tabChanged = dTab !== this.lastDesktopTab || mTab !== this.lastMobileTab || aTab !== this.lastActiveTab;
        if (len > this.prevMessagesLength || tabChanged) {
          this.scrollToBottom();
        }
        this.prevMessagesLength = len;
        this.lastDesktopTab = dTab;
        this.lastMobileTab = mTab;
        this.lastActiveTab = aTab;
      });
    });

    // Sync read count when tabs are active
    effect(() => {
      const dTab = this.desktopTab();
      const mTab = this.mobileTab();
      const chatLen = this.chatMessages()?.length || 0;
      const bidsLen = this.bids()?.length || 0;

      if (dTab === 'chat' || mTab === 'chat') {
        untracked(() => this.lastReadChatCount.set(chatLen));
      }
      if (dTab === 'logs' || mTab === 'logs') {
        untracked(() => this.lastReadBidCount.set(bidsLen));
      }
    });

    // Reactive updates for timer, auto-join participant, and text-to-speech triggers
    // Automatically register user as a bidder when in the auction tab
    effect(() => {
      const u = this.user();
      const tab = this.activeTab();
      const s = this.space();
      if (u && s && this.isMember() && tab === 'auction' && !this.hasCheckedRejoin) {
        this.hasCheckedRejoin = true;
        const isConcluded = s.auctionStatus === 'CONCLUDED';
        // Instant decision from the persistently-cached participants stream:
        // if we already have a participant doc, we're rejoining — show the loader
        // immediately. A first-time entrant / room creator has none, so it stays hidden.
        if (this.myParticipant() && !isConcluded) {
          this.rejoining.set(true);
        }
        (async () => {
          const exists = await this.auctionService.checkParticipantExists(this.spaceId, u.uid);
          if (exists && !isConcluded) {
            // Confirm the loader in case the cache hadn't populated yet.
            this.rejoining.set(true);
            await this.auctionService.joinAuctionAsParticipant(this.spaceId, {
              uid: u.uid,
              displayName: u.displayName || 'Bidder',
              photoURL: u.photoURL
            });
            await new Promise(resolve => setTimeout(resolve, 2000));
            this.rejoining.set(false);
            this.toast.success('Auction rejoined! Franchise squad and budget restored.');
          } else {
            // First-time entrant: just register, never show the rejoin loader.
            await this.auctionService.joinAuctionAsParticipant(this.spaceId, {
              uid: u.uid,
              displayName: u.displayName || 'Bidder',
              photoURL: u.photoURL
            });
            this.rejoining.set(false);
          }
        })();
      }
    });

    // Real-time eviction checking: if user is added to banned list, redirect immediately
    effect(() => {
      const s = this.space();
      const u = this.user();
      if (s && u) {
        if (s.banned && s.banned.includes(u.uid)) {
          this.toast.error('You have been banned from this auction room.');
          this.router.navigate(['/dashboard']);
        }
      }
    });

    // Handle timer and voice commentary based on Firestore space state
    effect(() => {
      const s = this.space();
      if (!s) return;

      // Handle timer setup based on Firestore biddingEndTime
      const endTime = s.biddingEndTime;
      if (endTime) {
        this.startLocalTimer(endTime);
      } else {
        this.stopLocalTimer();
      }

      // Live voice commentary and sound effects
      this.handleVoiceAnnouncements(s);
    });

    // Real-time listener for SOLD / UNSOLD player transitions
    effect(() => {
      const currentPlayersList = this.players() || [];
      if (currentPlayersList.length === 0) return;

      if (this.isFirstPlayersLoad) {
        // Initialize the set with already completed players so they aren't re-announced
        for (const p of currentPlayersList) {
          if (p.status === 'SOLD' || p.status === 'UNSOLD') {
            this.announcedCompletedPlayers.add(p.id);
          }
        }
        this.isFirstPlayersLoad = false;
        return;
      }

      for (const p of currentPlayersList) {
        // Clear from set on pool reset
        if (p.status === 'UNBIDDEN' && this.announcedCompletedPlayers.has(p.id)) {
          this.announcedCompletedPlayers.delete(p.id);
        }

        // Trigger sold / unsold overlay and sounds upon status transition
        if ((p.status === 'SOLD' || p.status === 'UNSOLD') && !this.announcedCompletedPlayers.has(p.id)) {
          this.announcedCompletedPlayers.add(p.id);

          const overlayData = {
            show: true,
            playerName: p.name,
            photoUrl: p.photoUrl,
            status: p.status as 'SOLD' | 'UNSOLD',
            price: p.status === 'SOLD' ? p.soldPrice : undefined,
            teamName: p.status === 'SOLD' ? (p.soldToTeamName || p.soldToName || 'Unknown Team') : undefined,
            teamId: p.status === 'SOLD' ? (p.soldToTeamId || undefined) : undefined,
            isRtmBuy: p.status === 'SOLD' ? !!p.isRtmBuy : undefined,
          };

          // For RTM-bought players, delay the sold overlay by 1.5s so the RTM
          // fullscreen overlay has time to display "RTM Match Successful" first.
          if (p.isRtmBuy) {
            setTimeout(() => this.soldOverlay.set(overlayData), 1500);
          } else {
            this.soldOverlay.set(overlayData);
          }

          // Check if this was the last player in the current set/pool
          const pSet = p.set;
          // A set is completed if there are no more UNBIDDEN players in it
          const isSetFinished = !!pSet && !currentPlayersList.some(pl => pl.set === pSet && pl.status === 'UNBIDDEN');

          // Clear any existing overlay timeouts first
          if (this.overlayTimeout1) {
            clearTimeout(this.overlayTimeout1);
            this.overlayTimeout1 = null;
          }
          if (this.overlayTimeout2) {
            clearTimeout(this.overlayTimeout2);
            this.overlayTimeout2 = null;
          }

          if (isSetFinished) {
            // Show set completion screen after 3 seconds of showing the player result
            this.overlayTimeout1 = setTimeout(() => {
              this.soldOverlay.set(null);
              this.setCompletionOverlay.set({
                show: true,
                setName: p.setName || (pSet ? getSetLabel(pSet) : 'Unknown Set')
              });
              this.overlayTimeout1 = null;

              // Close the set completion overlay after another 3 seconds
              this.overlayTimeout2 = setTimeout(() => {
                this.setCompletionOverlay.set(null);
                this.overlayTimeout2 = null;
              }, 3000);
            }, 3000);
          } else {
            // Transition to fetching next player screen after 3 seconds.
            // The overlay stays in FETCHING state until queueNextPlayer dismisses it
            // after startPlayerAuction resolves — no gap showing "Processing Bids".
            this.overlayTimeout1 = setTimeout(() => {
              this.soldOverlay.set({
                show: true,
                playerName: '',
                status: 'FETCHING'
              });
              this.overlayTimeout1 = null;
            }, 3000);
          }

          if (p.status === 'SOLD') {
            const buyer = p.soldToTeamName || p.soldToName || 'Unknown Team';
            this.speak(`Sold! ${p.name} goes to ${buyer} for ${this.formatPriceText(p.soldPrice || 0)}!`);
            this.playGavelStrike();
            // Celebrate only when the buyer is the current user — their squad grew.
            if (p.soldTo && p.soldTo === this.user()?.uid) {
              this.celebrateWin(p.soldToTeamId);
            }
          } else if (p.status === 'UNSOLD') {
            this.speak(`${p.name} goes unsold.`);
            this.playGavelStrike();
          }
        }
      }
    });

    // Clear the "Bringing Next Player…" (FETCHING) overlay for EVERY client once
    // the next player is actually live. The host clears it in queueNextPlayer,
    // but participants have no such path — without this they hang on the loading
    // screen forever (looks like a "mobile bug" when the host is on another device).
    effect(() => {
      const cp = this.currentPlayer();
      if (cp?.status === 'IN_PROGRESS') {
        // untracked: depend only on currentPlayer() as the trigger, not on
        // soldOverlay (which we also write here) — avoids an effect loop.
        untracked(() => {
          if (this.soldOverlay()?.status === 'FETCHING') {
            this.soldOverlay.set(null);
          }
        });
      }
    });

    // Auto-redirect remaining participants if Host leaves
    effect(() => {
      if (this.hostLeft()) {
        if (!this.redirectTimeout) {
          this.redirectTimeout = setTimeout(() => {
            this.exitToDashboard();
          }, 5000);
        }
      } else {
        if (this.redirectTimeout) {
          clearTimeout(this.redirectTimeout);
          this.redirectTimeout = null;
        }
      }
    });

    // Real-time toast notifications when participants join or leave during auction
    let prevParticipantsMap: Map<string, AuctionParticipant> | null = null;
    effect(() => {
      const currList = this.participants() || [];
      const currMap = new Map<string, AuctionParticipant>();
      for (const p of currList) {
        currMap.set(p.uid, p);
      }

      if (prevParticipantsMap !== null) {
        const currentUserUid = this.user()?.uid;

        // Check for joined participants
        for (const [uid, p] of currMap.entries()) {
          if (!prevParticipantsMap.has(uid) && uid !== currentUserUid) {
            const label = p.teamName && !p.displayName.includes(p.teamName) ? `${p.displayName} (${p.teamName})` : p.displayName;
            this.toast.info(`${label} joined the auction space`);
          }
        }

        // Check for left participants
        for (const [uid, p] of prevParticipantsMap.entries()) {
          if (!currMap.has(uid) && uid !== currentUserUid) {
            const label = p.teamName && !p.displayName.includes(p.teamName) ? `${p.displayName} (${p.teamName})` : p.displayName;
            this.toast.info(`${label} left the auction space`);
          }
        }
      }

      prevParticipantsMap = currMap;
    });

    // Real-time listener for space deletion
    let spaceLoaded = false;
    effect(() => {
      const s = this.space();
      if (s) {
        spaceLoaded = true;
      } else if (spaceLoaded && !s) {
        this.triggerSpaceDeleted();
      }
    });

    // Watch for auction conclusion to trigger loader overlay and redirection
    let transitionTriggered = false;
    effect(() => {
      const s = this.space();
      if (s && s.auctionStatus === 'CONCLUDED' && !transitionTriggered) {
        transitionTriggered = true;
        this.triggerPostAuctionLoader();
      }
    });

    // Detect the "you've been outbid" moment: the user held the lead on the
    // active player, then lost it to someone else while bidding is still open.
    effect(() => {
      const highest = this.isHighestBidder();
      const s = this.space();
      const playerId = s?.currentPlayerId ?? null;
      // Read biddingEndTime (changes only on real bid events) rather than the
      // 200ms timeLeft() signal, so this effect doesn't fire 5×/second.
      const end = s?.biddingEndTime;
      const biddingOpen = !!end && end.toMillis() > Date.now();

      // New player on the block → clear any stale outbid flag.
      if (playerId !== this.prevPlayerId) {
        this.prevPlayerId = playerId;
        this.prevHighest = highest;
        this.wasOutbid.set(false);
        return;
      }

      if (this.prevHighest && !highest && biddingOpen) {
        this.wasOutbid.set(true);
        this.playWarningTickSound();
      } else if (highest) {
        this.wasOutbid.set(false);
      }
      this.prevHighest = highest;
    });

    // --- Accelerate: stop any background auction the instant selection starts,
    //     and restore this user's own picks on entry/rejoin. ---
    effect(() => {
      const phase = this.acceleratePhase();
      const u = this.user();

      if (phase === 'SELECTING') {
        // Hard-stop anything that could put a player on the block.
        if (this.autoCloseTimeout) {
          clearTimeout(this.autoCloseTimeout);
          this.autoCloseTimeout = null;
        }
        this.stopLocalTimer();
        // Clear any lingering result overlays / toasts so the selection modal is
        // clean on every client (host AND participants).
        this.soldOverlay.set(null);
        this.setCompletionOverlay.set(null);
        this.toast.clear();

        // Hydrate this user's saved picks once (state retention on rejoin).
        if (u && !this.acceleratePicksHydrated) {
          this.acceleratePicksHydrated = true;
          (async () => {
            const mine = await this.auctionService.getMyAcceleratePicks(this.spaceId, u.uid);
            if (mine?.playerIds?.length) {
              this.acceleratePicked.set(new Set(mine.playerIds));
              this.hasSubmittedPicks.set(true);
            }
          })();
        }
      } else {
        // Leaving SELECTING — allow a future accelerate to re-hydrate cleanly.
        this.acceleratePicksHydrated = false;
        if (phase !== 'PENDING') {
          // Back to a normal/active/idle auction: drop the local selection state.
          this.acceleratePicked.set(new Set());
          this.hasSubmittedPicks.set(false);
          this.accelerateSearch.set('');
          this.accelerateRoleFilter.set('ALL');
          this.accelerateSelectionFilter.set('ALL');
        }
      }
    });

    // --- Accelerate: show the two-stage modal sequence when the set starts. ---
    effect(() => {
      if (this.acceleratePhase() === 'ACTIVE' && !this.accelerateRevealShown) {
        this.accelerateRevealShown = true;
        this.accelerateRevealStage.set('summary');
        
        setTimeout(() => {
          this.accelerateRevealStage.set('starting');
        }, 3500);

        setTimeout(() => {
          this.accelerateRevealStage.set('none');
        }, 7000);
      }
      if (this.acceleratePhase() !== 'ACTIVE') {
        this.accelerateRevealShown = false;
        this.accelerateRevealStage.set('none');
      }
    });

    // Host-only: once an RTM negotiation resolves (matched or declined), commit
    // the actual sale and move on. Guarded by rtmFinalizing & finalizedRtmPlayerIds
    // set since effects can re-fire while the async finalize call is still in flight.
    effect(() => {
      const s = this.space();
      const rtm = s?.rtm;
      const owner = this.isOwner();
      if (!owner || !s || !rtm) return;
      if (this.finalizedRtmPlayerIds.has(rtm.playerId)) return; // already processed locally
      if (rtm.phase !== 'RESOLVED_MATCHED' && rtm.phase !== 'RESOLVED_DECLINED') return;
      if (this.rtmFinalizing) return;

      this.rtmFinalizing = true;
      this.finalizedRtmPlayerIds.add(rtm.playerId);
      const cp = this.currentPlayer();
      this.auctionService.finalizeRtmSale(this.spaceId, rtm.playerId)
        .then(() => {
          if (cp) this.queueNextPlayer(cp);
        })
        .catch(err => {
          console.error('Failed to finalize RTM sale:', err);
          this.finalizedRtmPlayerIds.delete(rtm.playerId);
          this.closingPlayer.set(false);
        })
        .finally(() => {
          this.rtmFinalizing = false;
        });
    });

    // Host-only ticking interval: auto-advance RTM counter/decision timeouts.
    // Kept separate from the bidding timer (startLocalTimer/tick) on purpose —
    // that timer re-arms on every biddingEndTime write, and RTM negotiation
    // deliberately never touches biddingEndTime, so intertwining them risks a
    // subtle regression in the (already-correct) closingPlayer() re-entrancy guard.
    effect(() => {
      const owner = this.isOwner();
      const phase = this.space()?.rtm?.phase;
      const active = owner && (phase === 'COUNTER_PENDING' || phase === 'DECISION_PENDING');
      if (active && !this.rtmTickInterval) {
        this.rtmTickInterval = setInterval(() => this.tickRtmTimeouts(), 1000);
      } else if (!active && this.rtmTickInterval) {
        clearInterval(this.rtmTickInterval);
        this.rtmTickInterval = null;
      }
    });

    // Effect to trigger 4-second full-screen RTM reveal overlay whenever RTM phase begins live
    effect(() => {
      const active = this.rtmSceneActive();
      untracked(() => {
        if (this.isInitialPageLoadRtm) {
          this.isInitialPageLoadRtm = false;
          this.prevRtmActive = active;
          return; // Skip 4s full-screen reveal overlay on page reload/refresh
        }

        if (active && !this.prevRtmActive) {
          this.showRtmFullscreenOverlay.set(true);
          if (this.rtmOverlayTimeout) clearTimeout(this.rtmOverlayTimeout);
          this.rtmOverlayTimeout = setTimeout(() => {
            this.showRtmFullscreenOverlay.set(false);
          }, 4000);
        } else if (!active) {
          this.showRtmFullscreenOverlay.set(false);
          if (this.rtmOverlayTimeout) {
            clearTimeout(this.rtmOverlayTimeout);
            this.rtmOverlayTimeout = null;
          }
        }
        this.prevRtmActive = active;
      });
    });

    // Reactive RTM seconds ticker for header pill and last 3s warning audio
    effect((onCleanup) => {
      const active = this.rtmSceneActive();
      const rtm = this.rtmState();
      if (active && rtm) {
        const deadline = rtm.phase === 'COUNTER_PENDING' ? rtm.counterDeadline
          : rtm.phase === 'DECISION_PENDING' ? rtm.decisionDeadline
          : null;
        if (!deadline) {
          untracked(() => this.rtmSeconds.set(null));
          return;
        }

        let prevSec: number | null = null;
        const tickRtm = () => {
          const remainMs = Math.max(0, deadline - Date.now());
          const sec = Math.ceil(remainMs / 1000);
          this.rtmSeconds.set(sec);
          this.rtmPct.set(Math.min(100, Math.max(0, (remainMs / 30000) * 100)));

          if (sec !== prevSec) {
            prevSec = sec;
            if (sec <= 3 && sec > 0) {
              this.playWarningTickSound();
            }
          }
        };

        tickRtm();
        const handle = setInterval(tickRtm, 250);
        onCleanup(() => clearInterval(handle));
      } else {
        untracked(() => {
          this.rtmSeconds.set(null);
          this.rtmPct.set(0);
        });
      }
    });

    // Sync counterInput when COUNTER_PENDING starts & reset state when player changes
    effect(() => {
      const rtm = this.rtmState();
      if (!rtm) {
        this.currentRtmPlayerId = null;
        this.counterInput = null;
        return;
      }

      if (rtm.playerId !== this.currentRtmPlayerId) {
        this.currentRtmPlayerId = rtm.playerId;
        this.counterInput = null;
      }

      if (rtm.phase === 'COUNTER_PENDING') {
        const minBid = rtm.originalBid ?? 0;
        const maxBud = this.myBudget();
        untracked(() => {
          if (this.counterInput === null || this.counterInput < minBid || this.counterInput > maxBud) {
            this.counterInput = Math.min(maxBud, minBid);
          }
        });
      }
    });

    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private tickRtmTimeouts(): void {
    const rtm = this.space()?.rtm;
    const cp = this.currentPlayer();
    if (!rtm || !cp || rtm.playerId !== cp.id) return;
    const now = Date.now();
    if (rtm.phase === 'COUNTER_PENDING' && rtm.counterDeadline && now >= rtm.counterDeadline) {
      this.auctionService.autoFillRtmCounterOnTimeout(this.spaceId, cp.id)
        .catch(err => console.error('Failed to auto-fill RTM counter:', err));
    } else if (rtm.phase === 'DECISION_PENDING' && rtm.decisionDeadline && now >= rtm.decisionDeadline) {
      this.auctionService.autoDeclineRtmOnTimeout(this.spaceId, cp.id)
        .catch(err => console.error('Failed to auto-decline RTM:', err));
    }
  }

  ngOnDestroy(): void {
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.closeHostTabWarning();
    this.routerSub.unsubscribe();
    this.clearSpaceDeletedTimers();
    this.stopLocalTimer();
    if (this.speechUtterance) {
      window.speechSynthesis.cancel();
    }
    if (this.sharedAudioCtx) {
      void this.sharedAudioCtx.close();
      this.sharedAudioCtx = null;
    }
    if (this.redirectTimeout) {
      clearTimeout(this.redirectTimeout);
    }
    if (this.autoCloseTimeout) {
      clearTimeout(this.autoCloseTimeout);
      this.autoCloseTimeout = null;
    }
    if (this.overlayTimeout1) {
      clearTimeout(this.overlayTimeout1);
      this.overlayTimeout1 = null;
    }
    if (this.overlayTimeout2) {
      clearTimeout(this.overlayTimeout2);
      this.overlayTimeout2 = null;
    }
    if (this.rtmTickInterval) {
      clearInterval(this.rtmTickInterval);
      this.rtmTickInterval = null;
    }
  }

  private handleVoiceAnnouncements(s: any): void {
    if (!('speechSynthesis' in window)) return;

    const playerId = s.currentPlayerId;
    const bidAmount = s.currentBid;
    const bidderId = s.currentBidderId;
    const bidderName = s.currentBidderName;

    // Reset tracking if no player is active on the block
    if (!playerId) {
      this.lastAnnouncedPlayerId = null;
      this.lastAnnouncedBidAmount = 0;
      this.lastAnnouncedBidderId = null;
      return;
    }

    // 1. Next player on block
    if (playerId !== this.lastAnnouncedPlayerId) {
      this.lastAnnouncedPlayerId = playerId;
      this.lastAnnouncedBidAmount = bidAmount;
      this.lastAnnouncedBidderId = bidderId;

      const player = this.players().find(p => p.id === playerId);
      if (player) {
        this.speak(`Next player up, ${player.name}. Base price: ${this.formatPriceText(player.basePrice)}.`);
        this.playGavelStrike();
      }
      return;
    }

    // 2. New bid placed
    if (bidderId && (bidAmount > this.lastAnnouncedBidAmount || bidderId !== this.lastAnnouncedBidderId)) {
      this.lastAnnouncedBidAmount = bidAmount;
      this.lastAnnouncedBidderId = bidderId;

      // DO NOT speak the amount
      this.playTickSound();
      return;
    }
  }

  private speak(text: string): void {
    window.speechSynthesis.cancel();
    this.speechUtterance = new SpeechSynthesisUtterance(text);
    this.speechUtterance.rate = 1.35; // Speed up to prevent overlap before next player loads
    const voices = window.speechSynthesis.getVoices();
    const englishVoice = voices.find(v => v.lang.startsWith('en'));
    if (englishVoice) {
      this.speechUtterance.voice = englishVoice;
    }
    window.speechSynthesis.speak(this.speechUtterance);
  }

  // --- Web Audio Synthesizer (Realistic sounds without static assets) ---

  /**
   * One shared AudioContext, lazily created. Creating a new context per sound
   * leaks them — browsers cap the count (~6), after which playback throws and
   * the main thread bogs down. We reuse one and resume it if the tab suspended
   * it (browsers suspend audio contexts in background tabs).
   */
  private sharedAudioCtx: AudioContext | null = null;
  private getAudioContext(): AudioContext | null {
    try {
      if (!this.sharedAudioCtx) {
        this.sharedAudioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      if (this.sharedAudioCtx.state === 'suspended') {
        void this.sharedAudioCtx.resume();
      }
      return this.sharedAudioCtx;
    } catch {
      return null;
    }
  }

  private playGavelStrike(): void {
    try {
      const audioCtx = this.getAudioContext();
      if (!audioCtx) return;
      const strike = (delay: number) => {
        const osc = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        const filter = audioCtx.createBiquadFilter();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(150, audioCtx.currentTime + delay);
        osc.frequency.exponentialRampToValueAtTime(10, audioCtx.currentTime + delay + 0.15);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(600, audioCtx.currentTime + delay);
        filter.frequency.exponentialRampToValueAtTime(50, audioCtx.currentTime + delay + 0.15);

        gainNode.gain.setValueAtTime(0.8, audioCtx.currentTime + delay);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + delay + 0.15);

        osc.connect(filter);
        filter.connect(gainNode);
        gainNode.connect(audioCtx.destination);

        osc.start(audioCtx.currentTime + delay);
        osc.stop(audioCtx.currentTime + delay + 0.16);
      };

      // Tap... Tap! double strike
      strike(0);
      strike(0.12);
    } catch (e) {
      console.warn('Gavel sound error:', e);
    }
  }

  private playTickSound(): void {
    try {
      const audioCtx = this.getAudioContext();
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gainNode = audioCtx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(1200, audioCtx.currentTime);

      gainNode.gain.setValueAtTime(0.06, audioCtx.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.05);

      osc.connect(gainNode);
      gainNode.connect(audioCtx.destination);

      osc.start();
      osc.stop(audioCtx.currentTime + 0.06);
    } catch (e) {
      console.warn('Tick sound error:', e);
    }
  }

  private playWarningTickSound(): void {
    try {
      const audioCtx = this.getAudioContext();
      if (!audioCtx) return;

      const playSingleWarning = (delay: number, pitch = 1500) => {
        const osc = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(pitch, audioCtx.currentTime + delay);

        gainNode.gain.setValueAtTime(0.12, audioCtx.currentTime + delay);
        gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + delay + 0.08);

        osc.connect(gainNode);
        gainNode.connect(audioCtx.destination);

        osc.start(audioCtx.currentTime + delay);
        osc.stop(audioCtx.currentTime + delay + 0.09);
      };

      // Play tick-tick double sound
      playSingleWarning(0, 1600);
      playSingleWarning(0.1, 1800);
    } catch (e) {
      console.warn('Warning tick sound error:', e);
    }
  }

  // --- Local Countdown Loop ---
  private startLocalTimer(endTime: any): void {
    this.stopLocalTimer();
    const endTimeMillis = endTime.toMillis();

    const tick = () => {
      const now = Date.now();
      const diff = endTimeMillis - now;

      if (diff <= 0) {
        this.timeLeft.set(0);
        this.timePercentage.set(0);
        this.stopLocalTimer();
        this.bidding.set(false); // Reset loading state on expiration
        if (this.isOwner()) {
          this.triggerAutoClose();
        }
        return;
      }

      const seconds = Math.ceil(diff / 1000);
      const prevSeconds = this.timeLeft();
      this.timeLeft.set(seconds);

      // Smooth percentage calculation based on custom bidTimer
      const timerSec = this.space()?.currentBidTimer ?? this.space()?.bidTimer ?? 20;
      const pct = Math.min(100, Math.max(0, (diff / (timerSec * 1000)) * 100));
      this.timePercentage.set(pct);

      // Play tick warnings
      if (seconds !== prevSeconds) {
        if (seconds <= 3 && seconds > 0) {
          this.playWarningTickSound();
        } else if (seconds <= 5 && seconds > 0) {
          this.playTickSound();
        }
      }
    };

    tick();
    this.timerInterval = setInterval(tick, 200);
  }

  private stopLocalTimer(): void {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  /**
   * UNBIDDEN players still eligible to be auctioned. During an ACTIVE accelerated
   * set this is intersected with the host-built allowlist so only the selected
   * players ever come up — every other auction rule stays identical.
   * In normal mode (acceleratePhase null) this returns exactly the original
   * `unbidden` list, so behaviour is unchanged.
   */
  private eligibleUnbidden(): AuctionPlayer[] {
    const list = (this.players() || []).filter(p => p.status === 'UNBIDDEN');
    const s = this.space();
    if (s?.acceleratePhase === 'ACTIVE' && s.acceleratedPlayerIds?.length) {
      const allow = new Set(s.acceleratedPlayerIds);
      return list.filter(p => allow.has(p.id));
    }
    return list;
  }

  /**
   * Pick the next player to put on the block. Normal mode keeps the original
   * behaviour exactly: random within the first (set-ordered) set. ACTIVE
   * accelerate mode picks flat-random across the whole selected pool.
   */
  private pickNextPlayer(): AuctionPlayer | null {
    const eligible = this.eligibleUnbidden();
    if (eligible.length === 0) return null;

    if (this.space()?.acceleratePhase === 'ACTIVE') {
      return eligible[Math.floor(Math.random() * eligible.length)];
    }

    // --- original logic, unchanged ---
    const uniqueSets = Array.from(new Set(eligible.map(p => p.set || ''))).filter(Boolean);
    uniqueSets.sort(compareSets);
    const activeSet = uniqueSets[0];
    const activeSetPlayers = eligible.filter(p => p.set === activeSet);
    return activeSetPlayers[Math.floor(Math.random() * activeSetPlayers.length)];
  }

  private queueNextPlayer(cp: AuctionPlayer): void {
    if (this.autoCloseTimeout) {
      clearTimeout(this.autoCloseTimeout);
    }

    // Accelerate requested mid-player: the player just finished — divert into the
    // selection phase instead of starting another player. No background auction.
    // Let the SOLD/UNSOLD overlay play (~3.5s) first, then pause for selection.
    if (this.space()?.acceleratePhase === 'PENDING') {
      this.closingPlayer.set(false);
      this.autoCloseTimeout = setTimeout(() => {
        this.soldOverlay.set(null);
        this.auctionService.enterAccelerateSelection(this.spaceId).catch(err =>
          console.error('Failed to enter accelerate selection:', err),
        );
      }, 3500);
      return;
    }

    const isAccelerate = this.space()?.acceleratePhase === 'ACTIVE';
    const plist = this.players() || [];
    const currentSet = cp.set;
    // In accelerate (flat pool) mode there are no sets — never show set completion.
    const isSetFinished = !isAccelerate &&
      !plist.some(p => p.set === currentSet && p.status === 'UNBIDDEN' && p.id !== cp.id);

    // If the set completed, wait 8.2s (3s player overlay + 3s set overlay + 2.2s fetching buffer)
    // Otherwise wait 5.2s (3s player overlay + 2.2s fetching buffer)
    const delayMs = isSetFinished ? 8200 : 5200;

    // Automatically queue the next player after the delay
    this.autoCloseTimeout = setTimeout(() => {
      // Guard: if accelerate selection started while we were waiting, stand down —
      // no player should come up while managers are selecting.
      const phase = this.space()?.acceleratePhase;
      if (phase === 'PENDING' || phase === 'SELECTING') {
        this.soldOverlay.set(null);
        this.closingPlayer.set(false);
        return;
      }

      const nextPlayer = this.pickNextPlayer();

      if (nextPlayer) {
        this.auctionService.startPlayerAuction(this.spaceId, nextPlayer)
          .then(() => {
            this.soldOverlay.set(null);
            this.toast.success(`Active player set: ${nextPlayer.name}`);
          })
          .catch(err => {
            this.soldOverlay.set(null);
            console.error('Failed to auto-start next player:', err);
          })
          .finally(() => {
            this.closingPlayer.set(false);
          });
      } else {
        this.soldOverlay.set(null);
        this.speak("The IPL Mega Auction has successfully concluded! Thank you for participating.");
        this.toast.success("Auction concluded! All players have been auctioned.");
        this.closingPlayer.set(false);
        this.auctionService.endAuction(this.spaceId).catch(err => {
          console.error('Failed to auto-end auction:', err);
        });
      }
    }, delayMs);
  }

  private async triggerAutoClose(): Promise<void> {
    if (!this.isOwner()) return;
    if (this.closingPlayer()) return;

    const cp = this.currentPlayer();
    const s = this.space();
    if (!cp || !s || cp.status !== 'IN_PROGRESS') return;

    // RTM HANDOFF GUARD: If an RTM state exists for this player, hand off to RTM flow & NEVER execute standard sale!
    if (s.rtm && s.rtm.playerId === cp.id) {
      if (s.rtm.phase === 'CLAIMED') {
        const claimantIsWinner = (s.rtm.claimantTeamId && s.rtm.claimantTeamId === s.currentBidderTeamId) ||
                                 (s.rtm.claimantUid && s.rtm.claimantUid === s.currentBidderId);
        if (!claimantIsWinner && s.currentBidderId) {
          const started = await this.auctionService.beginRtmCounterPhase(this.spaceId, cp.id);
          if (started) return;
        } else if (claimantIsWinner) {
          // RTM claimant is the highest natural bidder: clear RTM state so normal sale proceeds without deducting RTM card
          await this.auctionService.clearRtmState(this.spaceId);
        }
      } else {
        // RTM negotiation (COUNTER_PENDING / DECISION_PENDING / RESOLVED) is active.
        // finalizeRtmSale + watcher effect owns resolution.
        return;
      }
    }

    this.closingPlayer.set(true);

    try {
      if (s.currentBidderId) {
        await this.auctionService.closeAuctionStatus(this.spaceId, cp.id, 'SOLD');
        this.toast.success(`${cp.name} sold to ${s.currentBidderName} for ${this.formatPrice(s.currentBid || cp.basePrice)}.`);
      } else {
        // No bids — if RTM was claimed on an unbid player, RTM claim is void (no bid to match)
        const rtmNoBid = s.rtm;
        if (rtmNoBid && rtmNoBid.playerId === cp.id) {
          await this.auctionService.clearRtmState(this.spaceId);
        }
        await this.auctionService.closeAuctionStatus(this.spaceId, cp.id, 'UNSOLD');
        this.toast.info(`${cp.name} had no bids — marked UNSOLD.`);
      }

      this.queueNextPlayer(cp);

    } catch (err: any) {
      console.error('Auto close failed:', err);
      this.closingPlayer.set(false);
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (this.showEmojiPicker() && !target.closest('emoji-picker') && !target.closest('.emoji-toggle-btn')) {
      this.showEmojiPicker.set(false);
    }
    if (this.activeReactionMenuId() && !target.closest('.reaction-menu-trigger') && !target.closest('.reaction-popup')) {
      this.activeReactionMenuId.set(null);
    }
  }

  protected scrollToBottom(): void {
    try {
      setTimeout(() => {
        if (this.chatScrollContainer) {
          const el = this.chatScrollContainer.nativeElement;
          el.scrollTop = el.scrollHeight;
        }
      }, 50);
    } catch (err) {}
  }

  protected async sendChat(): Promise<void> {
    const text = this.chatText().trim();
    if (!text) return;

    const myP = this.myParticipant();
    const teamId = myP ? (myP.teamId ?? null) : null;
    const photoURL = this.user()?.photoURL ?? null;

    try {
      await this.auctionService.sendChatMessage(this.spaceId, text, teamId, photoURL);
      this.chatText.set('');
      this.showEmojiPicker.set(false);
      this.scrollToBottom();
    } catch (err: any) {
      console.error('Failed to send chat message:', err);
      this.toast.error('Unable to send message. Please try again.');
    }
  }

  protected onEmojiSelect(event: any): void {
    const emoji = event.detail?.unicode;
    if (emoji) {
      this.chatText.set(this.chatText() + emoji);
    }
  }

  protected toggleEmojiPicker(event: Event): void {
    event.stopPropagation();
    this.showEmojiPicker.update(v => !v);
  }

  protected async reactToMessage(messageId: string, emoji: string): Promise<void> {
    try {
      await this.auctionService.toggleMessageReaction(this.spaceId, messageId, emoji);
      this.activeReactionMenuId.set(null);
    } catch (err: any) {
      console.error('Failed to toggle message reaction:', err);
      this.toast.error('Unable to update reaction. Please try again.');
    }
  }

  private lastClickTime = 0;
  private lastClickMessageId = '';
  private touchTimeout: any = null;
  private touchStartX = 0;
  private touchStartY = 0;
  private touchPreventClick = false;

  protected onTouchStart(event: TouchEvent, msg: any): void {
    const touch = event.touches[0];
    this.touchStartX = touch.clientX;
    this.touchStartY = touch.clientY;
    this.touchPreventClick = false;

    if (this.touchTimeout) {
      clearTimeout(this.touchTimeout);
    }

    this.touchTimeout = setTimeout(() => {
      if (msg.id) {
        this.activeReactionMenuId.set(msg.id);
        this.touchPreventClick = true;
        if (navigator.vibrate) {
          navigator.vibrate(50);
        }
      }
    }, 600); // 600ms long press duration is the sweet spot
  }

  protected onTouchEnd(event: TouchEvent): void {
    if (this.touchTimeout) {
      clearTimeout(this.touchTimeout);
      this.touchTimeout = null;
    }
  }

  protected onTouchMove(event: TouchEvent): void {
    const touch = event.touches[0];
    const diffX = Math.abs(touch.clientX - this.touchStartX);
    const diffY = Math.abs(touch.clientY - this.touchStartY);
    // Cancel the timer if the user moves their finger significantly (e.g. scrolling)
    if (diffX > 10 || diffY > 10) {
      if (this.touchTimeout) {
        clearTimeout(this.touchTimeout);
        this.touchTimeout = null;
      }
    }
  }

  protected onMessageClick(msg: any, isMe: boolean): void {
    if (this.touchPreventClick) {
      this.touchPreventClick = false;
      return;
    }
    if (isMe || !msg.id) return;
    const now = Date.now();
    if (msg.id === this.lastClickMessageId && now - this.lastClickTime < 300) {
      this.reactToMessage(msg.id, '👍');
      this.lastClickTime = 0;
      this.lastClickMessageId = '';
    } else {
      this.lastClickTime = now;
      this.lastClickMessageId = msg.id;
    }
  }

  protected getReactionUsersCount(reactions: Record<string, Record<string, boolean>> | undefined, emoji: string): number {
    if (!reactions || !reactions[emoji]) return 0;
    return Object.keys(reactions[emoji]).length;
  }

  protected hasChatReacted(reactions: Record<string, Record<string, boolean>> | undefined, emoji: string): boolean {
    const u = this.user();
    if (!u || !reactions || !reactions[emoji]) return false;
    return !!reactions[emoji][u.uid];
  }

  protected getReactionEmojis(reactions: Record<string, Record<string, boolean>> | undefined): string[] {
    if (!reactions) return [];
    return Object.keys(reactions).filter(emoji => this.getReactionUsersCount(reactions, emoji) > 0);
  }

  // --- Host Dashboard Operations ---
  protected async seedAuction(): Promise<void> {
    this.seeding.set(true);
    try {
      await this.auctionService.seedAuctionPlayers(this.spaceId);
      this.toast.success('Successfully initialized the player pool and started the auction!');
    } catch (err: any) {
      this.toast.error('Failed to seed: ' + err.message);
    } finally {
      this.seeding.set(false);
    }
  }

  protected openResetConfirm(): void {
    this.confirmResetPool.set(true);
  }

  protected async resetAuction(): Promise<void> {
    this.confirmResetPool.set(false);
    this.resetting.set(true);
    try {
      await this.auctionService.resetAuction(this.spaceId);
      this.toast.success('Auction reset successfully!');
    } catch (err: any) {
      this.toast.error('Failed to reset: ' + err.message);
    } finally {
      this.resetting.set(false);
    }
  }

  protected async startNextPlayer(): Promise<void> {
    // No player may be started while managers are selecting their accelerate set.
    const phase = this.space()?.acceleratePhase;
    if (phase === 'PENDING' || phase === 'SELECTING') {
      this.toast.info('Auction is paused for player selection.');
      return;
    }

    const nextPlayer = this.pickNextPlayer();
    if (!nextPlayer) {
      this.toast.info('No more players left in the pool!');
      return;
    }
    this.startingPlayer.set(true);
    try {
      await this.auctionService.startPlayerAuction(this.spaceId, nextPlayer);
      this.toast.success(`Active player set: ${nextPlayer.name}`);
    } catch (err: any) {
      this.toast.error('Failed to start player: ' + err.message);
    } finally {
      this.startingPlayer.set(false);
    }
  }

  protected async markSold(playerId: string): Promise<void> {
    const cp = this.currentPlayer();
    if (!cp) return;
    this.closingPlayer.set(true);
    try {
      await this.auctionService.closeAuctionStatus(this.spaceId, playerId, 'SOLD');
      this.toast.success('Player marked as SOLD!');
      this.queueNextPlayer(cp);
    } catch (err: any) {
      this.toast.error('Failed to sell: ' + err.message);
      this.closingPlayer.set(false);
    }
  }

  protected async markUnsold(playerId: string): Promise<void> {
    const cp = this.currentPlayer();
    if (!cp) return;
    this.closingPlayer.set(true);
    try {
      await this.auctionService.closeAuctionStatus(this.spaceId, playerId, 'UNSOLD');
      this.toast.success('Player marked as UNSOLD!');
      this.queueNextPlayer(cp);
    } catch (err: any) {
      this.toast.error('Failed to set unsold: ' + err.message);
      this.closingPlayer.set(false);
    }
  }

  // --- Accelerate Auction handlers ---

  /** Host opens the confirmation popup. */
  protected openAccelerateConfirm(): void {
    this.menuOpen.set(false);
    this.showAccelerateConfirm.set(true);
  }

  protected async confirmAccelerate(): Promise<void> {
    const managers = this.participants() || [];
    const hasAtLeastOneWith18 = managers.some(m => this.getBoughtPlayers(m.uid).length >= 18);

    if (!hasAtLeastOneWith18) {
      const underLimit: string[] = [];
      for (const m of managers) {
        const boughtCount = this.getBoughtPlayers(m.uid).length;
        const cleanName = m.displayName.split(' (')[0];
        underLimit.push(`${cleanName} (${boughtCount}/18)`);
      }
      this.showAccelerateConfirm.set(false);
      this.accelerateLimitError.set(underLimit);
      return;
    }

    this.requestingAccelerate.set(true);
    try {
      const phase = await this.auctionService.requestAccelerate(this.spaceId);
      this.showAccelerateConfirm.set(false);
      if (phase === 'PENDING') {
        this.toast.info('Finishing the current player, then opening player selection…');
      } else {
        this.toast.info('Auction paused. Pick the players you still want.');
      }
    } catch (err: any) {
      this.toast.error(err.message || 'Failed to start accelerate.');
    } finally {
      this.requestingAccelerate.set(false);
    }
  }

  /** Toggle a player in/out of the local selection (no DB write — pure local). */
  protected toggleAcceleratePick(id: string): void {
    const next = new Set(this.acceleratePicked());
    if (next.has(id)) next.delete(id); else next.add(id);
    this.acceleratePicked.set(next);
  }

  protected setAccelerateRole(role: string): void {
    this.accelerateRoleFilter.set(role);
  }

  protected toggleSelectionFilter(type: 'SELECTED' | 'UNSELECTED'): void {
    if (this.accelerateSelectionFilter() === type) {
      this.accelerateSelectionFilter.set('ALL');
    } else {
      this.accelerateSelectionFilter.set(type);
    }
  }

  /** Count of selectable players for a given role chip. */
  protected accelerateRoleCount(role: string): number {
    const plist = this.players() || [];
    const currentId = this.space()?.currentPlayerId;
    const base = plist.filter(p => p.id !== currentId && (p.status === 'UNBIDDEN' || p.status === 'UNSOLD'));
    return base.filter(p => matchesAccelerateRole(p, role)).length;
  }

  /** Participant submits (or re-submits) their picks. One RTD write. */
  protected async submitAcceleratePicks(): Promise<void> {
    const ids = [...this.acceleratePicked()];
    if (ids.length === 0) {
      this.toast.info('Select at least one player first.');
      return;
    }
    this.submittingPicks.set(true);
    try {
      await this.auctionService.submitAcceleratePicks(this.spaceId, ids);
      this.hasSubmittedPicks.set(true);
      this.toast.success(`Submitted ${ids.length} players. You can still edit & resubmit.`);
    } catch (err: any) {
      this.toast.error(err.message || 'Failed to submit picks.');
    } finally {
      this.submittingPicks.set(false);
    }
  }

  /** Host finishes selection → builds the Accelerated Set and starts it. */
  protected async finishAccelerate(): Promise<void> {
    this.finishingAccelerate.set(true);
    try {
      // 1. Auto-submit host's own local picks first (if any) to ensure they are not lost
      const hostPicks = [...this.acceleratePicked()];
      if (hostPicks.length > 0) {
        await this.auctionService.submitAcceleratePicks(this.spaceId, hostPicks);
        this.hasSubmittedPicks.set(true);
      }

      // 2. Delay for 1.5 seconds to let any pending participant DB writes settle
      await new Promise(resolve => setTimeout(resolve, 1500));

      const count = await this.auctionService.finishAccelerate(this.spaceId);
      this.toast.success(`Accelerated Set created with ${count} players!`);

      // Wait for local Firestore state to sync to 'ACTIVE' phase
      let attempts = 0;
      while (attempts < 20) {
        if (this.space()?.acceleratePhase === 'ACTIVE') {
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 300));
        attempts++;
      }

      // The ACTIVE reveal modal sequence shows for everyone; the host auto-starts the first
      // player right after both stages of the modal sequence complete (7.0 seconds).
      setTimeout(() => {
        this.startNextPlayer().catch(err => console.error('Auto-start accelerated set failed:', err));
      }, 7000);
    } catch (err: any) {
      this.toast.error(err.message || 'Failed to start the accelerated set.');
    } finally {
      this.finishingAccelerate.set(false);
    }
  }

  /** Host cancels accelerate before finishing — resumes the normal auction. */
  protected async cancelAccelerate(): Promise<void> {
    this.cancellingAccelerate.set(true);
    try {
      await this.auctionService.cancelAccelerate(this.spaceId);
      this.toast.info('Accelerate cancelled. Resuming the auction.');
    } catch (err: any) {
      this.toast.error(err.message || 'Failed to cancel accelerate.');
    } finally {
      this.cancellingAccelerate.set(false);
    }
  }

  // --- IPL Team selection & Helper methods ---
  protected getClaimedUser(teamId: string): string | null {
    const plist = this.participants() || [];
    const found = plist.find(p => p.teamId === teamId);
    return found ? found.displayName.split(' (')[0] : null;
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

  /** Raw brand hex for a team — used to tint the franchise modal glow/header. */
  protected getTeamHex(teamId?: string | null): string {
    const team = teamId ? IPL_TEAMS.find(t => t.id === teamId) : null;
    return team?.bgHex || '#6366f1'; // fall back to the app's indigo accent
  }

  /**
   * Confetti burst in the winning franchise's colours when the current user
   * lands a player. Two angled cannons from the bottom corners.
   */
  private celebrateWin(teamId?: string | null): void {
    const colors = [this.getTeamHex(teamId), '#ffffff', '#fbbf24'];
    // zIndex above the SOLD overlay (z-50); fires even under "reduce motion"
    // since this celebration is a deliberate, user-requested reward.
    const base = { spread: 75, startVelocity: 55, ticks: 220, zIndex: 200, colors };
    confetti({ ...base, particleCount: 90, origin: { x: 0, y: 0.95 }, angle: 60 });
    confetti({ ...base, particleCount: 90, origin: { x: 1, y: 0.95 }, angle: 120 });
    // A central burst on top of the overlay card for extra punch.
    confetti({ ...base, particleCount: 60, origin: { x: 0.5, y: 0.4 }, startVelocity: 40 });
  }

  protected async selectTeam(teamId: string, teamName: string): Promise<void> {
    const u = this.user();
    if (!u) return;
    try {
      await this.auctionService.selectTeam(this.spaceId, u.uid, teamId, teamName);
      this.toast.success(`You have claimed ${teamName}!`);
    } catch (err: any) {
      this.toast.error('Failed to claim team: ' + err.message);
    }
  }

  protected async declareRtm(): Promise<void> {
    const cp = this.currentPlayer();
    const myP = this.myParticipant();
    const u = this.user();
    if (!cp || !myP || !u || !myP.teamId) return;
    this.claimingRtm.set(true);
    try {
      await this.auctionService.declareRtmIntent(this.spaceId, cp.id, u.uid, myP.teamId, myP.teamName || myP.displayName);
      this.toast.success(`RTM exercised for ${cp.name}! You'll get a chance to match the winning bid.`);
    } catch (err: any) {
      this.toast.error(err.message || 'Could not exercise RTM.');
    } finally {
      this.claimingRtm.set(false);
    }
  }

  /** User clicked NO on the RTM floater — hide floater for the rest of this player's auction. */
  protected declineRtmFloater(): void {
    const cp = this.currentPlayer();
    if (cp) {
      this.rtmDeclinedForPlayerId.set(cp.id);
    }
  }

  protected async submitRtmCounterPrice(amount: number): Promise<void> {
    const cp = this.currentPlayer();
    if (!cp) return;
    this.submittingRtmCounter.set(true);
    try {
      await this.auctionService.submitRtmCounter(this.spaceId, cp.id, amount);
    } catch (err: any) {
      this.toast.error(err.message || 'Could not submit your price.');
    } finally {
      this.submittingRtmCounter.set(false);
    }
  }

  protected async decideRtmClaim(decision: 'ACCEPT' | 'DECLINE'): Promise<void> {
    const cp = this.currentPlayer();
    if (!cp) return;
    this.decidingRtm.set(true);
    try {
      await this.auctionService.decideRtm(this.spaceId, cp.id, decision);
    } catch (err: any) {
      this.toast.error(err.message || 'Could not submit your decision.');
    } finally {
      this.decidingRtm.set(false);
    }
  }

  protected hasLimitError(): boolean {
    return this.getLimitErrorText() !== '';
  }

  protected getLimitErrorText(): string {
    const cp = this.currentPlayer();
    const myP = this.myParticipant();
    if (!cp || !myP) return '';

    const nextPrice = this.nextBidAmount();
    // Budget limit
    if (nextPrice > myP.budget) {
      return 'Insufficient wallet budget!';
    }
    // Squad limit
    const squad = this.getBoughtPlayers(myP.uid);
    if (squad.length >= 25) {
      return 'Squad limit reached (Max 25 players)!';
    }
    // Overseas limit
    const isOverseas = cp.nationality.toLowerCase() !== 'india';
    if (isOverseas) {
      const overseasCount = this.getOverseasCount(myP.uid);
      if (overseasCount >= 8) {
        return 'Overseas quota full (Max 8 players)!';
      }
    }
    return '';
  }

  // --- Bidder Operations ---
  protected async bid(increment: number): Promise<void> {
    const cp = this.currentPlayer();
    const sp = this.space();
    if (!cp || !sp) return;
    this.bidding.set(true);

    const currentBid = sp.currentBid || 0;
    const hasPreviousBid = sp.currentBidderId !== null;
    const targetBid = hasPreviousBid ? (currentBid + increment) : currentBid;

    const myP = this.myParticipant();
    const myBudget = myP?.budget || 0;
    const myTeamId = myP?.teamId || null;

    try {
      await this.auctionService.placeBid(this.spaceId, cp.id, targetBid, myBudget, myTeamId);
    } catch (err: any) {
      this.toast.error(err.message);
    } finally {
      this.bidding.set(false);
    }
  }

  // --- Pricing formatting helpers ---
  protected formatPrice(lakhs: number): string {
    if (lakhs >= 100) {
      const cr = lakhs / 100;
      return `${cr.toFixed(2)} Cr`;
    }
    return `${lakhs} Lakhs`;
  }

  private formatPriceText(lakhs: number): string {
    if (lakhs >= 100) {
      const cr = lakhs / 100;
      // Drop trailing zeros so 4.00 -> "4", but 2.45 -> "2.45"
      const crText = parseFloat(cr.toFixed(2)).toString();
      return `${crText} Crore`;
    }
    return `${lakhs} Lakhs`;
  }

  // --- Participant franchise details ---
  protected getBoughtPlayers(userId: string): AuctionPlayer[] {
    return (this.players() || []).filter(p => p.soldTo === userId && p.status === 'SOLD');
  }

  protected getOverseasCount(userId: string): number {
    return this.getBoughtPlayers(userId).filter(p => p.nationality.toLowerCase() !== 'india').length;
  }

  // ==========================================
  // === PRESERVED ORIGINAL ANNOUNCEMENT FEED ===
  // ==========================================
  protected readonly feedLoaded = signal(false);
  private readonly feed = toSignal(
    this.announcements.list(this.spaceId).pipe(tap(() => this.feedLoaded.set(true))),
    { initialValue: [] as Announcement[] },
  );

  protected readonly sortedFeed = computed(() =>
    [...this.feed()].sort((a, b) => Number(b.pinned) - Number(a.pinned)),
  );

  private readonly memberUids = computed(
    () => this.space()?.members ?? [],
    {
      equal: (a, b) => {
        if (a.length !== b.length) return false;
        const setA = new Set(a);
        return b.every(val => setA.has(val));
      }
    }
  );

  protected readonly members = toSignal(
    toObservable(this.memberUids).pipe(switchMap((uids) => this.users.watchProfiles(uids))),
    { initialValue: [] as AppUser[] },
  );

  protected readonly ownerUid = computed(() => this.space()?.createdBy);

  protected readonly isOwner = computed(() => {
    const s = this.space();
    const u = this.user();
    return !!s && !!u && s.createdBy === u.uid;
  });

  protected readonly hostLeft = computed(() => {
    const s = this.space();
    const plist = this.participants() || [];
    const u = this.user();
    if (!s || plist.length === 0 || !u) return false;
    if (this.isOwner()) return false; // Host doesn't see "Host left"

    // Host is left if they are not in the participants list
    const ownerPresent = plist.some(p => p.uid === s.createdBy);
    return !ownerPresent;
  });

  protected readonly isMember = computed(() => {
    const u = this.user();
    const s = this.space();
    return !!u && !!s && s.members.includes(u.uid);
  });

  protected confirmExit(): void {
    // If host is trying to leave during a live auction, show the host-specific modal
    if (this.isOwner() && this.isAuctionLive()) {
      this.pendingNavigationUrl = '/dashboard';
      this.showHostLeaveWarning.set(true);
      return;
    }
    this.showExitWarning.set(true);
  }

  protected handleConfirmExit(): void {
    this.showExitWarning.set(false);
    this.exitToDashboard();
  }

  // --- Host Leave Guard Methods ---

  /**
   * Whether the auction is currently in a live/active state. Accelerate phases
   * (including the PAUSED selection window) count as "live" so the host-leave
   * guard fires there too — the host can't silently abandon mid-accelerate.
   */
  private isAuctionLive(): boolean {
    const s = this.space();
    if (!s) return false;
    // Once concluded, the auction is never "live" — allow navigation to
    // post-auction-analysis without the leave guard blocking it.
    if (s.auctionStatus === 'CONCLUDED') return false;
    if (s.auctionStatus === 'LIVE') return true;
    const phase = s.acceleratePhase;
    return phase === 'PENDING' || phase === 'SELECTING' || phase === 'ACTIVE';
  }

  /**
   * Called by the CanDeactivate route guard.
   * Returns false to block navigation when the host is in a live auction,
   * showing a confirmation modal instead.
   */
  canDeactivate(): boolean {
    // Only block if user is the host AND auction is live
    if (this.isOwner() && this.isAuctionLive()) {
      // Store the URL the router was trying to navigate to
      // We listen for NavigationStart to capture it
      this.showHostLeaveWarning.set(true);
      return false;
    }
    return true;
  }

  /** Catch browser back/forward navigation to capture the target URL */
  private routerSub = this.router.events.subscribe(event => {
    if (event instanceof NavigationStart && this.isOwner() && this.isAuctionLive()) {
      this.pendingNavigationUrl = event.url;
    }
  });

  /** Prevent browser tab close / refresh when host is in a live auction */
  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.isOwner() && this.isAuctionLive()) {
      event.preventDefault();
    }
  }

  /** Host confirmed: terminate auction for all and navigate away */
  protected async confirmHostLeave(): Promise<void> {
    this.terminatingAuction.set(true);
    try {
      const u = this.user();
      if (u) {
        await this.auctionService.hostLeaveAuction(this.spaceId, u.uid);
      }
      this.showHostLeaveWarning.set(false);
      this.pendingNavigationUrl = null;
      // The auction is now CONCLUDED. The conclusion watcher shows the
      // post-auction loader and routes the host — like every participant —
      // to the analysis board. We must NOT navigate to the dashboard here,
      // or the host would land there and then get yanked to the analysis page.
    } catch (err: any) {
      this.toast.error('Failed to terminate auction: ' + err.message);
      console.error('Host leave failed:', err);
    } finally {
      this.terminatingAuction.set(false);
    }
  }

  /** Host cancelled: stay on the page */
  protected cancelHostLeave(): void {
    this.showHostLeaveWarning.set(false);
    this.pendingNavigationUrl = null;
  }

  protected showHostTabWarningDialog(): void {
    if (this.tabWarningTimer) {
      clearInterval(this.tabWarningTimer);
    }
    this.tabWarningCountdown.set(3);
    this.showHostTabWarning.set(true);

    this.logger.logEvent('host_tab_warning_shown', {
      spaceId: this.spaceId,
    });

    this.tabWarningTimer = setInterval(() => {
      const count = this.tabWarningCountdown();
      if (count > 1) {
        this.tabWarningCountdown.set(count - 1);
      } else {
        this.closeHostTabWarning();
      }
    }, 1000);
  }

  protected closeHostTabWarning(): void {
    if (this.tabWarningTimer) {
      clearInterval(this.tabWarningTimer);
      this.tabWarningTimer = null;
    }
    this.showHostTabWarning.set(false);
  }

  protected openTimerSelector(): void {
    this.showTimerSelector.set(true);
  }

  protected async setBidTimer(seconds: number): Promise<void> {
    this.updatingTimer.set(true);
    try {
      await this.auctionService.updateBidTimer(this.spaceId, seconds);
      this.toast.success(`Bidding timer updated to ${seconds} seconds!`);
      this.showTimerSelector.set(false);
    } catch (err: any) {
      this.toast.error('Failed to update timer: ' + err.message);
    } finally {
      this.updatingTimer.set(false);
    }
  }

  protected async exitToDashboard(): Promise<void> {
    if (this.redirectTimeout) {
      clearTimeout(this.redirectTimeout);
      this.redirectTimeout = null;
    }
    const u = this.user();
    if (u && this.isOwner() && this.isAuctionLive()) {
      await this.auctionService.hostLeaveAuction(this.spaceId, u.uid);
    }
    this.router.navigate(['/dashboard']);
  }

  private triggerSpaceDeleted(): void {
    if (this.deletingSpace() || this.leaving()) return;
    if (this.spaceDeleted()) return;

    this.spaceDeleted.set(true);
    this.spaceDeletedCountdown.set(5);

    this.stopLocalTimer();
    if (this.speechUtterance) {
      window.speechSynthesis.cancel();
    }

    this.spaceDeletedInterval = setInterval(() => {
      const current = this.spaceDeletedCountdown();
      if (current > 1) {
        this.spaceDeletedCountdown.set(current - 1);
      } else {
        this.clearSpaceDeletedTimers();
        this.exitToDashboardDirectly();
      }
    }, 1000);
  }

  protected exitToDashboardDirectly(): void {
    this.clearSpaceDeletedTimers();
    this.router.navigate(['/dashboard']);
  }

  private clearSpaceDeletedTimers(): void {
    if (this.spaceDeletedInterval) {
      clearInterval(this.spaceDeletedInterval);
      this.spaceDeletedInterval = null;
    }
  }

  private triggerPostAuctionLoader(): void {
    this.concludingAuction.set(true);
    this.stopLocalTimer();
    if (this.speechUtterance) {
      window.speechSynthesis.cancel();
    }
    setTimeout(() => {
      this.concludingAuction.set(false);
      this.router.navigate(['/spaces', this.spaceId, 'post-auction-analysis']);
    }, 5000);
  }

  protected openEndAuctionConfirm(): void {
    this.menuOpen.set(false);
    this.confirmEndAuction.set(true);
  }

  protected async endAuction(): Promise<void> {
    this.endingAuction.set(true);
    try {
      await this.auctionService.endAuction(this.spaceId);
      this.confirmEndAuction.set(false);
      this.toast.success('Auction concluded!');
    } catch (err: any) {
      this.toast.error('Failed to end auction: ' + err.message);
      console.error(err);
    } finally {
      this.endingAuction.set(false);
    }
  }

  protected banParticipant(participant: AuctionParticipant, event: Event): void {
    event.stopPropagation();
    this.confirmBanParticipant.set(participant);
  }

  protected cancelBanParticipant(): void {
    this.confirmBanParticipant.set(null);
  }

  protected async confirmBan(): Promise<void> {
    const target = this.confirmBanParticipant();
    if (!target) return;
    try {
      await this.spaces.banUser(this.spaceId, target.uid);
      this.toast.success(`Manager "${target.displayName.split(' (')[0]}" banned successfully.`);
      this.confirmBanParticipant.set(null);
    } catch (err: any) {
      this.toast.error('Failed to ban manager: ' + err.message);
      console.error(err);
    }
  }

  protected readonly draft = signal('');
  protected readonly posting = signal(false);

  protected async post(): Promise<void> {
    const text = this.draft().trim();
    if (!text) return;
    this.posting.set(true);
    try {
      await this.announcements.post(this.spaceId, text);
      this.draft.set('');
    } catch (err) {
      this.toast.error('Could not post. Please try again.');
      console.error('Post announcement failed', err);
    } finally {
      this.posting.set(false);
    }
  }

  protected readonly editingId = signal<string | null>(null);
  protected readonly editDraft = signal('');

  protected startEdit(a: Announcement): void {
    this.editingId.set(a.id);
    this.editDraft.set(a.text);
  }

  protected cancelEdit(): void {
    this.editingId.set(null);
  }

  protected async saveEdit(a: Announcement): Promise<void> {
    const text = this.editDraft().trim();
    if (!text) return;
    try {
      await this.announcements.edit(this.spaceId, a.id, text);
      this.editingId.set(null);
      this.toast.success('Announcement updated');
    } catch (err) {
      this.toast.error('Could not update. Please try again.');
      console.error('Edit announcement failed', err);
    }
  }

  protected readonly confirmDeleteId = signal<string | null>(null);

  protected async remove(a: Announcement): Promise<void> {
    try {
      await this.announcements.remove(this.spaceId, a.id);
      this.confirmDeleteId.set(null);
      this.toast.success('Announcement deleted');
    } catch (err) {
      this.toast.error('Could not delete. Please try again.');
      console.error('Delete announcement failed', err);
    }
  }

  protected async togglePin(a: Announcement): Promise<void> {
    try {
      await this.announcements.setPinned(this.spaceId, a.id, !a.pinned);
      this.toast.info(a.pinned ? 'Unpinned' : 'Pinned to top');
    } catch (err) {
      this.toast.error('Could not update pin.');
      console.error('Toggle pin failed', err);
    }
  }

  protected reactionCount(a: Announcement, emoji: string): number {
    return a.reactions?.[emoji]?.length ?? 0;
  }

  protected hasReacted(a: Announcement, emoji: string): boolean {
    const uid = this.user()?.uid;
    return !!uid && (a.reactions?.[emoji]?.includes(uid) ?? false);
  }

  protected async toggleReaction(a: Announcement, emoji: string): Promise<void> {
    try {
      await this.announcements.setReaction(this.spaceId, a.id, emoji, !this.hasReacted(a, emoji));
    } catch (err) {
      this.toast.error('Could not react.');
      console.error('Toggle reaction failed', err);
    }
  }

  protected readonly menuOpen = signal(false);
  protected readonly confirmDeleteSpace = signal(false);
  protected readonly deletingSpace = signal(false);

  protected openDeleteConfirm(): void {
    this.menuOpen.set(false);
    this.confirmDeleteSpace.set(true);
  }

  protected readonly confirmLeave = signal(false);
  protected readonly leaving = signal(false);

  protected openLeaveConfirm(): void {
    this.menuOpen.set(false);
    this.confirmLeave.set(true);
  }

  protected async leave(): Promise<void> {
    this.leaving.set(true);
    try {
      const u = this.user();
      if (u && this.isOwner()) {
        await this.auctionService.hostLeaveAuction(this.spaceId, u.uid);
      }
      await this.spaces.leaveSpace(this.spaceId);
      this.toast.success('You left the space');
      await this.router.navigate(['/dashboard']);
    } catch (err) {
      this.toast.error('Could not leave. Please try again.');
      console.error('Leave space failed', err);
    } finally {
      this.leaving.set(false);
    }
  }

  protected async deleteSpace(): Promise<void> {
    this.deletingSpace.set(true);
    try {
      await this.auctionService.closeAndDestroyAuction(this.spaceId);
      await this.spaces.deleteSpace(this.spaceId);
      this.toast.success('Space deleted');
      await this.router.navigate(['/dashboard']);
    } catch (err) {
      this.toast.error('Could not delete the space.');
      console.error('Delete space failed', err);
    } finally {
      this.deletingSpace.set(false);
    }
  }

  protected readonly joining = signal(false);

  protected async join(): Promise<void> {
    this.joining.set(true);
    try {
      await this.spaces.joinSpace(this.spaceId);
      this.toast.success('Joined the space');
    } catch (err) {
      this.toast.error('Could not join. Please try again.');
      console.error('Join space failed', err);
    } finally {
      this.joining.set(false);
    }
  }

  protected async copyCode(): Promise<void> {
    const code = this.space()?.joinCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      this.toast.success('Code copied to clipboard');
    } catch {
      this.toast.error('Could not copy the code');
    }
  }
}
