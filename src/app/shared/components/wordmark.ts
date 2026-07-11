import { Component, input } from '@angular/core';

/** Inline "AUCTION — ARENA" wordmark (gold gradient + glow filters baked into the SVG itself). */
@Component({
  selector: 'app-wordmark',
  standalone: true,
  template: `
    <svg viewBox="0 0 200 60" [class]="svgClass()" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="auctionGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#FFE566" />
          <stop offset="25%" stop-color="#FFFFFF" />
          <stop offset="50%" stop-color="#FFE566" />
          <stop offset="75%" stop-color="#C9902A" />
          <stop offset="100%" stop-color="#FFE566" />
        </linearGradient>
        <filter id="goldGlow">
          <feGaussianBlur stdDeviation="2.5" result="blur" />
          <feComposite in="SourceGraphic" in2="blur" operator="over" />
        </filter>
        <filter id="textGlow">
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <text x="0" y="36" font-family="'Bebas Neue', 'Barlow Condensed', sans-serif" font-size="38" letter-spacing="3" fill="url(#auctionGrad)" filter="url(#textGlow)">AUCTION</text>
      <text x="38" y="50" font-family="'Barlow Condensed', sans-serif" font-size="12" font-style="italic" font-weight="500" letter-spacing="5" fill="rgba(255,255,255,0.5)">— ARENA</text>
      <line x1="0" y1="55" x2="160" y2="55" stroke="#C9902A" stroke-width="1.5" stroke-linecap="round" />
      <line x1="0" y1="58" x2="90" y2="58" stroke="#C9902A" stroke-width="0.5" stroke-linecap="round" opacity="0.4" />
    </svg>
  `,
})
export class WordmarkComponent {
  readonly svgClass = input<string>('h-8 w-auto');
}
