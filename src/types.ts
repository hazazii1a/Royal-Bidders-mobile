export interface CardData {
  id: string;
  rank: 'A' | 'K' | 'Q' | 'J' | '10' | '9' | '8' | '7';
  value: 10 | 9 | 8 | 7 | 6 | 5 | 4 | 3;
}

export type PlayerStatus = 'Waiting' | 'Ready' | 'Bidding' | 'Bid' | 'Folded' | 'Offer Maker' | 'Deciding' | 'Winner' | 'Lost' | 'Accepted' | 'Rejected' | 'Left' | 'RequestingDonation' | 'Donating' | 'Spectating' | 'Tie';


export interface AcceptedOffer {
    amount: number;
    isSecondOffer: boolean;
}


export interface Offer {
    amount: number;
    isGiveNothing?: boolean;
}

export interface Player {
  id: string;
  name: string;
  avatar: string;
  balance: number;
  hand: CardData[];
  status: PlayerStatus;
  currentBid: number;
  playerTag?: string;
  hasActedThisRound?: boolean;
  isAllIn?: boolean;
  emoji?: string;
  emojiTimestamp?: number;
  isMuted?: boolean;
  isSpeaking?: boolean;
  acceptedOffer?: AcceptedOffer;
}

export interface Room {
  id: string;
  name: string;
  players: Player[];
  playerOrder?: string[];
  maxPlayers: number;
  totalRounds: number;
  currentRound: number;
  status: 'Waiting' | 'Playing' | 'Finished';
  subStatus?: 'Bidding' | 'Offering' | 'Responding' | 'Showdown' | 'ShowdownResult' | 'RoundEnd' | 'SpinningWheel' | 'Donation';
  creatorId: string;
  pot: number;
  currentPlayerIndex: number;
  visibility: 'public' | 'private';
  isPersistent?: boolean;
  finishedAt?: number | null;
  lastAggressorId?: string | null;
  offer?: Offer;
  hasRejection?: boolean;
  hasSecondRejection?: boolean;
  showdownResult?: {
    winnerName: string;
    winningHand: string;
    winnerId: string;
  };
  showdownParticipants?: string[];
  prizeWheel?: {
    spinning: boolean;
    prize: number;
    winnerId: string;
  };
  donationRequest?: {
    recipientId: string;
    potentialDonors: string[];
    currentDonorIndex: number;
    status: 'pending' | 'accepted' | 'declined';
    donorId?: string;
  };
}

export interface Invitation {
  roomId: string;
  roomName: string;
  inviterId: string;
  inviterName: string;
  inviterAvatar: string;
}

export interface RTCMessage {
    type: 'offer' | 'answer' | 'candidate';
    from: string;
    to: string;
    data: any;
}