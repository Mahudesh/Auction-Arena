import { Component, model, signal } from '@angular/core';

@Component({
  selector: 'app-rules-board',
  standalone: true,
  template: `
    @if (isOpen()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md" role="dialog" aria-modal="true" aria-labelledby="rules-board-title" (keydown.escape)="isOpen.set(false)">
        <div class="animate-pop-in relative w-full max-w-4xl h-[85vh] rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl flex flex-col overflow-hidden text-white">
          <!-- Top Neon Header Stripe -->
          <div class="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-indigo-500 via-purple-500 to-fuchsia-500"></div>

          <!-- Modal Header -->
          <div class="shrink-0 flex items-center justify-between border-b border-slate-800 px-4 sm:px-6 py-3.5 sm:py-5">
            <div>
              <h2 id="rules-board-title" class="text-base sm:text-xl font-black text-white tracking-tight flex items-center gap-2">
                <img src="assets/images/logos/upcoming-pool-icon.svg" alt="" class="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" /> Auction Arena Guide
              </h2>
              <p class="text-[10px] sm:text-xs text-slate-400 mt-0.5 hidden sm:block">Master the mega draft rules and accelerate your path to the trophy</p>
            </div>
            <button type="button" (click)="isOpen.set(false)" class="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl bg-slate-800/80 border border-slate-700/60 text-slate-400 hover:text-white transition active:scale-95" aria-label="Close rules">
              <svg class="h-4.5 w-4.5 sm:h-5 sm:w-5" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <!-- Main Content Area -->
          <div class="flex-1 min-h-0 flex flex-col md:flex-row">
            <!-- Tabs Sidebar (left on md+, top on mobile) -->
            <div class="w-full md:w-56 shrink-0 border-b md:border-b-0 md:border-r border-slate-800 bg-slate-900/60 p-2 sm:p-3 flex md:flex-col gap-1.5 overflow-x-auto md:overflow-x-visible md:overflow-y-auto scrollbar-thin">
              <button type="button" (click)="rulesTab.set('setup')"
                [class]="rulesTab() === 'setup' ? 'bg-indigo-600 text-white font-black' : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'"
                class="shrink-0 md:flex-initial text-left px-3 md:px-4 py-2 md:py-3 rounded-xl text-[10px] md:text-xs font-bold uppercase tracking-wider transition whitespace-nowrap flex items-center gap-1.5 md:gap-2">
                🏠 Setup Guide
              </button>
              <button type="button" (click)="rulesTab.set('bidding')"
                [class]="rulesTab() === 'bidding' ? 'bg-indigo-600 text-white font-black' : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'"
                class="shrink-0 md:flex-initial text-left px-3 md:px-4 py-2 md:py-3 rounded-xl text-[10px] md:text-xs font-bold uppercase tracking-wider transition whitespace-nowrap flex items-center gap-1.5 md:gap-2">
                🔨 Bidding Rules
              </button>
              <button type="button" (click)="rulesTab.set('limits')"
                [class]="rulesTab() === 'limits' ? 'bg-indigo-600 text-white font-black' : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'"
                class="shrink-0 md:flex-initial text-left px-3 md:px-4 py-2 md:py-3 rounded-xl text-[10px] md:text-xs font-bold uppercase tracking-wider transition whitespace-nowrap flex items-center gap-1.5 md:gap-2">
                🚫 Franchise Limits
              </button>
              <button type="button" (click)="rulesTab.set('rtm')"
                [class]="rulesTab() === 'rtm' ? 'bg-amber-500 text-slate-950 font-black' : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'"
                class="shrink-0 md:flex-initial text-left px-3 md:px-4 py-2 md:py-3 rounded-xl text-[10px] md:text-xs font-bold uppercase tracking-wider transition whitespace-nowrap flex items-center gap-1.5 md:gap-2">
                ⚡ Right to Match (RTM)
              </button>
              <button type="button" (click)="rulesTab.set('accelerate')"
                [class]="rulesTab() === 'accelerate' ? 'bg-fuchsia-600 text-white font-black' : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'"
                class="shrink-0 md:flex-initial text-left px-3 md:px-4 py-2 md:py-3 rounded-xl text-[10px] md:text-xs font-bold uppercase tracking-wider transition whitespace-nowrap flex items-center gap-1.5 md:gap-2">
                ⚡ Accelerate Mode
              </button>
              <button type="button" (click)="rulesTab.set('analysis')"
                [class]="rulesTab() === 'analysis' ? 'bg-indigo-600 text-white font-black' : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'"
                class="shrink-0 md:flex-initial text-left px-3 md:px-4 py-2 md:py-3 rounded-xl text-[10px] md:text-xs font-bold uppercase tracking-wider transition whitespace-nowrap flex items-center gap-1.5 md:gap-2">
                <i class="pi pi-microchip-ai"></i> AI Analysis
              </button>
            </div>

            <!-- Scrollable content panel (right) -->
            <div class="flex-1 overflow-y-auto p-6 md:p-8 space-y-6 text-slate-300 leading-relaxed text-sm">
              @if (rulesTab() === 'setup') {
                <div class="space-y-5 animate-fade-in">
                  <h3 class="text-lg font-black text-white flex items-center gap-2 border-b border-slate-800 pb-2">🏠 Draft Lobby Creation & Configuration</h3>
                  <p>Learn how to host and configure your custom auction room for your group:</p>
                  
                  <div class="grid gap-4 sm:grid-cols-2">
                    <div class="bg-slate-950/40 border border-slate-850 p-4 rounded-2xl">
                      <div class="text-xl mb-2">⚙️ 1. Room Settings</div>
                      <p class="text-xs text-slate-400 leading-relaxed">Name your lobby (e.g. "IPL Mega Draft 2026") and set public/private visibility. Public rooms appear under Discover, private rooms require a 6-character code.</p>
                    </div>
                    <div class="bg-slate-950/40 border border-slate-850 p-4 rounded-2xl">
                      <div class="text-xl mb-2">💸 2. Purse Cap & Timers</div>
                      <p class="text-xs text-slate-400 leading-relaxed">Configure the base team budget (₹60Cr to ₹120Cr) and custom bid clock (5s to 60s per player). These parameters ensure matching squad strategy limits.</p>
                    </div>
                  </div>

                  <div class="bg-slate-950/60 border border-slate-850 p-5 rounded-2xl space-y-3">
                    <h4 class="font-bold text-white text-xs uppercase tracking-wider text-indigo-400">Quick Start Checklist</h4>
                    <ul class="space-y-2 text-xs">
                      <li class="flex items-start gap-2">
                        <span class="text-emerald-400">✓</span>
                        <span><strong>Claim Franchise:</strong> After joining, claim one of the available IPL teams. This claims your franchise logo, colors, and squad list.</span>
                      </li>
                      <li class="flex items-start gap-2">
                        <span class="text-emerald-400">✓</span>
                        <span><strong>Seed Pool:</strong> Once managers join, the Host clicks <strong>Seed Player Pool</strong> to load the full 620+ player pool and start the draft.</span>
                      </li>
                    </ul>
                  </div>
                </div>
              }

              @if (rulesTab() === 'bidding') {
                <div class="space-y-5 animate-fade-in">
                  <h3 class="text-lg font-black text-white flex items-center gap-2 border-b border-slate-800 pb-2">🔨 Bidding Mechanics & Hammer Actions</h3>
                  <p>How the live bidding arena resolves player ownership:</p>

                  <div class="bg-slate-950/40 border border-slate-850 p-4 rounded-2xl">
                    <h4 class="font-extrabold text-white text-xs uppercase tracking-wider mb-2 text-indigo-400">The Bidding Flow</h4>
                    <div class="flex flex-col sm:flex-row justify-between items-center gap-4 text-center py-2">
                      <div class="bg-slate-900 border border-slate-800 px-3 py-2 rounded-xl text-xs font-bold w-full sm:w-auto">1. Player enters block <br><span class="text-[10px] text-slate-500">at Base Price</span></div>
                      <div class="text-indigo-500 font-bold hidden sm:block">➜</div>
                      <div class="bg-slate-900 border border-slate-800 px-3 py-2 rounded-xl text-xs font-bold w-full sm:w-auto">2. Bid Placed <br><span class="text-[10px] text-slate-500">Clock Resets</span></div>
                      <div class="text-indigo-500 font-bold hidden sm:block">➜</div>
                      <div class="bg-slate-900 border border-slate-800 px-3 py-2 rounded-xl text-xs font-bold w-full sm:w-auto">3. Timer Runs Out <br><span class="text-[10px] text-slate-500">Gavel Falls (SOLD)</span></div>
                    </div>
                  </div>

                  <div class="grid gap-4 sm:grid-cols-2 text-xs">
                    <div class="bg-slate-950/40 border border-slate-850 p-4 rounded-2xl space-y-2">
                      <h4 class="font-bold text-white">Bid Increments</h4>
                      <p class="text-slate-400 leading-relaxed">Increment rises dynamically based on current bid value:</p>
                      <ul class="list-disc pl-4 space-y-1 text-[11px] text-slate-400">
                        <li>Bids up to ₹200L: <strong>₹5L</strong> increment</li>
                        <li>Bids ₹200L – ₹500L: <strong>₹10L</strong> increment</li>
                        <li>Bids ₹500L – ₹1000L: <strong>₹20L</strong> increment</li>
                        <li>Bids above ₹1000L: <strong>₹50L</strong> increment</li>
                      </ul>
                    </div>

                    <div class="bg-slate-950/40 border border-slate-850 p-4 rounded-2xl space-y-2">
                      <h4 class="font-bold text-white">Timer Extensions (Anti-Sniping)</h4>
                      <p class="text-slate-400 leading-relaxed">Every bid placed in the final seconds immediately resets the countdown timer back to the room's custom bid clock (e.g. 20s). This gives other managers time to react and place counterbids.</p>
                    </div>
                  </div>
                </div>
              }

              @if (rulesTab() === 'limits') {
                <div class="space-y-5 animate-fade-in">
                  <h3 class="text-lg font-black text-white flex items-center gap-2 border-b border-slate-800 pb-2">🚫 Squad Building Constraints</h3>
                  <p>To ensure a balanced competition, all franchises are locked into these squad constraints:</p>

                  <div class="grid gap-4 sm:grid-cols-3 text-center">
                    <div class="bg-slate-950/40 border border-slate-850 p-4 rounded-2xl">
                      <div class="text-2xl font-black text-indigo-400">18 - 25</div>
                      <div class="text-xs font-bold text-slate-200 mt-1">Squad Members</div>
                      <p class="text-[10px] text-slate-500 mt-1">Minimum of 18 players and maximum of 25 players per squad.</p>
                    </div>
                    <div class="bg-slate-950/40 border border-slate-850 p-4 rounded-2xl">
                      <div class="text-2xl font-black text-indigo-400">Max 8</div>
                      <div class="text-xs font-bold text-slate-200 mt-1">Overseas Quota</div>
                      <p class="text-[10px] text-slate-500 mt-1">No franchise may purchase more than 8 overseas players.</p>
                    </div>
                    <div class="bg-slate-950/40 border border-slate-850 p-4 rounded-2xl">
                      <div class="text-2xl font-black text-indigo-400">Purse Cap</div>
                      <div class="text-xs font-bold text-slate-200 mt-1">Wallet Restrictions</div>
                      <p class="text-[10px] text-slate-500 mt-1">You cannot bid higher than your remaining team wallet budget.</p>
                    </div>
                  </div>

                  <div class="bg-red-950/20 border border-red-500/20 p-4 rounded-2xl text-xs flex items-start gap-3">
                    <span class="text-red-400 text-lg">⚠️</span>
                    <div>
                      <h4 class="font-bold text-white">Rule Enforcements</h4>
                      <p class="text-slate-400 leading-relaxed mt-1">The system will automatically disable your place-bid button if bidding would violate the overseas quota (e.g. buying your 9th overseas player), exceed your remaining budget, or if your squad capacity is full.</p>
                    </div>
                  </div>
                </div>
              }

              @if (rulesTab() === 'rtm') {
                <div class="space-y-5 animate-fade-in">
                  <h3 class="text-lg font-black text-white flex items-center gap-2 border-b border-slate-800 pb-2">
                    ⚡ Right to Match (RTM) Rules & Workflow
                  </h3>
                  <p>RTM allows franchises to re-claim former players who played for them in previous seasons by matching the winning auction bid.</p>

                  <div class="grid gap-4 sm:grid-cols-3 text-center">
                    <div class="bg-slate-950/40 border border-amber-500/30 p-4 rounded-2xl">
                      <div class="text-2xl font-black text-amber-400">5 Cards</div>
                      <div class="text-xs font-bold text-slate-200 mt-1">Total RTM Limit</div>
                      <p class="text-[10px] text-slate-500 mt-1">Each franchise is allocated 5 RTM cards for the draft.</p>
                    </div>
                    <div class="bg-slate-950/40 border border-amber-500/30 p-4 rounded-2xl">
                      <div class="text-2xl font-black text-amber-400">Max 2</div>
                      <div class="text-xs font-bold text-slate-200 mt-1">Uncapped Indian Sub-limit</div>
                      <p class="text-[10px] text-slate-500 mt-1">Maximum 2 out of 5 RTM cards can be used on uncapped Indian players.</p>
                    </div>
                    <div class="bg-slate-950/40 border border-amber-500/30 p-4 rounded-2xl">
                      <div class="text-2xl font-black text-amber-400">Eligibility</div>
                      <div class="text-xs font-bold text-slate-200 mt-1">Previous Franchise</div>
                      <p class="text-[10px] text-slate-500 mt-1">Only available if the player previously belonged to your team.</p>
                    </div>
                  </div>

                  <div class="bg-slate-950/50 border border-slate-850 p-5 rounded-2xl space-y-4">
                    <h4 class="font-extrabold text-white text-xs uppercase tracking-wider text-amber-400">Step-by-Step Practical Example Flow</h4>

                    <div class="space-y-4 text-xs">
                      <div class="flex items-start gap-3">
                        <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-300 font-mono font-bold text-[11px]">1</span>
                        <div>
                          <strong class="text-slate-200">RTM Declaration (Claim Phase)</strong>
                          <p class="text-slate-400 mt-0.5">When <strong>Player A</strong> (who played for Franchise A) enters the block, Franchise A clicks the floating <strong>EXERCISE RTM</strong> button. Natural bidding continues as normal.</p>
                        </div>
                      </div>

                      <div class="flex items-start gap-3">
                        <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-300 font-mono font-bold text-[11px]">2</span>
                        <div>
                          <strong class="text-slate-200">Natural Bidding Closes</strong>
                          <p class="text-slate-400 mt-0.5">Other managers bid. <strong>Franchise B</strong> holds the highest bid at <strong>₹10.00 Cr</strong> when the clock runs out.</p>
                        </div>
                      </div>

                      <div class="flex items-start gap-3">
                        <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-300 font-mono font-bold text-[11px]">3</span>
                        <div>
                          <strong class="text-slate-200">Counter-Offer Phase (10 Seconds)</strong>
                          <p class="text-slate-400 mt-0.5">Instead of Franchise B winning immediately, Franchise B gets a 10s window to raise their bid with a final counter-offer (e.g. <strong>₹14.00 Cr</strong>).</p>
                        </div>
                      </div>

                      <div class="flex items-start gap-3">
                        <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-300 font-mono font-bold text-[11px]">4</span>
                        <div>
                          <strong class="text-slate-200">RTM Match Decision Phase (10 Seconds)</strong>
                          <p class="text-slate-400 mt-0.5">Franchise A gets a 10s decision window to choose:</p>
                          <ul class="list-disc pl-4 mt-1.5 space-y-1 text-[11px] text-slate-300">
                            <li><strong class="text-emerald-400">MATCH (₹14.00 Cr):</strong> Franchise A matches the price, secures Player A for ₹14.00 Cr, and consumes 1 RTM card.</li>
                            <li><strong class="text-rose-400">DECLINE:</strong> Franchise A declines. Franchise B wins Player A for ₹14.00 Cr, and Franchise A keeps their RTM card!</li>
                          </ul>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div class="bg-amber-950/20 border border-amber-500/20 p-4 rounded-2xl text-xs flex items-start gap-3">
                    <span class="text-amber-400 text-lg">💡</span>
                    <div>
                      <h4 class="font-bold text-white">Unbid Players Rule</h4>
                      <p class="text-slate-400 leading-relaxed mt-1">If Player A receives <strong>0 bids</strong> during natural bidding, RTM cannot be exercised (there is no bid to match). The RTM claim is voided with 0 cards deducted, and Player A is marked <strong>UNSOLD</strong>.</p>
                    </div>
                  </div>
                </div>
              }

              @if (rulesTab() === 'accelerate') {
                <div class="space-y-5 animate-fade-in">
                  <h3 class="text-lg font-black text-white flex items-center gap-2 border-b border-slate-800 pb-2">⚡ Accelerated Draft Mode</h3>
                  <p>Drafting 630 players can take hours. Accelerated mode allows skipping unwanted players to wrap up the draft quickly once all managers have secured their squad core:</p>

                  <div class="bg-slate-950/40 border border-slate-850 p-5 rounded-2xl space-y-4">
                    <h4 class="font-extrabold text-white text-xs uppercase tracking-wider text-indigo-400">The Accelerated Flow</h4>
                    
                    <div class="space-y-3.5 text-xs">
                      <div class="flex items-start gap-3">
                        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-300 font-mono font-bold text-[10px]">1</span>
                        <div>
                          <strong class="text-slate-200">The 18-Player Minimum Threshold</strong>
                          <p class="text-slate-400 mt-0.5">The Host can start accelerated mode once <strong>at least one manager in the room has bought at least 18 players</strong>. This allows accelerating the auction early.</p>
                        </div>
                      </div>
                      
                      <div class="flex items-start gap-3">
                        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-300 font-mono font-bold text-[10px]">2</span>
                        <div>
                          <strong class="text-slate-200">Pausing & Selection</strong>
                          <p class="text-slate-400 mt-0.5">The active bidding finishes first, then the draft pauses. Every manager gets a list of all remaining unbidden & unsold players to tick the targets they still want, then clicks <strong>Submit</strong>.</p>
                        </div>
                      </div>

                      <div class="flex items-start gap-3">
                        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-300 font-mono font-bold text-[10px]">3</span>
                        <div>
                          <strong class="text-slate-200">Compiling the Shortlist</strong>
                          <p class="text-slate-400 mt-0.5">The Host clicks <strong>Finish & Start</strong>. The system merges and dedupes all submitted lists. All unselected players are discarded, and the draft resumes containing <strong>only the chosen shortlist</strong>.</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              }

              @if (rulesTab() === 'analysis') {
                <div class="space-y-5 animate-fade-in">
                  <h3 class="text-lg font-black text-white flex items-center gap-2 border-b border-slate-800 pb-2"><i class="pi pi-microchip-ai"></i> AI Draft Analysis</h3>
                  <p>Once the auction has concluded, managers can review their squad configurations with AI-powered draft analysis:</p>

                  <div class="bg-slate-950/40 border border-slate-850 p-5 rounded-2xl space-y-4">
                    <h4 class="font-extrabold text-white text-xs uppercase tracking-wider text-indigo-400">How AI Analysis Works</h4>
                    
                    <div class="space-y-3.5 text-xs">
                      <div class="flex items-start gap-3">
                        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-300 font-mono font-bold text-[10px]">1</span>
                        <div>
                          <strong class="text-slate-200">Host Triggers Generation</strong>
                          <p class="text-slate-400 mt-0.5">Only the Space Host can initiate the analysis. Once the draft is concluded, the host clicks the <strong>AI Analysis</strong> button in the team results section.</p>
                        </div>
                      </div>
                      
                      <div class="flex items-start gap-3">
                        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-300 font-mono font-bold text-[10px]">2</span>
                        <div>
                          <strong class="text-slate-200">Shared with All Participants</strong>
                          <p class="text-slate-400 mt-0.5">The analysis is fully synchronized in real-time. Once the host generates it, the team insights, strength grades, and player recommendations are instantly displayed to <strong>all participants</strong> in the room.</p>
                        </div>
                      </div>

                      <div class="flex items-start gap-3">
                        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-indigo-300 font-mono font-bold text-[10px]">3</span>
                        <div>
                          <strong class="text-slate-200">Export as PDF</strong>
                          <p class="text-slate-400 mt-0.5">Every manager can view their own customized squad breakdown sheet and click <strong>Export PDF</strong> to download a beautifully formatted, shareable squad card of their squad.</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              }
            </div>
          </div>
          
          <!-- Modal Footer -->
          <div class="shrink-0 border-t border-slate-800 bg-slate-900/90 px-6 py-4 flex justify-end">
            <button type="button" (click)="isOpen.set(false)" class="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2.5 text-xs font-bold text-white transition duration-200 active:scale-[.97]">
              Close Guide
            </button>
          </div>
        </div>
      </div>
    }
  `
})
export class RulesBoardComponent {
  isOpen = model<boolean>(false);
  protected readonly rulesTab = signal<'setup' | 'bidding' | 'limits' | 'rtm' | 'accelerate' | 'analysis'>('setup');
}
