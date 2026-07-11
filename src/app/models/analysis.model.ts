import { Timestamp } from '@angular/fire/firestore';

/**
 * Shape of a document in the `analyses` collection (doc id = the space id).
 *
 * Written by the AI Worker: it stores the full report as a single stringified
 * JSON field (`resultJson`) to avoid Firestore's verbose typed-value conversion
 * for deeply nested objects. The client parses `resultJson` into `AnalysisResult`.
 */
export interface AnalysisDoc {
  status: 'pending' | 'done' | 'error';
  /** The full report as a JSON string — parse with JSON.parse into AnalysisResult. */
  resultJson?: string;
  /** uid of the host who triggered generation. */
  requestedBy?: string;
  /** Error message when status === 'error'. */
  error?: string;
  updatedAt?: Timestamp | null;
}

// --- The parsed report (JSON.parse of resultJson) -------------------------

/** A 1-10 rating with prose and (usually) the players that define it. */
export interface RatedUnit {
  rating: number;
  strength: string;
  weakness: string;
  keyPlayers?: string[];
}

export interface NamedReason {
  player: string;
  reason: string;
}

export interface Highlight {
  player: string;
  teamId: string;
  reason: string;
}

export interface BudgetAnalysis {
  rating: number;
  verdict: string;
  moneyLeftUnused: string;
}

export interface TeamReport {
  teamId: string;
  teamName: string;
  managerName: string;
  overallGrade: string;
  gradeReason: string;
  budgetAnalysis: BudgetAnalysis;
  bestBuys: NamedReason[];
  worstBuys: NamedReason[];
  batting: {
    topOrder: RatedUnit;
    middleOrder: RatedUnit;
    lowerOrder: RatedUnit;
  };
  bowling: {
    pace: RatedUnit;
    spin: RatedUnit;
    death: RatedUnit;
  };
  groundFit: {
    homeGround: string;
    characteristics: string;
    suitability: string;
  };
  xFactor: string;
  winningFactors: string[];
  riskFactors: string[];
  predictedXI: string[];
}

export interface AnalysisResult {
  auctionOverview: {
    verdict: string;
    stealOfAuction: Highlight;
    mostOverpaid: Highlight;
    funRoast?: string;
  };
  teams: TeamReport[];
}

// --- The payload the client POSTs to the Worker ---------------------------

export interface AnalysisPlayerInput {
  name: string;
  role: string;
  nationality: string;
  /** Sold price in Lakhs. */
  price: number;
  /** Base price in Lakhs (value grounding for the model). */
  basePrice: number;
}

export interface AnalysisTeamInput {
  teamId: string;
  teamName: string;
  managerName: string;
  /** Lakhs. */
  purseSpent: number;
  /** Lakhs. */
  purseLeft: number;
  squad: AnalysisPlayerInput[];
}

export interface AnalysisRequest {
  spaceId: string;
  spaceName: string;
  /** Lakhs. */
  maxBudget: number;
  teams: AnalysisTeamInput[];
}
