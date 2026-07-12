import { Component, input } from '@angular/core';
import { TeamReport } from '../../models/analysis.model';

/**
 * Renders a single team's AI scouting report. Reused in two places:
 *  - inline inside the post-auction accordion (captured by PDF export)
 *  - inside the "AI Analysis" preview modal (not exported)
 */
@Component({
  selector: 'app-ai-scout-report',
  template: `
    @let r = report();
    <div class="rounded-xl border border-indigo-500/25 bg-indigo-950/15 p-5 space-y-5">
      <div class="flex items-center justify-between gap-3">
        <div class="flex items-center gap-2">
          <i class="pi pi-microchip-ai text-base" aria-hidden="true"></i>
          <h4 class="text-xs font-black uppercase tracking-widest text-indigo-300">AI Scout Report</h4>
        </div>
        <span class="text-lg font-black px-3 py-1 rounded-lg bg-gradient-to-br from-indigo-500 to-fuchsia-600 text-white shadow">{{ r.overallGrade }}</span>
      </div>
      <p class="text-xs text-slate-400 italic -mt-3">{{ r.gradeReason }}</p>

      <!-- Budget efficiency -->
      <div class="rounded-lg bg-slate-950/40 border border-slate-800/50 p-4">
        <div class="flex items-center justify-between mb-2">
          <span class="text-[10px] font-black uppercase tracking-widest text-slate-400">Budget Efficiency</span>
          <span class="text-xs font-mono font-black text-indigo-300">{{ r.budgetAnalysis.rating }}/10</span>
        </div>
        <div class="h-1.5 rounded-full bg-slate-800 overflow-hidden mb-2">
          <div class="h-full rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500" [style.width.%]="r.budgetAnalysis.rating * 10"></div>
        </div>
        <p class="text-xs text-slate-300 leading-snug">{{ r.budgetAnalysis.verdict }}</p>
        <p class="text-[11px] text-slate-500 mt-1 leading-snug">{{ r.budgetAnalysis.moneyLeftUnused }}</p>
      </div>

      <!-- Best / Worst buys -->
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <h5 class="text-[10px] font-black uppercase tracking-widest text-emerald-400 mb-2">✅ Best Buys</h5>
          <ul class="space-y-1.5">
            @for (b of r.bestBuys; track b.player) {
              <li class="text-xs text-slate-300 leading-snug"><span class="font-bold text-white">{{ b.player }}</span> — {{ b.reason }}</li>
            } @empty { <li class="text-xs text-slate-500 italic">None flagged.</li> }
          </ul>
        </div>
        <div>
          <h5 class="text-[10px] font-black uppercase tracking-widest text-rose-400 mb-2">⚠️ Worst Buys</h5>
          <ul class="space-y-1.5">
            @for (b of r.worstBuys; track b.player) {
              <li class="text-xs text-slate-300 leading-snug"><span class="font-bold text-white">{{ b.player }}</span> — {{ b.reason }}</li>
            } @empty { <li class="text-xs text-slate-500 italic">None flagged.</li> }
          </ul>
        </div>
      </div>

      <!-- Batting order -->
      <div>
        <h5 class="text-[10px] font-black uppercase tracking-widest text-amber-400 mb-3">🏏 Batting Order</h5>
        <div class="space-y-3">
          @for (row of [
            { label: 'Top Order', u: r.batting.topOrder },
            { label: 'Middle Order', u: r.batting.middleOrder },
            { label: 'Lower Order', u: r.batting.lowerOrder }
          ]; track row.label) {
            <div class="rounded-lg bg-slate-950/40 border border-slate-800/50 p-3">
              <div class="flex items-center justify-between mb-1.5">
                <span class="text-xs font-bold text-slate-200">{{ row.label }}</span>
                <span class="text-[11px] font-mono font-black text-amber-300">{{ row.u.rating }}/10</span>
              </div>
              <div class="h-1.5 rounded-full bg-slate-800 overflow-hidden mb-2">
                <div class="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-500" [style.width.%]="row.u.rating * 10"></div>
              </div>
              <p class="text-[11px] text-emerald-300/90 leading-snug"><span class="font-semibold">Strength:</span> {{ row.u.strength }}</p>
              <p class="text-[11px] text-rose-300/90 leading-snug mt-0.5"><span class="font-semibold">Weakness:</span> {{ row.u.weakness }}</p>
              @if (row.u.keyPlayers?.length) {
                <div class="flex flex-wrap gap-1 mt-2">
                  @for (kp of row.u.keyPlayers; track kp) {
                    <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{{ kp }}</span>
                  }
                </div>
              }
            </div>
          }
        </div>
      </div>

      <!-- Bowling attack -->
      <div>
        <h5 class="text-[10px] font-black uppercase tracking-widest text-sky-400 mb-3">🥎 Bowling Attack</h5>
        <div class="space-y-3">
          @for (row of [
            { label: 'Pace', u: r.bowling.pace },
            { label: 'Spin', u: r.bowling.spin },
            { label: 'Death Overs', u: r.bowling.death }
          ]; track row.label) {
            <div class="rounded-lg bg-slate-950/40 border border-slate-800/50 p-3">
              <div class="flex items-center justify-between mb-1.5">
                <span class="text-xs font-bold text-slate-200">{{ row.label }}</span>
                <span class="text-[11px] font-mono font-black text-sky-300">{{ row.u.rating }}/10</span>
              </div>
              <div class="h-1.5 rounded-full bg-slate-800 overflow-hidden mb-2">
                <div class="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-500" [style.width.%]="row.u.rating * 10"></div>
              </div>
              <p class="text-[11px] text-emerald-300/90 leading-snug"><span class="font-semibold">Strength:</span> {{ row.u.strength }}</p>
              <p class="text-[11px] text-rose-300/90 leading-snug mt-0.5"><span class="font-semibold">Weakness:</span> {{ row.u.weakness }}</p>
              @if (row.u.keyPlayers?.length) {
                <div class="flex flex-wrap gap-1 mt-2">
                  @for (kp of row.u.keyPlayers; track kp) {
                    <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{{ kp }}</span>
                  }
                </div>
              }
            </div>
          }
        </div>
      </div>

      <!-- Home ground fit -->
      <div class="rounded-lg bg-slate-950/40 border border-slate-800/50 p-4">
        <h5 class="text-[10px] font-black uppercase tracking-widest text-teal-400 mb-1.5 flex items-center gap-1"><img src="assets/images/logos/upcoming-pool-icon.svg" alt="" class="h-3.5 w-3.5" aria-hidden="true" /> Home Ground Fit</h5>
        <p class="text-xs font-bold text-white">{{ r.groundFit.homeGround }}</p>
        <p class="text-[11px] text-slate-400 mt-1 leading-snug">{{ r.groundFit.characteristics }}</p>
        <p class="text-[11px] text-slate-300 mt-1.5 leading-snug">{{ r.groundFit.suitability }}</p>
      </div>

      <!-- X-factor -->
      <div class="rounded-lg border border-fuchsia-500/25 bg-fuchsia-950/20 p-4">
        <h5 class="text-[10px] font-black uppercase tracking-widest text-fuchsia-300 mb-1.5">⭐ X-Factor</h5>
        <p class="text-xs text-slate-200 leading-snug">{{ r.xFactor }}</p>
      </div>

      <!-- Winning / Risk factors -->
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <h5 class="text-[10px] font-black uppercase tracking-widest text-emerald-400 mb-2">📈 Winning Factors</h5>
          <ul class="space-y-1">
            @for (w of r.winningFactors; track w) {
              <li class="text-xs text-slate-300 leading-snug flex gap-1.5"><span class="text-emerald-400 shrink-0">▸</span><span>{{ w }}</span></li>
            }
          </ul>
        </div>
        <div>
          <h5 class="text-[10px] font-black uppercase tracking-widest text-rose-400 mb-2">📉 Risk Factors</h5>
          <ul class="space-y-1">
            @for (rk of r.riskFactors; track rk) {
              <li class="text-xs text-slate-300 leading-snug flex gap-1.5"><span class="text-rose-400 shrink-0">▸</span><span>{{ rk }}</span></li>
            }
          </ul>
        </div>
      </div>

      <!-- Predicted best XI -->
      <div>
        <h5 class="text-[10px] font-black uppercase tracking-widest text-indigo-300 mb-2">🎯 Predicted Best XI</h5>
        <div class="flex flex-wrap gap-1.5">
          @for (pl of r.predictedXI; track $index) {
            <span class="text-[11px] px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200">
              <span class="text-indigo-400 font-mono mr-1">{{ $index + 1 }}</span>{{ pl }}
            </span>
          }
        </div>
      </div>
    </div>
  `,
})
export class AiScoutReport {
  readonly report = input.required<TeamReport>();
}
