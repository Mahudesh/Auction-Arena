import { Timestamp } from '@angular/fire/firestore';

export interface IPLTeam {
  id: string;
  name: string;
  short: string;
  logo: string;
  color: string;
  bgHex?: string;
}

export const IPL_TEAMS: IPLTeam[] = [
  { id: 'CSK', name: 'Chennai Super Kings', short: 'CSK', logo: '🦁', color: 'from-yellow-400 to-yellow-600', bgHex: '#fdb813' },
  { id: 'MI', name: 'Mumbai Indians', short: 'MI', logo: '🌪️', color: 'from-blue-600 to-sky-400', bgHex: '#004f91' },
  { id: 'RCB', name: 'Royal Challengers Bengaluru', short: 'RCB', logo: '👹', color: 'from-red-600 to-slate-900', bgHex: '#2b2a29' },
  { id: 'KKR', name: 'Kolkata Knight Riders', short: 'KKR', logo: '🍇', color: 'from-purple-600 to-yellow-500', bgHex: '#3a225d' },
  { id: 'RR', name: 'Rajasthan Royals', short: 'RR', logo: '👑', color: 'from-pink-500 to-blue-700', bgHex: '#254aa5' },
  { id: 'GT', name: 'Gujarat Titans', short: 'GT', logo: '⚡', color: 'from-slate-800 to-cyan-500', bgHex: '#0b2447' },
  { id: 'LSG', name: 'Lucknow Super Giants', short: 'LSG', logo: '🦅', color: 'from-sky-300 to-blue-500', bgHex: '#0057a3' },
  { id: 'DC', name: 'Delhi Capitals', short: 'DC', logo: '🐅', color: 'from-blue-700 to-red-600', bgHex: '#002c77' },
  { id: 'PBKS', name: 'Punjab Kings', short: 'PBKS', logo: '🦁', color: 'from-red-500 to-yellow-500', bgHex: '#d71920' },
  { id: 'SRH', name: 'Sunrisers Hyderabad', short: 'SRH', logo: '🦅', color: 'from-orange-500 to-yellow-500', bgHex: '#f26522' }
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
}

export interface AuctionParticipant {
  uid: string;
  displayName: string;
  photoURL: string | null;
  budget: number; // in Lakhs, e.g. 12000 (representing 120.00 Cr)
  teamId?: string | null;
  teamName?: string | null;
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
