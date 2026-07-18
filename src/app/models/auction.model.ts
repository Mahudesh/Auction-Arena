import { Timestamp } from '@angular/fire/firestore';

export interface IPLTeam {
  id: string;
  name: string;
  short: string;
  logo: string;
  logoUrl?: string; // Local assets logo path
  color: string;
  bgHex?: string;
}

export const IPL_TEAMS: IPLTeam[] = [
  { id: 'CSK', name: 'Chennai Super Kings', short: 'CSK', logo: '🦁', logoUrl: 'assets/images/logos/csk.svg', color: 'from-yellow-400 to-yellow-600', bgHex: '#fdb813' },
  { id: 'MI', name: 'Mumbai Indians', short: 'MI', logo: '🌪️', logoUrl: 'assets/images/logos/mi.svg', color: 'from-blue-600 to-sky-400', bgHex: '#004f91' },
  { id: 'RCB', name: 'Royal Challengers Bengaluru', short: 'RCB', logo: '👹', logoUrl: 'assets/images/logos/rcb.png', color: 'from-red-600 to-slate-900', bgHex: '#2b2a29' },
  { id: 'KKR', name: 'Kolkata Knight Riders', short: 'KKR', logo: '🍇', logoUrl: 'assets/images/logos/kkr.svg', color: 'from-purple-600 to-yellow-500', bgHex: '#3a225d' },
  { id: 'RR', name: 'Rajasthan Royals', short: 'RR', logo: '👑', logoUrl: 'assets/images/logos/rr.png', color: 'from-pink-500 to-blue-700', bgHex: '#254aa5' },
  { id: 'GT', name: 'Gujarat Titans', short: 'GT', logo: '⚡', logoUrl: 'assets/images/logos/gt.svg', color: 'from-slate-800 to-cyan-500', bgHex: '#0b2447' },
  { id: 'LSG', name: 'Lucknow Super Giants', short: 'LSG', logo: '🦅', logoUrl: 'assets/images/logos/lsg.png', color: 'from-sky-300 to-blue-500', bgHex: '#0057a3' },
  { id: 'DC', name: 'Delhi Capitals', short: 'DC', logo: '🐅', logoUrl: 'assets/images/logos/dc.svg', color: 'from-blue-700 to-red-600', bgHex: '#002c77' },
  { id: 'PBKS', name: 'Punjab Kings', short: 'PBKS', logo: '🦁', logoUrl: 'assets/images/logos/pbks.svg', color: 'from-red-500 to-yellow-500', bgHex: '#d71920' },
  { id: 'SRH', name: 'Sunrisers Hyderabad', short: 'SRH', logo: '🦅', logoUrl: 'assets/images/logos/srh.png', color: 'from-orange-500 to-yellow-500', bgHex: '#f26522' }
];

export interface AuctionPlayer {
  id: string; // e.g. "virat_kohli"
  name: string;
  role: 'Batsman' | 'Wicketkeeper' | 'All-Rounder' | 'Bowler';
  nationality: string; // e.g. "India", "Australia"
  basePrice: number; // in Lakhs, e.g. 200 (for 2 Cr)
  photoUrl: string;
  status: 'UNBIDDEN' | 'UNSOLD' | 'SOLD' | 'IN_PROGRESS';
  soldPrice: number;
  soldTo: string | null; // Participant user UID
  soldToName: string | null; // Participant display name
  soldToTeamId?: string | null;
  soldToTeamName?: string | null;
  set?: string;
  setName?: string;
  cappedStatus?: string;
}

export interface AuctionParticipant {
  uid: string;
  displayName: string;
  photoURL: string | null;
  budget: number; // in Lakhs, e.g. 12000 (representing 120.00 Cr)
  teamId?: string | null;
  teamName?: string | null;
}

/**
 * A single participant's "Accelerate Set" selection, stored transiently in the
 * Realtime Database at `spaces/{spaceId}/acceleratePicks/{uid}` (one node per
 * user, keyed by UID so writes never collide). Deleted once the host finishes
 * or cancels accelerate.
 */
export interface AcceleratePick {
  uid: string;
  displayName: string;
  playerIds: string[];
  count: number;
}

export interface BidLog {
  id: string;
  playerId: string;
  playerName: string;
  bidderId: string;
  bidderName: string;
  bidderTeamId?: string | null;
  amount: number; // in Lakhs
  timestamp: Timestamp | null;
  isSold?: boolean;
  isUnsold?: boolean;
}

export interface ChatMessage {
  id?: string;
  senderId: string;
  senderName: string;
  photoURL?: string | null;
  teamId?: string | null;
  message: string;
  timestamp?: number;
  reactions?: Record<string, Record<string, boolean>>; // emoji -> uid -> true
}
