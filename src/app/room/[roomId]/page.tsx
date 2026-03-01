'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { Player, CardData, Room, PlayerStatus, Invitation } from '@/types';
import Link from 'next/link';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from '@/components/ui/dialog';
import { GameIcon } from '@/components/game-icon';
import { Crown, Gavel, Shield, XCircle, Sparkles, DoorOpen, Copy, Loader2, Users, Percent, Gift, Eye, ThumbsUp, ThumbsDown, HeartHandshake, UserPlus, Send, Smile, Mic, MicOff, VolumeX, Volume2, AudioLines } from 'lucide-react';
import { useToast } from "@/hooks/use-toast";
// AI suggestion removed
import { db } from '@/lib/firebase';
import { doc, onSnapshot, updateDoc, getDoc, collection, query, where, getDocs, arrayUnion, deleteDoc, addDoc, runTransaction } from 'firebase/firestore';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';
import PrizeWheel from './prize-wheel';
import { Separator } from '@/components/ui/separator';
import { useLocalization } from '@/hooks/useLocalization';
import { useSound } from '@/hooks/useSound';
import Confetti from 'react-confetti';
import { useWebRTC } from '@/hooks/useWebRTC';
import InviteFriendsDialog from '@/components/InviteFriendsDialog';


const AnimatedEmoji = ({ emoji, timestamp, size = 'lg', onHide }: { emoji?: string; timestamp?: number; size?: 'sm' | 'lg', onHide?: () => void }) => {
    const [visible, setVisible] = useState(false);
    const timeoutRef = useRef<NodeJS.Timeout | null>(null);

    useEffect(() => {
        if (emoji && timestamp) {
            setVisible(true);
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            timeoutRef.current = setTimeout(() => {
                setVisible(false);
                if (onHide) onHide();
            }, 3000);
        } else {
            setVisible(false);
        }
        return () => {
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
        };
    }, [emoji, timestamp, onHide]);

    if (!visible) return null;

    const sizeClasses = size === 'lg' ? 'text-6xl p-6' : 'text-3xl p-3';
    const wrapperSize = size === 'lg' ? 'h-20 w-20' : 'h-12 w-12';

    return (
        <motion.div
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.5 }}
            transition={{ duration: 0.3 }}
            className={cn(
                'absolute inset-0 z-20 flex items-center justify-center rounded-full bg-black/50 backdrop-blur-sm',
                wrapperSize
            )}
        >
            <span className={sizeClasses}>{emoji}</span>
        </motion.div>
    );
};


// Game Logic
const dealCards = (players: Player[]): Player[] => {
    let ranks: Array<CardData['rank']>;
    const activePlayerCount = players.filter(p => p.status !== 'Left' && p.status !== 'Spectating').length;

    if (activePlayerCount <= 4) {
        ranks = ['A', '10', 'K', 'Q'];
    } else if (activePlayerCount === 5) {
        ranks = ['A', '10', 'K', 'Q', 'J'];
    } else if (activePlayerCount === 6) {
        ranks = ['A', '10', 'K', 'Q', 'J', '9'];
    } else if (activePlayerCount === 7) {
        ranks = ['A', '10', 'K', 'Q', 'J', '9', '8'];
    } else { // 8 or more players
        ranks = ['A', '10', 'K', 'Q', 'J', '9', '8', '7'];
    }

    const values: { [key in CardData['rank']]: CardData['value'] } = {
        'A': 10, 'K': 8, 'Q': 7, 'J': 6, '10': 9, '9': 5, '8': 4, '7': 3
    };

    let deck: CardData[] = [];
    ranks.forEach(rank => {
        for (let i = 1; i <= 4; i++) { // 4 cards of each rank
            deck.push({
                id: `${rank}-${i}`,
                rank: rank,
                value: values[rank]
            });
        }
    });

    // Shuffle deck (Fisher-Yates)
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    const updatedPlayers = players.map(player => {
        if (player.status === 'Left' || player.status === 'Spectating') {
            return player;
        }
        const newPlayer: Player = {
            ...player,
            hand: deck.splice(0, 4),
            status: 'Bidding' as PlayerStatus,
            currentBid: 0,
        };
        return newPlayer;
    });

    return updatedPlayers;
};

const calculateHandStrength = (hand: CardData[]): { type: number; ranks: number[] } => {
    if (!hand || hand.length === 0) return { type: 0, ranks: [] };
    
    const counts: { [key: string]: number } = {};
    hand.forEach(card => {
        counts[card.rank] = (counts[card.rank] || 0) + 1;
    });

    const cardValuesByRank: { [key: string]: number } = {};
    hand.forEach(card => { cardValuesByRank[card.rank] = card.value; });

    const values = hand.map(c => c.value);

    const pairs: string[] = [];
    const trips: string[] = [];
    const quads: string[] = [];

    for (const rank in counts) {
        if (counts[rank] === 4) quads.push(rank);
        if (counts[rank] === 3) trips.push(rank);
        if (counts[rank] === 2) pairs.push(rank);
    }

    if (quads.length > 0) {
        const quadRank = cardValuesByRank[quads[0]];
        return { type: 5, ranks: [quadRank] };
    }

    if (trips.length > 0) {
        const tripRank = cardValuesByRank[trips[0]];
        const kicker = values.filter(v => v !== tripRank).sort((a, b) => b - a);
        return { type: 4, ranks: [tripRank, ...kicker] };
    }

    if (pairs.length === 2) {
        const pairRanks = pairs.map(r => cardValuesByRank[r]).sort((a, b) => b - a);
        return { type: 3, ranks: pairRanks };
    }

    if (pairs.length === 1) {
        const pairRank = cardValuesByRank[pairs[0]];
        const kickers = values.filter(v => v !== pairRank).sort((a, b) => b - a);
        return { type: 2, ranks: [pairRank, ...kickers] };
    }

    const sortedValues = values.sort((a, b) => b - a);
    return { type: 1, ranks: sortedValues };
};

const compareHandStrengths = (strengthA: { type: number; ranks: number[] }, strengthB: { type: number; ranks: number[] }): number => {
    if (strengthA.type !== strengthB.type) {
        return strengthA.type - strengthB.type;
    }
    for (let i = 0; i < strengthA.ranks.length; i++) {
        if (strengthA.ranks[i] !== strengthB.ranks[i]) {
            return strengthA.ranks[i] - strengthB.ranks[i];
        }
    }
    return 0; // Hands are identical
};

const getHandStrengthKey = (strength: { type: number; ranks: number[] }): string => {
    switch (strength.type) {
        case 5: return 'room.hand_strength.quads';
        case 4: return 'room.hand_strength.trips';
        case 3: return 'room.hand_strength.two_pair';
        case 2: return 'room.hand_strength.one_pair';
        case 1: return 'room.hand_strength.high_card';
        default: return 'room.hand_strength.no_hand';
    }
};


// Card Preloader Component
const CardPreloader = () => {
    useEffect(() => {
        const cardRanks = ['A', 'K', 'Q', 'J', '10', '9', '8', '7'];
        const preloadPromises = cardRanks.map(rank => {
            return new Promise<void>((resolve) => {
                const img = new Image();
                img.onload = () => resolve();
                img.onerror = () => resolve();
                img.src = `/cards/${rank}.png`;
            });
        });
        
        Promise.all(preloadPromises).then(() => {
            console.log('✅ All card images preloaded successfully');
        }).catch(err => {
            console.error('⚠️ Error preloading cards:', err);
        });
    }, []);
    
    return null;
};

// Components
const CardDisplay = ({ card, isRevealed, isCompact = false, isWinner = false }: { card?: CardData; isRevealed?: boolean, isCompact?: boolean, isWinner?: boolean }) => {
    const { dir } = useLocalization();
    const [imageLoaded, setImageLoaded] = useState(false);

    const sizeClasses = isWinner
        ? (isCompact ? 'w-[4rem] h-[5.5rem] sm:w-20 sm:h-28' : 'w-[5rem] h-[7rem] sm:w-28 sm:h-40')
        : (isCompact ? 'w-[3rem] h-[4.25rem] sm:w-16 sm:h-24' : 'w-[4rem] h-[5.75rem] sm:w-24 sm:h-36');

    const showCardFace = isRevealed === true;

    return (
    <div 
        className={cn(
            `relative rounded-lg shadow-lg [transform-style:preserve-3d] card-flip-container`,
            sizeClasses,
            showCardFace ? '[transform:rotateY(180deg)]' : ''
        )}
        style={{
            transition: 'transform 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
            willChange: 'transform'
        }}
    >
        {/* Card Back - Original Design */}
        <div className="absolute w-full h-full [backface-visibility:hidden] rounded-lg bg-gradient-to-br from-red-600 to-red-900 border-2 border-red-500/50 flex items-center justify-center">
            <GameIcon className={cn(`text-destructive-foreground/80 opacity-50`, isCompact ? 'h-8 w-8' : 'h-12 w-12')}/>
        </div>
        {/* Card Front - With Image */}
        <div className="absolute w-full h-full [backface-visibility:hidden] [transform:rotateY(180deg)] rounded-lg bg-card border-2 border-accent/80 overflow-hidden">
            {card && (
                <>
                    {!imageLoaded && (
                        <div className="absolute inset-0 flex items-center justify-center bg-card">
                            <Loader2 className="w-6 h-6 animate-spin text-accent" />
                        </div>
                    )}
                    <img 
                        src={`/cards/${card.rank}.png`}
                        alt={`Card ${card.rank}`}
                        className={cn(
                            "w-full h-full object-cover transition-opacity duration-200",
                            imageLoaded ? "opacity-100" : "opacity-0"
                        )}
                        onLoad={() => setImageLoaded(true)}
                        loading="eager"
                        decoding="async"
                    />
                </>
            )}
        </div>
    </div>
)};


const OpponentDisplay = ({ player, isCurrent, isRevealed, onMuteToggle, isMutedByLocalUser, isSpeaking }: { player: Player, isCurrent: boolean, isRevealed: boolean, onMuteToggle: () => void, isMutedByLocalUser: boolean, isSpeaking: boolean }) => {
    const { t } = useLocalization();

    const getHandDescription = (strength: { type: number; ranks: number[] }): string => {
        switch (strength.type) {
            case 5: return t('room.hand_strength.quads');
            case 4: return t('room.hand_strength.trips');
            case 3: return t('room.hand_strength.two_pair');
            case 2: return t('room.hand_strength.one_pair');
            case 1: return t('room.hand_strength.high_card');
            default: return t('room.hand_strength.no_hand');
        }
    };

    const getStatusBadge = (status: Player['status']) => {
        const statusKey = status.replace(/ /g, '_').toLowerCase();
        const translatedStatus = t(`room.status.${statusKey.replace('requestingdonation', 'needs_help')}`);
        switch (status) {
          case 'Waiting': return <Badge variant="secondary">{translatedStatus}</Badge>;
          case 'Bidding': return <Badge variant="secondary" className="bg-blue-500/20 text-blue-300 border-blue-500/50">{translatedStatus}</Badge>;
          case 'Bid': return <Badge variant="default" className="bg-yellow-500/20 text-yellow-300 border-yellow-500/50">{translatedStatus}</Badge>;
          case 'Folded': return <Badge variant="destructive">{translatedStatus}</Badge>;
          case 'Offer Maker': return <Badge className="bg-accent text-accent-foreground">{translatedStatus}</Badge>;
          case 'Deciding': return <Badge className="bg-purple-500/20 text-purple-300 border-purple-500/50">{translatedStatus}</Badge>;
          case 'Accepted': return <Badge className="bg-green-500/20 text-green-300 border-green-500/50">{translatedStatus}</Badge>;
          case 'Rejected': return <Badge variant="destructive" className="bg-red-500/20 text-red-300 border-red-500/50">{translatedStatus}</Badge>;
          case 'Winner': return <Badge className="bg-green-500 text-white">{translatedStatus}</Badge>;
          case 'Lost': return <Badge variant="destructive">{translatedStatus}</Badge>;
          case 'Tie': return <Badge style={{ backgroundColor: '#7f7743', color: 'white', borderColor: '#7f7743' }}>{translatedStatus}</Badge>;
          case 'Left': return <Badge variant="outline">{translatedStatus}</Badge>;
          case 'Spectating': return <Badge variant="outline" className="border-gray-500 text-gray-400">{translatedStatus}</Badge>;
          case 'RequestingDonation': return <Badge className="bg-orange-500/20 text-orange-300 border-orange-500/50">{t('room.status.needs_help')}</Badge>;
          case 'Donating': return <Badge className="bg-cyan-500/20 text-cyan-300 border-cyan-500/50">{t('room.status.donating')}</Badge>;
          default: return <Badge variant="outline">{status}</Badge>;
        }
    };

    const isWinner = player.status === 'Winner';
    const isLoser = player.status === 'Lost';
    const isTie = player.status === 'Tie';
    
    return (
        <div className={cn(
          `relative p-2 sm:p-3 rounded-xl bg-card/60 backdrop-blur-sm border transition-all duration-300`,
          isWinner ? 'border-green-500 shadow-green-500/50 shadow-2xl scale-110 z-10' :
          isLoser ? 'border-destructive shadow-destructive/50 shadow-lg' :
          isTie ? 'border-[#7f7743] shadow-lg' :
          isCurrent ? 'border-accent shadow-accent/20 shadow-lg' : 'border-primary/20'
        )} style={{ borderColor: isTie ? '#7f7743' : undefined }}>
            <div className="flex items-center space-x-3 rtl:space-x-reverse">
                <div className="relative h-9 w-9 sm:h-12 sm:w-12">
                    <Avatar className={cn("h-9 w-9 sm:h-12 sm:w-12 border-2 border-background")}>
                        <AvatarImage src={player.avatar} alt={player.name} />
                        <AvatarFallback>{player.name.charAt(0)}</AvatarFallback>
                    </Avatar>
                     {isSpeaking && (
                        <div className="absolute -inset-1 rounded-full border-2 border-green-500 animate-pulse-and-breathe"></div>
                     )}
                     {isMutedByLocalUser && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/50 rounded-full">
                            <MicOff className="h-4 w-4 sm:h-6 sm:w-6 text-white" />
                        </div>
                    )}
                    <AnimatedEmoji emoji={player.emoji} timestamp={player.emojiTimestamp} size="sm" />
                </div>
                <div className="flex-grow min-w-0">
                    <div className="flex items-center gap-2">
                        <p className="font-bold text-sm sm:text-base truncate">{player.name}</p>
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onMuteToggle}>
                            {isMutedByLocalUser ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4" />}
                        </Button>
                    </div>
                    <p className="text-accent font-semibold text-xs sm:text-sm">${player.balance.toLocaleString()}</p>
                </div>
                {getStatusBadge(player.status)}
            </div>
            <div className="mt-2 hidden sm:flex justify-center space-x-[-2.5rem] rtl:space-x-reverse px-4">
                {(player.hand && player.hand.length > 0)
                    ? player.hand.map((card) => <CardDisplay key={card.id} card={card} isRevealed={isRevealed} isCompact={true} isWinner={isWinner && isRevealed}/>)
                    : Array(4).fill(0).map((_, i) => <CardDisplay key={i} isRevealed={false} isCompact={true}/>)
                }
            </div>
            {player.currentBid > 0 && player.status !== 'Left' && player.status !== 'Spectating' && (
                <div className="absolute -bottom-3 left-1/2 -translate-x-1/2">
                    <Badge className={cn("bg-background", player.isAllIn ? "text-destructive border-destructive" : "text-foreground border-accent")}>
                        {player.isAllIn ? (
                            <span className="font-bold">{t('room.all_in_bid', {amount: player.currentBid.toLocaleString()})}</span>
                        ) : (
                            <span>{t('room.bid_amount', {amount: player.currentBid.toLocaleString()})}</span>
                        )}
                    </Badge>
                </div>
            )}
            {isCurrent && player.status !== 'Left' && player.status !== 'Spectating' && <div className="absolute -top-1 end-[-0.25rem] h-4 w-4 rounded-full bg-accent border-2 border-background animate-pulse" />}
        </div>
    );
};


const TableCenter = ({ room, timer, highestBid, highestBidderName, lastAggressor }: { room: Room, timer: number, highestBid: number, highestBidderName?: string, lastAggressor: Player | null }) => {
    const { currentRound, totalRounds, subStatus, offer, showdownResult } = room;
    const { t } = useLocalization();

    const showAllInAsMain = lastAggressor?.isAllIn;

    return (
    <div className="relative w-[min(30rem,92vw)] h-[min(16rem,28vh)] sm:h-64 bg-card/50 backdrop-blur-xl rounded-[3rem] sm:rounded-[5rem] border-2 border-primary/50 shadow-2xl shadow-primary/20 flex flex-col items-center justify-center space-y-1 sm:space-y-2 p-4 sm:p-8 text-center">
         <div className="absolute top-3 left-1/2 -translate-x-1/2">
            <Badge variant="secondary" className="font-bold text-sm sm:text-base px-3 sm:px-4 py-1 sm:py-1.5">{t('room.table_round', {current: currentRound, total: totalRounds})}</Badge>
         </div>
         
         {subStatus === 'Responding' && offer ? (
             <>
                <h3 className="font-headline text-xl text-muted-foreground">
                    {t('room.table_offer_from', {name: highestBidderName})}
                </h3>
                {offer.isGiveNothing ? (
                    <p className="font-bold text-3xl sm:text-4xl text-accent tracking-tighter">{t('room.table_nothing_offer')}</p>
                ) : (
                    <p className="font-bold text-3xl sm:text-4xl text-accent tracking-tighter">{offer.amount.toLocaleString()}</p>
                )}
                <p className="text-sm text-muted-foreground">{t('room.table_offer_prompt')}</p>
             </>
         ) : subStatus === 'Showdown' ? (
            <>
                <h3 className="font-headline text-2xl text-accent">{t('room.table_showdown')}</h3>
                <p className="text-muted-foreground">{t('room.table_showdown_desc')}</p>
            </>
        ) : subStatus === 'ShowdownResult' && showdownResult ? (
            <>
                {showdownResult.winnerId === 'TIE_ID' ? (
                    <>
                        <h3 className="font-headline text-2xl text-accent">{t('room.tie_round_title')}</h3>
                        <p className="text-muted-foreground">{t('room.tie_round_desc')}</p>
                    </>
                ) : (
                    <>
                        <h3 className="font-headline text-lg text-accent">{t('room.table_winner_announcement', {name: showdownResult.winnerName})}</h3>
                        <p className="text-muted-foreground text-base">{t('room.table_winning_hand')}</p>
                        <p className="font-bold text-2xl sm:text-3xl text-accent tracking-tighter">{t(showdownResult.winningHand)}</p>
                    </>
                )}
            </>
         ) : (
            <>
                <h3 className="font-headline text-xl text-muted-foreground">
                    {showAllInAsMain
                        ? t('room.table_all_in_by', { name: lastAggressor.name })
                        : (highestBidderName ? t('room.table_highest_bid_by', { name: highestBidderName }) : t('room.table_highest_bid'))
                    }
                </h3>
                {showAllInAsMain ? (
                    <p className="font-bold text-3xl sm:text-5xl text-destructive tracking-tighter">
                        All-In ${lastAggressor.currentBid.toLocaleString()}
                    </p>
                ) : (
                    <p className="font-bold text-3xl sm:text-5xl text-accent tracking-tighter">${highestBid.toLocaleString()}</p>
                )}
            </>
         )}

         {subStatus === 'Bidding' && (
            <div className="absolute bottom-6 w-[80%]">
                <div className="relative w-full h-2 bg-secondary/30 rounded-full overflow-hidden">
                    <motion.div 
                        className="absolute top-0 left-0 h-full bg-accent rounded-full"
                        initial={{ width: '100%' }}
                        animate={{ width: `${(timer / 30) * 100}%` }}
                        transition={{ duration: 1, ease: "linear" }}
                    />
                </div>
            </div>
         )}
    </div>
)};

const PlayerHand = ({ cards, isRevealed, roundId }: { cards: CardData[], isRevealed: boolean, roundId?: number }) => {
    const { dir } = useLocalization();
    const [animationKey, setAnimationKey] = React.useState(0);
    const prevCardsRef = React.useRef<string>('');
    
    React.useEffect(() => {
        // Create a unique signature for the current cards
        const cardsSignature = cards.map(c => c.id).join('-');
        // Only update animation key if cards actually changed
        if (prevCardsRef.current !== cardsSignature) {
            prevCardsRef.current = cardsSignature;
            setAnimationKey(prev => prev + 1);
        }
    }, [cards]);
    
    return (
        <div className={cn(
            "flex justify-center items-end h-24 sm:h-40 transition-all duration-500", 
            "space-x-[-1rem] sm:space-x-[-1.5rem] rtl:space-x-reverse"
        )}>
            {cards.map((card, i) => {
                const rotation = (i - 1.5) * 6;
                return (
                    <motion.div 
                        key={`${animationKey}-${card.id}-${i}`} 
                        className={cn(
                            "transition-all hover:-translate-y-4",
                            "hover:z-10"
                        )} 
                        style={{ transform: `rotate(${dir === 'rtl' ? -rotation : rotation}deg)` }}
                        initial={{ opacity: 0, y: 50 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.1 + 0.5 }}
                        >
                        <CardDisplay card={card} isRevealed={isRevealed} />
                    </motion.div>
                )
            })}
        </div>
    );
};

const OfferActionBar = ({ onOfferPercentageClick, canMakeOffer, onGiveNothing, onRevealCards, isReOffer, isFinalOffer }: { onOfferPercentageClick: () => void, canMakeOffer: boolean, onGiveNothing: () => void, onRevealCards: () => void, isReOffer: boolean, isFinalOffer: boolean }) => {
    const { t } = useLocalization();
    
    const handleReveal = () => {
        onRevealCards();
    };
    
    if (isFinalOffer) {
        return (
            <Card className="bg-card/60 backdrop-blur-sm border-primary/20 p-4">
                <CardHeader className="p-4">
                    <CardTitle>{t('room.final_move_title')}</CardTitle>
                    <CardDescription>{t('room.final_move_desc')}</CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-2 p-4 pt-0">
                    <Button size="lg" variant="destructive" className="h-14 text-lg" onClick={handleReveal}>
                        <Eye className="me-2 h-6 w-6"/> {t('room.reveal_cards_button')}
                    </Button>
                </CardContent>
            </Card>
        );
    }
    
    return (
        <Card className="bg-card/60 backdrop-blur-sm border-primary/20 p-4">
            <CardHeader className="p-4">
                <CardTitle>{isReOffer ? t('room.next_move_title') : t('room.your_move_title')}</CardTitle>
                <CardDescription>{isReOffer ? t('room.next_move_desc') : t('room.your_move_desc')}</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-2 p-4 pt-0">
                <Button size="lg" className="h-14 text-lg bg-green-600 hover:bg-green-700" onClick={onOfferPercentageClick} disabled={!canMakeOffer}>
                    <Percent className="me-2 h-6 w-6"/> {t('room.offer_percentage_button')}
                </Button>
                {!isReOffer && (
                    <Button size="lg" variant="secondary" className="h-14 text-lg" onClick={onGiveNothing}>
                        <Gift className="me-2 h-6 w-6"/> {t('room.give_nothing_button')}
                    </Button>
                )}
                <Button size="lg" variant="destructive" className="h-14 text-lg" onClick={handleReveal}>
                    <Eye className="me-2 h-6 w-6"/> {t('room.reveal_cards_button')}
                </Button>
            </CardContent>
        </Card>
    )
};

const ResponderActionBar = ({ onAccept, onReject, onRevealCards, isReOffer, offer }: { onAccept: () => void, onReject: () => void, onRevealCards: () => void, isReOffer: boolean, offer?: Room['offer'] }) => {
    const { t } = useLocalization();
    
    const handleAccept = () => {
        onAccept();
    }
    const handleReject = () => {
        onReject();
    }
    const handleReveal = () => {
        onRevealCards();
    };
    
    if (offer?.isGiveNothing) {
        return (
            <Card className="bg-card/60 backdrop-blur-sm border-primary/20 p-4">
                <CardHeader className="p-4">
                    <CardTitle>{t('room.offer_made_title')}</CardTitle>
                    <CardDescription>{t('room.nothing_offer_desc')}</CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2 p-4 pt-0">
                    <Button size="lg" className="h-14 text-lg bg-green-600 hover:bg-green-700 col-span-2" onClick={handleAccept}>
                        <ThumbsUp className="me-2 h-6 w-6"/> {t('room.accept_forfeit_button')}
                    </Button>
                    <Button size="lg" variant="destructive" className="h-14 text-lg col-span-2" onClick={handleReveal}>
                        <Eye className="me-2 h-6 w-6"/> {t('room.reveal_cards_button')}
                    </Button>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card className="bg-card/60 backdrop-blur-sm border-primary/20 p-4">
            <CardHeader className="p-4">
                <CardTitle>{isReOffer ? t('room.second_offer_desc') : t('room.offer_made_title')}</CardTitle>
                <CardDescription>{t('room.offer_made_desc')}</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-2 p-4 pt-0">
                <Button size="lg" className="h-14 text-lg bg-green-600 hover:bg-green-700 col-span-2" onClick={handleAccept}>
                    <ThumbsUp className="me-2 h-6 w-6"/> {t('room.accept_button')}
                </Button>
                <Button size="lg" variant="destructive" className="h-14 text-lg col-span-2" onClick={handleReject}>
                    <ThumbsDown className="me-2 h-6 w-6"/> {t('room.reject_button')}
                </Button>
                {isReOffer && (
                    <Button size="lg" variant="outline" className="h-14 text-lg col-span-2 border-accent text-accent hover:bg-accent hover:text-accent-foreground" onClick={handleReveal}>
                        <Eye className="me-2 h-6 w-6"/> {t('room.reveal_cards_button')}
                    </Button>
                )}
            </CardContent>
        </Card>
    );
};

const DonationActionBar = ({ onDonate, onRefuse, recipientName, canAfford }: { onDonate: () => void, onRefuse: () => void, recipientName: string, canAfford: boolean }) => {
  const { t } = useLocalization();
  return (
    <Card className="bg-card/60 backdrop-blur-sm border-primary/20 p-4">
      <CardHeader className="p-4">
        <CardTitle><HeartHandshake className="inline-block me-2 h-6 w-6 text-accent" />{t('room.donation_title', { name: recipientName })}</CardTitle>
        <CardDescription>{t('room.donation_desc')}</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-2 p-4 pt-0">
        <Button size="lg" className="h-14 text-lg bg-green-600 hover:bg-green-700" onClick={onDonate} disabled={!canAfford}>
          <Gift className="me-2 h-6 w-6"/> {t('room.donate_button')}
        </Button>
        <Button size="lg" variant="destructive" className="h-14 text-lg" onClick={onRefuse}>
          <XCircle className="me-2 h-6 w-6"/> {t('room.refuse_button')}
        </Button>
        {!canAfford && <p className="col-span-2 text-center text-sm text-destructive-foreground mt-2">{t('room.no_afford_donate')}</p>}
      </CardContent>
    </Card>
  );
};

const DonationWaitingBar = () => {
    const { t } = useLocalization();
    return (
        <Card className="bg-card/60 backdrop-blur-sm border-primary/20 p-4 text-center">
            <CardHeader className="p-4">
                <CardTitle>{t('room.donation_wait_title')}</CardTitle>
                <CardDescription>{t('room.donation_wait_desc')}</CardDescription>
            </CardHeader>
            <CardContent className="p-4 pt-0">
                <Loader2 className="h-12 w-12 animate-spin mx-auto text-primary" />
            </CardContent>
        </Card>
    );
}

const ActionBar = ({ room, humanPlayer, highestBid, handleBid, handleFold, handleAllIn, bidInputValue, setBidInputValue, isBidPopoverOpen, setIsBidPopoverOpen, isPlayerTurn, onOfferPercentage, canMakeOffer, onAcceptOffer, onRejectOffer, onRevealCards, onGiveNothing, onDonate, onRefuse, isReOffer, isFinalOffer, subStatus, offer }) => {
    const { t } = useLocalization();
    if(!humanPlayer || humanPlayer.status === 'Spectating') return null;

    if (subStatus === 'Donation') {
        const recipient = room?.players.find(p => p.id === room.donationRequest?.recipientId);
        if (!recipient) return null;

        if (humanPlayer.status === 'Donating') {
            return <DonationActionBar onDonate={onDonate} onRefuse={onRefuse} recipientName={recipient.name} canAfford={humanPlayer.balance >= 100000} />;
        }
        if (humanPlayer.status === 'RequestingDonation') {
            return <DonationWaitingBar />;
        }
        return null;
    }

    if (humanPlayer.status === 'Offer Maker' && subStatus === 'Offering') {
        return <OfferActionBar onOfferPercentageClick={onOfferPercentage} canMakeOffer={canMakeOffer} onGiveNothing={onGiveNothing} onRevealCards={onRevealCards} isReOffer={isReOffer} isFinalOffer={isFinalOffer} />;
    }

    const canRespond = subStatus === 'Responding' &&
        humanPlayer.status !== 'Folded' &&
        humanPlayer.status !== 'Offer Maker' &&
        humanPlayer.status !== 'Left' &&
        humanPlayer.status !== 'Spectating' &&
        !['Accepted', 'Rejected'].includes(humanPlayer.status);

    if (canRespond) {
        return <ResponderActionBar onAccept={onAcceptOffer} onReject={onRejectOffer} onRevealCards={onRevealCards} isReOffer={isReOffer} offer={offer} />;
    }

    const canAct = (humanPlayer.status === 'Bidding' || humanPlayer.status === 'Bid') && isPlayerTurn && subStatus === 'Bidding';

    if (canAct) {
      return (
          <Card className="bg-card/60 backdrop-blur-sm border-primary/20 p-2 sm:p-4 relative">
            <div className="grid grid-cols-2 gap-2">
              <Popover open={isBidPopoverOpen} onOpenChange={setIsBidPopoverOpen}>
                <PopoverTrigger asChild>
                  <Button size="lg" className="h-12 sm:h-16 text-base sm:text-lg bg-primary hover:bg-primary/90" disabled={!canAct || humanPlayer.balance <= highestBid}>
                    <Gavel className="me-2 h-6 w-6" /> {t('room.action_bar_bid_button')}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[min(20rem,90vw)] border-primary bg-background">
                  <div className="grid gap-4">
                    <div className="space-y-2">
                      <h4 className="font-medium leading-none text-accent">{t('room.bid_popover_title')}</h4>
                      <p className="text-sm text-muted-foreground">{t('room.bid_popover_desc', {amount: highestBid.toLocaleString()})}</p>
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="bid-amount">{t('room.bid_popover_label')}</Label>
                      <Input id="bid-amount" type="number" value={bidInputValue} onChange={(e) => setBidInputValue(Number(e.target.value))} step="1000" />
                      <Button className="w-full mt-2 bg-accent text-accent-foreground hover:bg-accent/90" onClick={() => handleBid(bidInputValue)}>{t('room.bid_popover_submit')}</Button>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
              <Button variant="destructive" size="lg" className="h-12 sm:h-16 text-base sm:text-lg" onClick={handleFold} disabled={!canAct}>
                <XCircle className="me-2 h-6 w-6" /> {t('room.action_bar_fold_button')}
              </Button>
              <Button size="lg" className="h-10 sm:h-12 text-sm sm:text-md bg-transparent border border-accent text-accent hover:bg-accent hover:text-accent-foreground col-span-2" onClick={handleAllIn} disabled={!canAct}>
                <Shield className="me-2 h-5 w-5" /> {t('room.action_bar_all_in_button')}
              </Button>
            </div>
          </Card>
      );
    }
    return null;
};

const PlayerInfo = ({player, isCurrent, room, roomId, isSpeaking, isMuted}: {player: Player, isCurrent: boolean, room: Room | null, roomId: string, isSpeaking: boolean, isMuted: boolean}) => {
    const { t } = useLocalization();
    const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
    
    const handleSendEmoji = async (emoji: string) => {
        if (!room) return;
        const updatedPlayers = room.players.map(p =>
            p.id === player.id ? { ...p, emoji, emojiTimestamp: Date.now() } : p
        );
        const roomRef = doc(db, 'rooms', roomId);
        await updateDoc(roomRef, { players: updatedPlayers });
        setIsEmojiPickerOpen(false);
    };

    const getStatusBadge = (status: Player['status']) => {
        const statusKey = status.replace(/ /g, '_').toLowerCase();
        const translatedStatus = t(`room.status.${statusKey.replace('requestingdonation', 'needs_help')}`);
        switch (status) {
          case 'Waiting': return <Badge variant="secondary">{translatedStatus}</Badge>;
          case 'Bidding': return <Badge variant="secondary" className="bg-blue-500/20 text-blue-300 border-blue-500/50">{translatedStatus}</Badge>;
          case 'Bid': return <Badge variant="default" className="bg-yellow-500/20 text-yellow-300 border-yellow-500/50">{translatedStatus}</Badge>;
          case 'Folded': return <Badge variant="destructive">{translatedStatus}</Badge>;
          case 'Offer Maker': return <Badge className="bg-accent text-accent-foreground">{translatedStatus}</Badge>;
          case 'Deciding': return <Badge className="bg-purple-500/20 text-purple-300 border-purple-500/50">{translatedStatus}</Badge>;
          case 'Accepted': return <Badge className="bg-green-500/20 text-green-300 border-green-500/50">{translatedStatus}</Badge>;
          case 'Rejected': return <Badge variant="destructive" className="bg-red-500/20 text-red-300 border-red-500/50">{translatedStatus}</Badge>;
          case 'Winner': return <Badge className="bg-green-500 text-white">{translatedStatus}</Badge>;
          case 'Lost': return <Badge variant="destructive">{translatedStatus}</Badge>;
          case 'Tie': return <Badge style={{ backgroundColor: '#7f7743', color: 'white', borderColor: '#7f7743' }}>{translatedStatus}</Badge>;
          case 'Left': return <Badge variant="outline">{translatedStatus}</Badge>;
          case 'Spectating': return <Badge variant="outline" className="border-gray-500 text-gray-400">{translatedStatus}</Badge>;
          case 'RequestingDonation': return <Badge className="bg-orange-500/20 text-orange-300 border-orange-500/50">{t('room.status.needs_help')}</Badge>;
          case 'Donating': return <Badge className="bg-cyan-500/20 text-cyan-300 border-cyan-500/50">{t('room.status.donating')}</Badge>;
          default: return <Badge variant="outline">{status}</Badge>;
        }
    };
    
    const EMOJIS = ['😂', '😡', '😭', '😎', '👍', '❤️', '🔥', '💩'];

    const isWinner = player.status === 'Winner';
    const isLoser = player.status === 'Lost';
    const isTie = player.status === 'Tie';

    return (
    <div className={cn(
        `relative p-2 sm:p-4 rounded-xl bg-card/60 backdrop-blur-sm border transition-all duration-300 w-full`,
        isWinner ? 'border-green-500 shadow-green-500/20 shadow-lg' :
        isLoser ? 'border-destructive shadow-destructive/20 shadow-lg' :
        isTie ? 'border-[#7f7743] shadow-lg' :
        isCurrent ? 'border-accent shadow-accent/20 shadow-lg' : 'border-primary/20'
    )} style={{ borderColor: isTie ? '#7f7743' : undefined }}>
        <div className="flex items-center space-x-4 rtl:space-x-reverse">
            <Popover open={isEmojiPickerOpen} onOpenChange={setIsEmojiPickerOpen}>
                <PopoverTrigger asChild>
                    <div className="relative h-14 w-14 sm:h-20 sm:w-20 cursor-pointer">
                        <Avatar className={cn("h-14 w-14 sm:h-20 sm:w-20 border-2 border-background")}>
                            <AvatarImage src={player.avatar} alt={player.name} />
                            <AvatarFallback>{player.name.charAt(0)}</AvatarFallback>
                        </Avatar>
                        {isSpeaking && (
                            <div className="absolute -inset-1.5 rounded-full border-2 border-green-500 animate-pulse-and-breathe"></div>
                        )}
                        {isMuted && (
                            <div className="absolute inset-0 flex items-center justify-center bg-black/50 rounded-full">
                                <MicOff className="h-6 w-6 sm:h-8 sm:w-8 text-white" />
                            </div>
                        )}
                        <AnimatedEmoji emoji={player.emoji} timestamp={player.emojiTimestamp} size="lg" />
                    </div>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-2">
                    <div className="grid grid-cols-4 gap-1">
                        {EMOJIS.map((emoji) => (
                            <Button
                                key={emoji}
                                variant="ghost"
                                size="icon"
                                onClick={() => handleSendEmoji(emoji)}
                                className="text-2xl rounded-full"
                            >
                                {emoji}
                            </Button>
                        ))}
                    </div>
                </PopoverContent>
            </Popover>

            <div className="flex-grow">
                 <div className="flex items-baseline gap-2">
                    <p className="font-bold text-2xl truncate">{player.name}</p>
                </div>
                <p className="text-accent font-semibold text-xl">${player.balance.toLocaleString()}</p>
                 {player.currentBid > 0 && (
                    <p className={cn(
                        "text-sm",
                        player.isAllIn ? "font-bold text-destructive" : "text-muted-foreground"
                    )}>
                        {player.isAllIn ? t('room.player_info_all_in', {amount: player.currentBid.toLocaleString()}) : t('room.player_info_bid', {amount: player.currentBid.toLocaleString()})}
                    </p>
                )}
            </div>
            {getStatusBadge(player.status)}
        </div>
        {isCurrent && <div className="absolute top-2 end-2 h-4 w-4 rounded-full bg-accent border-2 border-background animate-pulse" />}
    </div>
)};

const RemoteAudioPlayer = ({ stream, muted }: { stream: MediaStream; muted: boolean }) => {
    const audioRef = useRef<HTMLAudioElement>(null);

    useEffect(() => {
        if (audioRef.current && stream) {
            audioRef.current.srcObject = stream;
        }
    }, [stream]);

    return <audio ref={audioRef} autoPlay playsInline muted={muted} />;
};

export default function GameRoomPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { t, dir, language } = useLocalization();
  const { playSound, stopSound } = useSound();
  const roomId = params.roomId as string;
  const nickname = searchParams.get('nickname');
  const playerId = searchParams.get('playerId');

  const [room, setRoom] = useState<Room | null>(null);
  const [timer, setTimer] = useState(30);
  const [showWinner, setShowWinner] = useState(false);
  const [windowSize, setWindowSize] = useState({ width: 0, height: 0 });
  const [redirectCountdown, setRedirectCountdown] = useState(20);
  const [isLeavingRoom, setIsLeavingRoom] = useState(false);
  
  const { toast } = useToast();
  const [bidInputValue, setBidInputValue] = useState(0);
  const [isBidPopoverOpen, setIsBidPopoverOpen] = useState(false);
  // AI suggestion states removed
  const [isOfferDialogOpen, setIsOfferDialogOpen] = useState(false);
  const [mutedPlayers, setMutedPlayers] = useState<Record<string, boolean>>({});

  const humanPlayer = useMemo(() => room?.players.find(p => p.id === playerId), [room, playerId]);
  const otherPlayers = useMemo(() => room?.players.filter(p => p.id !== playerId && p.status !== 'Left') || [], [room, playerId]);
  
  const {
    isMicMuted,
    isDeafened,
    speakingPlayerIds,
    micPermission,
    toggleMic,
    toggleDeafen,
    remoteStreams,
  } = useWebRTC(roomId, playerId, room?.players.filter(p => p.status !== 'Left') || [], !!room);
  
  const isDeafenedForAll = useMemo(() => {
        if (!room || !humanPlayer) return false;
        return isDeafened;
  }, [room, humanPlayer, isDeafened]);

  const isAuthenticated = useMemo(() => humanPlayer?.id && !humanPlayer.id.startsWith('player_'), [humanPlayer]);
  
  const lobbyHref = useMemo(() => {
    if (!humanPlayer) return '/';
    const params = new URLSearchParams();
    params.set('nickname', humanPlayer.name);
    params.set('playerId', humanPlayer.id);
    if (humanPlayer.avatar) {
      params.set('avatar', humanPlayer.avatar);
    }
    if (humanPlayer.playerTag) {
      params.set('playerTag', humanPlayer.playerTag);
    }
    return `/lobby?${params.toString()}`;
  }, [humanPlayer]);
  
  const actingHost = useMemo(() => {
    if (!room) return null;
    if (room.isPersistent) return { id: 'system' };
    // Find the first player in the original playerOrder who is still active.
    if (room.playerOrder && room.playerOrder.length > 0) {
        for (const pid of room.playerOrder) {
            const p = room.players.find(player => player.id === pid);
            if (p && p.status !== 'Left' && p.status !== 'Spectating') {
                return p;
            }
        }
    }
    // Fallback if playerOrder is missing or all original players left
    return room.players.find(p => p.status !== 'Left' && p.status !== 'Spectating');
  }, [room]);

  const isActingHost = useMemo(() => actingHost?.id === playerId || (room?.isPersistent && actingHost?.id === 'system'), [actingHost, playerId, room?.isPersistent]);

  const prevRoomRef = useRef<Room | null>(null);

  useEffect(() => {
    prevRoomRef.current = room;
  });
  const prevRoom = prevRoomRef.current;

  // Effect to get window dimensions for confetti
  useEffect(() => {
    const handleResize = () => {
      setWindowSize({ width: window.innerWidth, height: window.innerHeight });
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);


  useEffect(() => {
    // When the current player changes, reset the timer for all clients.
    if (room?.status === 'Playing' && room.subStatus === 'Bidding') {
      setTimer(30);
    }
  }, [room?.currentPlayerIndex, room?.status, room?.subStatus]);

  useEffect(() => {
    // Hide AI suggestion at the start of a new round
    if (room?.subStatus === 'Bidding' && room?.currentRound > 0) {
      setAiSuggestion(null);
    }
  }, [room?.currentRound, room?.subStatus]);

  // This effect handles all one-time sound events triggered by state changes.
  useEffect(() => {
    if (!room || !prevRoom || !humanPlayer) return;

    // --- GAME OVER ---
    if (room.status === 'Finished' && prevRoom.status !== 'Finished') {
      playSound('gameOver');
    }

    // --- NEW ROUND ---
    if (room.currentRound > (prevRoom.currentRound ?? 0)) {
      playSound('deal');
    }

    // --- ALL-IN ---
    const newAllInPlayer = room.players.find(p => {
        const prevPlayer = prevRoom.players.find(pp => pp.id === p.id);
        return p.isAllIn && !prevPlayer?.isAllIn;
    });
    if (newAllInPlayer) {
        playSound('allIn');
    }

    const showdownOccurred = room.subStatus === 'ShowdownResult' && prevRoom.subStatus !== 'ShowdownResult' && room.showdownResult;

    // --- WIN BY FOLD ---
    if (showdownOccurred && room.showdownResult?.winningHand === 'room.last_bidder_win') {
        const isWinner = room.showdownResult.winnerId === humanPlayer.id;
        if (isWinner) {
           playSound('win');
        } else {
            playSound('lose');
        }
    } 
    // --- SHOWDOWN WIN/LOSS ---
    else if (showdownOccurred) {
        const { winnerId } = room.showdownResult!;
        const wasParticipant = room.showdownParticipants?.includes(humanPlayer.id);

        if (winnerId === 'TIE_ID') {
            playSound('tie');
        } else {
            const isWinner = winnerId === humanPlayer.id;

            if (isWinner) {
                playSound('win');
            } else if (wasParticipant) {
                playSound('lose');
            } else {
                playSound('win'); // Non-participants hear win sound
            }
        }
    }
    
    // --- SHOWDOWN START ---
    if (room.subStatus === 'Showdown' && prevRoom.subStatus !== 'Showdown') {
        playSound('reveal');
    }

    // --- DONATION ---
    if (room.donationRequest?.status === 'accepted' && prevRoom.donationRequest?.status !== 'accepted') {
        playSound('donation');
    }

    // --- Player Status Change Sounds (Bid, Fold, Accept, Reject) ---
    room.players.forEach(p => {
        const prevPlayer = prevRoom.players.find(pp => pp.id === p.id);
        if (prevPlayer && p.status !== prevPlayer.status) {
            if (p.status === 'Accepted') {
                playSound('accept');
            } else if (p.status === 'Rejected') {
                playSound('reject');
            } else if (p.status === 'Folded') {
                playSound('fold');
            } else if (p.status === 'Bid') {
                playSound('bid');
            }
        }
    });

    const offerMade = JSON.stringify(room.offer) !== JSON.stringify(prevRoom.offer);
    const offerMaker = room.players.find(p => p.status === 'Offer Maker');
    const isDeciding = humanPlayer.status === 'Deciding';
    const isOfferMaker = offerMaker?.id === humanPlayer.id;

    if (offerMade && room.offer) {
        if (!room.offer.isGiveNothing) {
            // Percentage offer (first or second)
            if (isOfferMaker || isDeciding) {
                playSound('offer');
            }
        } else {
            // Give Nothing offer
            if (isOfferMaker) playSound('click');
            if (isDeciding) playSound('forfeit');
        }
    }


  }, [room, prevRoom, playSound, humanPlayer]);

  useEffect(() => {
    if (!roomId) return;
    const roomRef = doc(db, 'rooms', roomId);
    const unsubscribe = onSnapshot(roomRef, (doc) => {
      if (doc.exists()) {
        const roomData = doc.data() as Room;
        setRoom(roomData);
        if (roomData.status === 'Finished' && !showWinner) {
            setShowWinner(true);
        }
        if (roomData.subStatus === 'Bidding') {
          const highestBid = Math.max(0, ...roomData.players.map(p => p.currentBid || 0));
          const nextBid = Math.floor(highestBid / 1000) * 1000 + 1000;
          setBidInputValue(nextBid);
        }
      } else {
        router.push(lobbyHref);
      }
    });

    return () => unsubscribe();
  }, [roomId, router, showWinner, lobbyHref]);

  const handleBackToLobby = useCallback(async () => {
    setIsLeavingRoom(true);

    if (!roomId || !playerId) {
      router.push(lobbyHref);
      return;
    }

    try {
      const roomRef = doc(db, 'rooms', roomId);

      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return;

        const currentRoom = snap.data() as Room;
        const remainingPlayers = (currentRoom.players || []).filter(p => p.id !== playerId);

        // Non-persistent rooms: delete if empty
        if (!currentRoom.isPersistent && remainingPlayers.length === 0) {
          tx.delete(roomRef);
          return;
        }

        // Persistent rooms: always reset if empty (Waiting/Playing/Finished)
        if (currentRoom.isPersistent && remainingPlayers.length === 0) {
          tx.update(roomRef, {
            status: 'Waiting',
            players: [],
            currentRound: 0,
            pot: 0,
            currentPlayerIndex: 0,
            subStatus: null,
            offer: null,
            lastAggressorId: null,
            hasRejection: false,
            hasSecondRejection: false,
            showdownResult: null,
            showdownParticipants: null,
            prizeWheel: null,
            donationRequest: null,
            playerOrder: [],
            finishedAt: null,
          } as any);
          return;
        }

        // Otherwise just remove the leaving player
        tx.update(roomRef, { players: remainingPlayers } as any);
      });
    } catch (error) {
      console.error("Error handling room exit:", error);
    }

    router.push(lobbyHref);
  }, [roomId, router, lobbyHref, playerId]);

  // Auto-redirect players from finished persistent rooms after showing results with countdown
  useEffect(() => {
    if (!room || !showWinner || !playerId) return;
  
    // For persistent rooms, redirect players back to lobby after 20 seconds
    if (room.status === 'Finished' && room.isPersistent) {
      // Reset countdown to 20 when dialog opens
      setRedirectCountdown(20);
    
      // Countdown timer that updates every second
      const countdownInterval = setInterval(() => {
        setRedirectCountdown((prev) => {
          if (prev <= 1) {
            clearInterval(countdownInterval);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    
      // Redirect after 20 seconds
      const redirectTimer = setTimeout(() => {
        handleBackToLobby();
      }, 20000); // 20 seconds to view results
    
      return () => {
        clearTimeout(redirectTimer);
        clearInterval(countdownInterval);
      };
    }
  }, [room, showWinner, playerId, handleBackToLobby]);


  const isPlayerTurn = useMemo(() => room?.players[room.currentPlayerIndex || 0]?.id === playerId, [room, playerId]);
  
  const otherActivePlayers = useMemo(() => room?.players.filter(p => p.id !== humanPlayer?.id && p.status !== 'Folded' && p.status !== 'Left' && p.status !== 'Spectating') || [], [room?.players, humanPlayer]);

  const highestBid = useMemo(() => {
    if (!room) return 0;
    return Math.max(0, ...room.players.map(p => p.currentBid || 0));
  }, [room]);

  const highestBidder = useMemo(() => {
    if (!room || highestBid === 0) return null;
    return room.players.find(p => p.currentBid === highestBid);
  }, [room, highestBid]);
  
  const lastAggressor = useMemo(() => {
      if (!room || !room.lastAggressorId) return null;
      return room.players.find(p => p.id === room.lastAggressorId);
  }, [room]);

  const startOfferPhase = useCallback(async (players: Player[]) => {
    if (!room) return;
    const roomRef = doc(db, 'rooms', roomId);
  
    const activePlayers = players.filter(p => p.status !== 'Folded' && p.status !== 'Left' && p.status !== 'Spectating');
    
    // Default to the highest bidder if no last aggressor is set (edge case)
    const highestBidder = activePlayers.reduce((prev, current) => ((prev.currentBid || 0) > (current.currentBid || 0)) ? prev : current, activePlayers[0]);
    const offerMakerId = room.lastAggressorId || highestBidder?.id;
  
    if (!offerMakerId) {
        // This case is handled by the host logic now (win by fold)
        return;
    }

    const offerMakerIndex = players.findIndex(p => p.id === offerMakerId);
  
    const playersResetForOffer = players.map(p => {
        if (p.status === 'Bid') {
            return { ...p, status: 'Bidding' as PlayerStatus };
        }
        return p;
    });

    const updatedPlayers = playersResetForOffer.map(p => {
      if (p.id === offerMakerId) {
        return { ...p, status: 'Offer Maker' as PlayerStatus };
      } else if (p.status !== 'Folded' && p.status !== 'Left' && p.status !== 'Spectating') {
        return { ...p, status: 'Waiting' as PlayerStatus };
      }
      return p;
    });
  
    await updateDoc(roomRef, {
      players: updatedPlayers,
      subStatus: 'Offering',
      currentPlayerIndex: offerMakerIndex,
    });
  }, [room, roomId]);


  const handleAction = useCallback(async (updatedRoom: Partial<Room>) => {
    if (!roomId) return;
    const roomRef = doc(db, 'rooms', roomId);
    await updateDoc(roomRef, updatedRoom);
  }, [roomId]);


  const nextPlayer = useCallback(async (currentRoom: Room) => {
    const { playerOrder } = currentRoom;
    let players = currentRoom.players;
    const currentPlayerIndex = currentRoom.currentPlayerIndex;

    if (!playerOrder) return;
    
    const currentPlayer = players[currentPlayerIndex];
    if (!currentPlayer) { // Safety check
      console.error("Current player is undefined, checking for active players");
      const activePlayers = players.filter(p => 
        p.status !== 'Folded' && 
        p.status !== 'Left' && 
        p.status !== 'Spectating'
      );
      
      if (activePlayers.length >= 2) {
        startOfferPhase(players);
      } else if (activePlayers.length === 1) {
        // Only one player left - they win
        advanceRound(players);
      } else {
        // No active players - end game
        console.error("No active players remaining");
      }
      return;
    }

    const currentPlayerOrderIndex = playerOrder.findIndex(id => id === currentPlayer.id);

    if (currentPlayerOrderIndex === -1) {
        console.error("Current player not found in playerOrder");
        startOfferPhase(players);
        return;
    }

    let nextPlayerOrderIndex = currentPlayerOrderIndex;
    const numPlayersInOrder = playerOrder.length;

    for (let i = 1; i <= numPlayersInOrder; i++) {
        nextPlayerOrderIndex = (currentPlayerOrderIndex + i) % numPlayersInOrder;
        const nextPlayerId = playerOrder[nextPlayerOrderIndex];
        const nextPlayerObject = players.find(p => p.id === nextPlayerId);

        if (nextPlayerObject && nextPlayerObject.status !== 'Folded' && nextPlayerObject.status !== 'Left' && nextPlayerObject.status !== 'Spectating' && !nextPlayerObject.hasActedThisRound) {
            const finalNextIndexInPlayersArray = players.findIndex(p => p.id === nextPlayerId);
            
            if (finalNextIndexInPlayersArray !== -1) {
                handleAction({ players, currentPlayerIndex: finalNextIndexInPlayersArray });
                setTimer(30);
                setAiSuggestion(null);
                return;
            }
        }
    }
    
    // If we are here, it means we cycled through everyone.
    startOfferPhase(players);

  }, [handleAction, startOfferPhase]);

  
  const handleFold = useCallback(async () => {
    if (!room || !humanPlayer || humanPlayer.status === 'Folded' || !isPlayerTurn) return;

    stopSound('timerEnd');
    setAiSuggestion(null);
    const updatedPlayers = room.players.map(p =>
      p.id === humanPlayer.id ? { ...p, status: 'Folded' as PlayerStatus, hasActedThisRound: true } : p
    );
    await handleAction({ players: updatedPlayers });
    // Host logic will take over from here via onSnapshot listener
  }, [room, humanPlayer, isPlayerTurn, handleAction, stopSound]);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isPlayerTurn && room?.status === 'Playing' && room.subStatus === 'Bidding') {
        if (timer > 0) {
            if (timer === 3) {
                playSound('timerEnd');
            }
            interval = setInterval(() => setTimer(t => t > 0 ? t - 1 : 0), 1000);
        } else {
            handleFold();
        }
    }
    return () => {
      clearInterval(interval);
    };
  }, [timer, room?.status, room?.subStatus, isPlayerTurn, handleFold, playSound]);


  const handleBid = useCallback(async (amount: number) => {
    if (!room || !humanPlayer || humanPlayer.status === 'Folded' || !isPlayerTurn) return;

    const currentHighBid = Math.max(...room.players.map(p => p.currentBid || 0));

    if (amount <= currentHighBid) {
      toast({ title: t('room.toast.invalid_bid'), description: t('room.toast.invalid_bid_desc'), variant: "destructive" });
      return;
    }
    if (amount > humanPlayer.balance) {
      toast({ title: t('room.toast.insufficient_funds'), description: t('room.toast.insufficient_funds_desc'), variant: "destructive" });
      return;
    }
    if (amount % 1000 !== 0 && amount !== humanPlayer.balance) {
      toast({ title: t('room.toast.invalid_multiple'), description: t('room.toast.invalid_multiple_desc'), variant: "destructive" });
      return;
    }
    
    stopSound('timerEnd');
    setAiSuggestion(null);

    const isAllIn = amount === humanPlayer.balance;
    const updatedPlayers = room.players.map(p => p.id === humanPlayer.id ? { ...p, currentBid: amount, status: 'Bid' as PlayerStatus, hasActedThisRound: true, isAllIn } : p);
    
    const nextBid = Math.floor(amount / 1000) * 1000 + 1000;
    setBidInputValue(nextBid);
    setIsBidPopoverOpen(false);

    await handleAction({ players: updatedPlayers, lastAggressorId: humanPlayer.id });
    // Host logic will take over from here via onSnapshot listener
  }, [room, humanPlayer, isPlayerTurn, toast, handleAction, t, stopSound]);

  const handleAllIn = useCallback(async () => {
    if (!room || !humanPlayer || !isPlayerTurn || humanPlayer.status === 'Folded') return;
    const allInAmount = humanPlayer.balance;

    stopSound('timerEnd');
    setAiSuggestion(null);
    const updatedPlayers = room.players.map(p => 
      p.id === humanPlayer.id ? { ...p, currentBid: allInAmount, status: 'Bid' as PlayerStatus, hasActedThisRound: true, isAllIn: true } : p
    );
    
    setIsBidPopoverOpen(false);
    await handleAction({ players: updatedPlayers, lastAggressorId: humanPlayer.id });
    // Host logic will take over from here via onSnapshot listener
  }, [room, humanPlayer, isPlayerTurn, handleAction, stopSound]);

  // handleGetAiSuggestion removed

  const handleCopy = () => {
    if (roomId) {
        navigator.clipboard.writeText(roomId);
        toast({
          title: t('common.toast.code_copied_title'),
          description: t('room.toast.code_copied'),
        });
    }
  };

  const handleLeaveRoom = useCallback(async () => {
    if (!playerId || !roomId) return;

    setIsLeavingRoom(true);

    try {
        const roomRef = doc(db, 'rooms', roomId);

        await runTransaction(db, async (tx) => {
            const snap = await tx.get(roomRef);
            if (!snap.exists()) return;

            const currentRoom = snap.data() as Room;
            const remainingPlayers = (currentRoom.players || []).filter(p => p.id !== playerId);

            // Non-persistent rooms: delete if empty
            if (!currentRoom.isPersistent && remainingPlayers.length === 0) {
                tx.delete(roomRef);
                return;
            }

            // Persistent rooms: always reset if empty (Waiting/Playing/Finished)
            if (currentRoom.isPersistent && remainingPlayers.length === 0) {
                tx.update(roomRef, {
                    status: 'Waiting',
                    players: [],
                    currentRound: 0,
                    pot: 0,
                    currentPlayerIndex: 0,
                    subStatus: null,
                    offer: null,
                    lastAggressorId: null,
                    hasRejection: false,
                    hasSecondRejection: false,
                    showdownResult: null,
                    showdownParticipants: null,
                    prizeWheel: null,
                    donationRequest: null,
                    playerOrder: [],
                    finishedAt: null,
                } as any);
                return;
            }

            // Otherwise just remove the leaving player
            tx.update(roomRef, { players: remainingPlayers } as any);
        });

        router.push(lobbyHref);

    } catch (error) {
        console.error("Error leaving room:", error);
        toast({
            title: t('common.error'),
            description: t('room.toast.leave_error'),
            variant: "destructive",
        });
        setIsLeavingRoom(false); // Reset state on error
    }
  }, [playerId, roomId, router, lobbyHref, toast, t]);
  
  const handleAcceptOffer = async () => {
    if (!room || !humanPlayer || !room.offer) return;
    const updatedPlayers = room.players.map(p =>
      p.id === humanPlayer.id ? { 
        ...p, 
        status: 'Accepted' as PlayerStatus,
        acceptedOffer: { 
          amount: room.offer!.amount,
          isSecondOffer: !!room.hasRejection,
        }
      } : p
    );
    await handleAction({ players: updatedPlayers });
    toast({ title: t('room.toast.offer_accepted'), description: t('room.toast.offer_accepted_wait') });
  };

  const handleRejectOffer = async () => {
    if (!room || !humanPlayer) return;
    const updatedPlayers = room.players.map(p =>
      p.id === humanPlayer.id ? { ...p, status: 'Rejected' as PlayerStatus } : p
    );
    await handleAction({ players: updatedPlayers });
    toast({ title: t('room.toast.offer_rejected'), description: t('room.toast.offer_rejected_desc') });
  };
  
  const handleGiveNothing = async () => {
    if (!room || !humanPlayer) return;
    if (room.subStatus !== 'Offering' || humanPlayer.status !== 'Offer Maker') {
        toast({ title: t('common.error'), description: t('room.toast.not_your_turn'), variant: "destructive" });
        return;
    }
    const updatedPlayers = room.players.map(p => {
        if (p.status !== 'Folded' && p.id !== humanPlayer.id && p.status !== 'Accepted' && p.status !== 'Left' && p.status !== 'Spectating') {
            return { ...p, status: 'Deciding' as PlayerStatus };
        }
        return p;
    });
    await handleAction({
        subStatus: 'Responding',
        offer: { amount: 0, isGiveNothing: true },
        players: updatedPlayers,
    });
  };

  const handleTriggerShowdown = async () => {
    if (!room) return;
    const showdownParticipants = room.players
        .filter(p => p.status !== 'Folded' && p.status !== 'Accepted' && p.status !== 'Left' && p.status !== 'Spectating')
        .map(p => p.id);
    await handleAction({ subStatus: 'Showdown', showdownParticipants });
  };

  const advanceRound = useCallback(async (currentPlayers: Player[]) => {
    if (!room || !isActingHost) return;
    const roomRef = doc(db, 'rooms', roomId);
    const nextRound = room.currentRound + 1;

    console.log(`[advanceRound] Current: ${room.currentRound}, Next: ${nextRound}, Total: ${room.totalRounds}, isPersistent: ${room.isPersistent}`);

    // Safety check: if totalRounds is 0 or invalid, don't end the game
    const effectiveTotalRounds = room.totalRounds > 0 ? room.totalRounds : 999;
    
    if (nextRound > effectiveTotalRounds) {
      console.warn(`[advanceRound] Game ending: nextRound (${nextRound}) > totalRounds (${room.totalRounds})`);
      const winner = [...currentPlayers].filter(p => p.status !== 'Left' && p.status !== 'Spectating').sort((a, b) => b.balance - a.balance)[0];
      const finalPlayersState = currentPlayers.map(p => {
        return {
          ...p,
          status: p.status === 'Left' ? 'Left' : (p.status === 'Spectating' ? 'Spectating' : (p.id === winner.id ? 'Winner' as PlayerStatus : 'Lost' as PlayerStatus)),
          hand: [],
          currentBid: 0,
        };
      });

      const updates: Partial<Room> = { status: 'Finished', finishedAt: Date.now(), players: finalPlayersState, subStatus: null, offer: null, lastAggressorId: null, hasRejection: false, hasSecondRejection: false, showdownResult: null, showdownParticipants: null, prizeWheel: null, donationRequest: null };
      
      updateDoc(roomRef, updates);
    } else {
      // Fix: remove hasActedThisRound and emoji data to prevent sending 'undefined' to Firestore
      const cleanedPlayers = currentPlayers.map(p => {
        const { hasActedThisRound, emoji, emojiTimestamp, acceptedOffer, ...rest } = p;
        return {
          ...rest,
          status: (p.status === 'Left' || p.status === 'Spectating') ? p.status : 'Waiting' as PlayerStatus,
          currentBid: 0,
          hand: [],
          isAllIn: false,
        };
      });
      
      const newRoundPlayersWithCards = dealCards(cleanedPlayers);
      const newRoundPlayers = newRoundPlayersWithCards.map(p => {
        if (p.status === 'Bidding') {
          return { ...p, hasActedThisRound: false };
        }
        return p;
      });
      
      // Debug logging
      const activePlayersCount = newRoundPlayers.filter(p => p.status !== 'Left' && p.status !== 'Spectating').length;
      console.log(`[advanceRound] Round ${nextRound}, Active players: ${activePlayersCount}`, newRoundPlayers.map(p => ({ id: p.id, name: p.name, status: p.status })));
      
      if (!room.playerOrder) {
        console.error("Player order not set!");
        return;
      }

      // Fix: Correctly determine the next starter by respecting the original turn order
      const originalPlayerCount = room.playerOrder.length;
      let nextStarterIndex = -1;

      const designatedStarterIndexInOrder = (nextRound - 1) % originalPlayerCount;

      for (let i = 0; i < originalPlayerCount; i++) {
        const checkIndex = (designatedStarterIndexInOrder + i) % originalPlayerCount;
        const potentialStarterId = room.playerOrder[checkIndex];
        const potentialStarter = newRoundPlayers.find(p => p.id === potentialStarterId);

        if (potentialStarter && potentialStarter.status !== 'Left' && potentialStarter.status !== 'Spectating') {
          nextStarterIndex = newRoundPlayers.findIndex(p => p.id === potentialStarterId);
          break;
        }
      }

      // Only end the game if we truly cannot find a valid starter AND there are less than 4 active players
      if(nextStarterIndex === -1) {
        const activePlayers = newRoundPlayers.filter(p => p.status !== 'Left' && p.status !== 'Spectating');
        
        // If there are enough active players, find the first active player to start
        if (activePlayers.length >= 4) {
          nextStarterIndex = newRoundPlayers.findIndex(p => p.status !== 'Left' && p.status !== 'Spectating');
        }
        
        // Only end game if still can't find a starter or not enough players
        if (nextStarterIndex === -1 || activePlayers.length < 4) {
          const winner = activePlayers.length > 0 
            ? [...activePlayers].sort((a, b) => b.balance - a.balance)[0]
            : null;
          
          const finalPlayersState = newRoundPlayers.map(p => {
            if (p.status === 'Left' || p.status === 'Spectating') {
              return { ...p, hand: [], currentBid: 0 };
            }
            return {
              ...p,
              status: (winner && p.id === winner.id) ? 'Winner' as PlayerStatus : 'Lost' as PlayerStatus,
              hand: [],
              currentBid: 0
            };
          });
          
          const updates: Partial<Room> = { 
            status: 'Finished', finishedAt: Date.now(), 
            players: finalPlayersState, 
            showdownResult: null,
            subStatus: null,
            offer: null,
            lastAggressorId: null,
            hasRejection: false,
            hasSecondRejection: false,
            showdownParticipants: null,
            prizeWheel: null,
            donationRequest: null
          };
          
          updateDoc(roomRef, updates);
          return;
        }
      }
      
      updateDoc(roomRef, {
        players: newRoundPlayers,
        currentRound: nextRound,
        subStatus: 'Bidding',
        currentPlayerIndex: nextStarterIndex,
        pot: 0,
        offer: null,
        lastAggressorId: null,
        hasRejection: false,
        hasSecondRejection: false,
        showdownResult: null,
        showdownParticipants: null,
        prizeWheel: null,
        donationRequest: null,
      });
    }
  }, [isActingHost, roomId, room]);

    const executeShowdown = useCallback(async () => {
        if (!room || !isActingHost || !room.showdownParticipants) return;
        const roomRef = doc(db, 'rooms', roomId);

        const showdownPlayerObjects = room.players.filter(p => room.showdownParticipants!.includes(p.id));
        if (showdownPlayerObjects.length === 0) {
            updateDoc(roomRef, { subStatus: 'RoundEnd', showdownResult: null });
            return;
        }

        const strengths = showdownPlayerObjects.map(p => ({
            player: p,
            strength: calculateHandStrength(p.hand)
        }));

        const topStrength = strengths.reduce((max, current) =>
            (compareHandStrengths(current.strength, max) > 0 ? current.strength : max),
            strengths[0].strength
        );
        const winners = strengths.filter(s => compareHandStrengths(s.strength, topStrength) === 0).map(s => s.player);

        if (winners.length > 1) {
            const finalPlayers = room.players.map(p => {
                if (winners.some(w => w.id === p.id)) {
                    return { ...p, status: 'Tie' as PlayerStatus };
                }
                return p;
            });

            await updateDoc(roomRef, {
                players: finalPlayers,
                subStatus: 'ShowdownResult',
                showdownResult: {
                    winnerName: 'Tie',
                    winnerId: 'TIE_ID',
                    winningHand: getHandStrengthKey(topStrength),
                },
            });
            return;
        }

        const showdownWinner = winners[0];
        const finalPlayers = JSON.parse(JSON.stringify(room.players)) as Player[];

        const offerMaker = finalPlayers.find(p => p.id === room.lastAggressorId);
        if (!offerMaker) {
            console.error("Showdown error: Offer Maker not found.");
            updateDoc(roomRef, { subStatus: 'RoundEnd', showdownResult: null });
            return;
        }

        // --- CASE: A Rejecting Player Wins ---
        if (showdownWinner.id !== offerMaker.id) {
            let totalPot = 0;
            const winnerIndex = finalPlayers.findIndex(p => p.id === showdownWinner.id);

            showdownPlayerObjects.forEach(p => {
                const bid = p.currentBid || 0;
                totalPot += bid;
                if (p.id !== showdownWinner.id) {
                    const loserIndex = finalPlayers.findIndex(fp => fp.id === p.id);
                    if (loserIndex > -1) {
                        finalPlayers[loserIndex].balance -= bid;
                        finalPlayers[loserIndex].status = 'Lost' as PlayerStatus;
                    }
                }
            });

            if (winnerIndex > -1) {
                finalPlayers[winnerIndex].balance += totalPot;
                finalPlayers[winnerIndex].status = 'Winner' as PlayerStatus;
            }
            
            // Set status for players who accepted but didn't participate in showdown
            finalPlayers.filter(p => p.acceptedOffer).forEach(p => {
                const index = finalPlayers.findIndex(fp => fp.id === p.id);
                if (index > -1) finalPlayers[index].status = 'Accepted' as PlayerStatus;
            });

        } else {
            // --- CASE: Offer Maker Wins ---
            const offerMakerBid = offerMaker.currentBid || 0;
            let totalLosersBids = 0;
            let offer1Total = 0;
            let offer2Total = 0;

            const firstOfferAccepters = finalPlayers.filter(p => p.acceptedOffer && !p.acceptedOffer.isSecondOffer);
            const secondOfferAccepters = finalPlayers.filter(p => p.acceptedOffer && p.acceptedOffer.isSecondOffer);
            const acceptersIds = [...firstOfferAccepters, ...secondOfferAccepters].map(p => p.id);

            const rejecters = showdownPlayerObjects.filter(p =>
                p.id !== offerMaker.id && !acceptersIds.includes(p.id)
            );
            
            // Calculate payouts for accepters based on Offer Maker's bid
            firstOfferAccepters.forEach(accepter => {
                const payout = accepter.acceptedOffer!.amount || 0;
                offer1Total += payout;
                const index = finalPlayers.findIndex(p => p.id === accepter.id);
                if (index > -1) {
                    finalPlayers[index].balance += payout;
                    finalPlayers[index].status = 'Accepted' as PlayerStatus;
                }
            });

            secondOfferAccepters.forEach(accepter => {
                const payout = accepter.acceptedOffer!.amount || 0;
                offer2Total += payout;
                const index = finalPlayers.findIndex(p => p.id === accepter.id);
                if (index > -1) {
                    finalPlayers[index].balance += payout;
                    finalPlayers[index].status = 'Accepted' as PlayerStatus;
                }
            });

            // Collect bids from rejecters who lost
            rejecters.forEach(rejecter => {
                const bid = rejecter.currentBid || 0;
                totalLosersBids += bid;
                const index = finalPlayers.findIndex(p => p.id === rejecter.id);
                if (index > -1) {
                    finalPlayers[index].balance -= bid;
                    finalPlayers[index].status = 'Lost' as PlayerStatus;
                }
            });

            // Calculate Offer Maker's final reward
            const offerMakerIndex = finalPlayers.findIndex(p => p.id === offerMaker.id);
            if (offerMakerIndex > -1) {
                const reward = (offerMakerBid - offer1Total - offer2Total) + totalLosersBids;
                finalPlayers[offerMakerIndex].balance += reward; // Add net winnings
                finalPlayers[offerMakerIndex].status = 'Winner' as PlayerStatus;
            }
        }

        await updateDoc(roomRef, {
            players: finalPlayers,
            subStatus: 'ShowdownResult',
            showdownResult: {
                winnerName: showdownWinner.name,
                winnerId: showdownWinner.id,
                winningHand: getHandStrengthKey(calculateHandStrength(showdownWinner.hand)),
            },
        });
    }, [room, isActingHost, roomId]);


  const handleDonate = async () => {
    if (!room?.donationRequest || !humanPlayer || humanPlayer.balance < 100000 || humanPlayer.status !== 'Donating') return;
    const roomRef = doc(db, 'rooms', roomId);
    await updateDoc(roomRef, {
        'donationRequest.status': 'accepted',
        'donationRequest.donorId': humanPlayer.id,
    });
  };

  const handleRefuse = async () => {
    if (!room?.donationRequest || !humanPlayer || humanPlayer.status !== 'Donating') return;
    const roomRef = doc(db, 'rooms', roomId);
    // The host will see this status change and advance the donation turn.
    const updatedPlayers = room.players.map(p => 
        p.id === humanPlayer.id ? { ...p, status: 'Rejected' as PlayerStatus } : p
    );
    await updateDoc(roomRef, {
        players: updatedPlayers
    });
  };

  const startDonationRound = useCallback(async (recipientId: string) => {
    if (!room || !room.playerOrder) return;
    const roomRef = doc(db, 'rooms', roomId);

    const potentialDonors = room.playerOrder.filter(id => {
        const p = room.players.find(player => player.id === id);
        return p && p.id !== recipientId && p.status !== 'Left' && p.status !== 'Spectating' && p.balance >= 100000;
    });

    if (potentialDonors.length === 0) {
        const recipientName = room.players.find(p => p.id === recipientId)?.name || 'The player';
        toast({ title: t('room.toast.donation_failed'), description: t('room.toast.donation_failed_desc', {name: recipientName}), variant: "destructive" });
        const finalPlayers = room.players.map(p => ({ ...p, status: p.id === recipientId ? 'Spectating' as PlayerStatus : ((p.status === 'Left' || p.status === 'Spectating') ? p.status : 'Waiting' as PlayerStatus) }));
        updateDoc(roomRef, {
            players: finalPlayers,
            subStatus: 'RoundEnd',
            donationRequest: null,
            showdownResult: null
        });
        return;
    }

    const currentDonorId = potentialDonors[0];
    const updatedPlayers = room.players.map(p => {
        if (p.id === recipientId) return { ...p, status: 'RequestingDonation' as PlayerStatus };
        if (p.id === currentDonorId) return { ...p, status: 'Donating' as PlayerStatus };
        return { ...p, status: (p.status === 'Left' || p.status === 'Spectating') ? p.status : 'Waiting' as PlayerStatus };
    });

    await updateDoc(roomRef, {
        players: updatedPlayers,
        subStatus: 'Donation',
        donationRequest: {
            recipientId,
            potentialDonors,
            currentDonorIndex: 0,
            status: 'pending',
        },
    });
  }, [room, roomId, toast, t]);

  // HOST-ONLY LOGIC
  useEffect(() => {
    if (!room || !isActingHost) return;
    const roomRef = doc(db, 'rooms', roomId);

    // --- Game Start Logic ---
    if (
      room.status === 'Waiting' &&
      isActingHost &&
      room.players.filter(p => p.status !== 'Left' && p.status !== 'Spectating').length === room.maxPlayers
    ) {
        const playerOrder = room.players.map(p => p.id);
        const updatedPlayersWithCards = dealCards(room.players);
        const initialPlayers = updatedPlayersWithCards.map(p => ({
          ...p, hasActedThisRound: p.status === 'Bidding' ? false : undefined,
        })).filter(p => p.hasActedThisRound !== undefined);
        updateDoc(roomRef, {
          status: 'Playing', finishedAt: null, subStatus: 'Bidding', currentRound: 1, players: initialPlayers,
          playerOrder, pot: 0, offer: null, lastAggressorId: null, hasRejection: false,
          hasSecondRejection: false, showdownResult: null, showdownParticipants: null, prizeWheel: null, currentPlayerIndex: 0,
        });
        return;
    }

    // --- Active Game Logic ---
    if (room.status !== 'Playing') return;
    
    // --- Current Player Index Validation ---
    if (room.players.length > 0 && (room.currentPlayerIndex >= room.players.length || !room.players[room.currentPlayerIndex])) {
        const firstActivePlayerInOrder = room.playerOrder?.find(pid => 
            room.players.some(p => p.id === pid && p.status !== 'Left' && p.status !== 'Spectating')
        );
        if (firstActivePlayerInOrder) {
            const newIndex = room.players.findIndex(p => p.id === firstActivePlayerInOrder);
            if (newIndex !== -1 && newIndex !== room.currentPlayerIndex) {
                updateDoc(roomRef, { currentPlayerIndex: newIndex });
                return; // Let the next effect run handle the logic with the correct index
            }
        }
    }
    
    // --- Current Player Leaves ---
    if (room.subStatus === 'Bidding') {
        const currentPlayer = room.players[room.currentPlayerIndex];
        if (!currentPlayer || currentPlayer.status === 'Left' || currentPlayer.status === 'Spectating') {
            nextPlayer(room);
            return;
        }
    }

    // --- Player leaves mid-game ---
    const activePlayers = room.players.filter(p => p.status !== 'Left' && p.status !== 'Spectating');
    if (activePlayers.length < 4) {
        const winner = [...room.players.filter(p => p.status !== 'Spectating')].sort((a,b) => b.balance - a.balance)[0];
        const finalPlayersState = room.players.map(p => {
            if (p.status === 'Spectating') return { ...p, currentBid: 0, hand: [] };
            if (p.status === 'Left') return { ...p, currentBid: 0, hand: [] };
            return winner && p.id === winner.id ? { ...p, status: 'Winner' as PlayerStatus, currentBid: 0, hand: [] } : { ...p, status: 'Lost' as PlayerStatus, currentBid: 0, hand: [] };
        });
        const updates: Partial<Room> = { 
            status: 'Finished', finishedAt: Date.now(), 
            players: finalPlayersState, 
            showdownResult: null,
            subStatus: null,
            offer: null,
            lastAggressorId: null,
            hasRejection: false,
            hasSecondRejection: false,
            showdownParticipants: null,
            prizeWheel: null,
            donationRequest: null
        };
        updateDoc(roomRef, updates);
        return;
    }

    // --- Bidding Phase Logic ---
    if (room.subStatus === 'Bidding') {
        const nonFoldedPlayers = room.players.filter(p => p.status !== 'Folded' && p.status !== 'Left' && p.status !== 'Spectating');
        const allHaveActed = nonFoldedPlayers.every(p => p.hasActedThisRound);
        const highestBidInRound = Math.max(0, ...room.players.map(p => p.currentBid || 0));

        if (nonFoldedPlayers.length === 1) { // Win by fold
            const winner = nonFoldedPlayers[0];
            if (highestBidInRound === 0) { // Everyone checked, last person wins a bonus
                const prize = Math.floor(Math.random() * 21) * 1000;
                updateDoc(roomRef, {
                    subStatus: 'SpinningWheel',
                    prizeWheel: { spinning: true, prize, winnerId: winner.id },
                    showdownResult: null,
                });
            } else { // Winner gets their bid amount as a reward
                const finalPlayers = JSON.parse(JSON.stringify(room.players)) as Player[];
                const winnerIndex = finalPlayers.findIndex(p => p.id === winner.id);
                
				// Update folded players status only (no balance deduction)
                finalPlayers.forEach((p, i) => {
                    if (p.id !== winner.id && p.status === 'Folded') {
                        finalPlayers[i].status = 'Lost' as PlayerStatus;
					}
                });
                
				// Winner gets a reward equal to their bid amount
                if(winnerIndex > -1) {
                  const winnerBid = finalPlayers[winnerIndex].currentBid || 0;
                  finalPlayers[winnerIndex].balance += winnerBid; // Reward = their bid
                  finalPlayers[winnerIndex].status = 'Winner' as PlayerStatus;
                }

                updateDoc(roomRef, {
                    players: finalPlayers, 
                    subStatus: 'ShowdownResult',
                    showdownResult: { 
					    winnerName: winner.name, 
                        winnerId: winner.id, 
                        winningHand: 'room.last_bidder_win'
					},
                });
            }
        } else if (allHaveActed) {
             startOfferPhase(room.players);
        } else {
            const currentPlayer = room.players[room.currentPlayerIndex];
            if(currentPlayer && currentPlayer.hasActedThisRound) {
                nextPlayer(room);
            }
        }
        return;
    }

    // --- Responding Phase Logic ---
    if (room.subStatus === 'Responding') {
        const offerMaker = room.players.find(p => p.status === 'Offer Maker');
        if (!offerMaker) return;

        const decidingPlayers = room.players.filter(p => p.status === 'Deciding');
        if (decidingPlayers.length === 0) {
            const hasAnyRejections = room.players.some(p => p.status === 'Rejected');
            if (hasAnyRejections) {
                if (room.hasRejection) { // Second rejection, force showdown
                    updateDoc(roomRef, { 
                        hasSecondRejection: true,
                        subStatus: 'Offering', 
                        players: room.players.map(p => 
                            p.status === 'Rejected' ? { ...p, status: 'Waiting' as PlayerStatus } : p
                        ),
                    });
                } else { // First rejection, allow re-offer
                    const playersResetForReOffer = room.players.map(p => {
                        if (p.id === offerMaker.id) return { ...p, status: 'Offer Maker' as PlayerStatus };
                        if (p.status === 'Rejected') return p;
                        return p;
                    });
                    updateDoc(roomRef, {
                        subStatus: 'Offering',
                        players: playersResetForReOffer,
                        currentPlayerIndex: room.players.findIndex(p => p.id === offerMaker.id),
                        hasRejection: true,
                    });
                }
            } else { // Everyone accepted (Peaceful Resolution)
                 const finalPlayers = JSON.parse(JSON.stringify(room.players)) as Player[];
                const finalOfferMaker = finalPlayers.find(p => p.id === offerMaker.id);
                if (!finalOfferMaker) {
                    updateDoc(roomRef, { subStatus: 'RoundEnd', showdownResult: null });
                    return;
                }

                const offerMakerBid = finalOfferMaker.currentBid || 0;
                let totalPayout = 0;

                // Process first offer accepters
                const firstOfferAccepters = finalPlayers.filter(p => p.status === 'Accepted' && p.acceptedOffer && !p.acceptedOffer.isSecondOffer);
                firstOfferAccepters.forEach(accepter => {
                    const payout = accepter.acceptedOffer!.amount || 0;
                    const index = finalPlayers.findIndex(p => p.id === accepter.id);
                    if (index > -1) {
                        finalPlayers[index].balance += payout;
                        totalPayout += payout;
                    }
                });

                // Process second offer accepters
                if (room.offer) {
                    const secondOfferAccepters = finalPlayers.filter(p => p.status === 'Accepted' && p.acceptedOffer && p.acceptedOffer.isSecondOffer);
                    secondOfferAccepters.forEach(accepter => {
                        const payout = accepter.acceptedOffer!.amount || 0;
                        const index = finalPlayers.findIndex(p => p.id === accepter.id);
                        if (index > -1) {
                            finalPlayers[index].balance += payout;
                            totalPayout += payout;
                        }
                    });
                }

                // Update Offer Maker's balance
                const offerMakerIndex = finalPlayers.findIndex(p => p.id === offerMaker.id);
                if (offerMakerIndex > -1) {
                    finalPlayers[offerMakerIndex].balance += (offerMakerBid - totalPayout);
                    finalPlayers[offerMakerIndex].status = 'Winner' as PlayerStatus;
                }
                
                updateDoc(roomRef, { players: finalPlayers, subStatus: 'RoundEnd', showdownResult: null });
            }
        }
        return;
    }

    // --- Donation Round Logic ---
    if (room.subStatus === 'Donation' && room.donationRequest) {
        const { recipientId, potentialDonors, currentDonorIndex, status, donorId } = room.donationRequest;
        
        const recipientPlayer = room.players.find(p => p.id === recipientId);
        // Check if recipient is still in game
        if (!recipientPlayer || recipientPlayer.status === 'Left' || recipientPlayer.status === 'Spectating') {
            const finalPlayers = room.players.map(p => (
                (p.status === 'Left' || p.status === 'Spectating') 
                ? p 
                : { ...p, status: 'Waiting' as PlayerStatus }
            ));
            updateDoc(roomRef, {
                players: finalPlayers,
                subStatus: 'RoundEnd',
                donationRequest: null
            });
            return;
        }

        // Case 1: Someone donated
        if (status === 'accepted' && donorId) {
            const donor = room.players.find(p => p.id === donorId);
            const recipient = room.players.find(p => p.id === recipientId);
            if (!donor || !recipient) return;
            
            // Check if donor has sufficient funds
            if (donor.balance < 100000) {
                console.error("Donor has insufficient funds for donation");
                toast({ 
                    title: t('room.toast.donation_failed'), 
                    description: t('room.toast.insufficient_funds_desc'),
                    variant: "destructive"
                });
                // Move to next donor or end donation round
                const nextDonorIndex = room.donationRequest.currentDonorIndex + 1;
                if (nextDonorIndex < potentialDonors.length) {
                    const nextDonorId = potentialDonors[nextDonorIndex];
                    const updatedPlayers = room.players.map(p => {
                        if (p.id === nextDonorId) return { ...p, status: 'Donating' as PlayerStatus };
                        if (p.id === donorId) return { ...p, status: 'Rejected' as PlayerStatus };
                        return p;
                    });
                    updateDoc(roomRef, {
                        players: updatedPlayers,
                        'donationRequest.currentDonorIndex': nextDonorIndex,
                        'donationRequest.status': 'pending'
                    });
                } else {
                    // No more donors available
                    const finalPlayers = room.players.map(p => ({
                        ...p,
                        status: p.id === recipientId ? 'Spectating' as PlayerStatus : ((p.status === 'Left' || p.status === 'Spectating') ? p.status : 'Waiting' as PlayerStatus)
                    }));
                    updateDoc(roomRef, {
                        players: finalPlayers,
                        subStatus: 'RoundEnd',
                        donationRequest: null,
                        showdownResult: null
                    });
                }
                return;
            }
    
            toast({ title: t('room.toast.donation_received'), description: t('room.toast.donation_received_desc', {recipient: recipient.name, donor: donor.name}) });
    
            const playersAfterDonation = room.players.map(p => {
                let newBalance = p.balance;
                if (p.id === donor.id) newBalance -= 100000;
                if (p.id === recipientId) newBalance += 100000;
                return { ...p, balance: newBalance };
            });
    
            const finalPlayers = playersAfterDonation.map(p => ({ ...p, status: (p.status === 'Left' || p.status === 'Spectating') ? p.status : 'Waiting' as PlayerStatus }));
    
            updateDoc(roomRef, {
                players: finalPlayers,
                subStatus: 'RoundEnd',
                donationRequest: null,
                showdownResult: null
            });
            return; // End donation logic
        }
    
        // Case 2: The current donor is still deciding (their status is 'Donating')
        const currentDonorId = potentialDonors[currentDonorIndex];
        const currentDonor = room.players.find(p => p.id === currentDonorId);
        if (currentDonor?.status === 'Donating') {
            return; // Wait for them to act.
        }
        
        // Case 3: The current donor has refused (their status is now 'Rejected')
        const nextDonorIndex = currentDonorIndex + 1;
        
        if (nextDonorIndex < potentialDonors.length) {
            // Sub-case 3a: There is another potential donor
            const nextDonorId = potentialDonors[nextDonorIndex];
            const updatedPlayers = room.players.map(p => {
                if (p.id === nextDonorId) return { ...p, status: 'Donating' as PlayerStatus };
                if (p.id === currentDonorId) return { ...p, status: 'Rejected' as PlayerStatus }; // Keep status as rejected
                return p;
            });
    
            updateDoc(roomRef, {
                players: updatedPlayers,
                'donationRequest.currentDonorIndex': nextDonorIndex,
            });
        } else { 
            // Sub-case 3b: No more donors, everyone refused
            const recipient = room.players.find(p => p.id === recipientId);
            if (!recipient) return;
            toast({ title: t('room.toast.donation_failed'), description: t('room.toast.donation_failed_desc', {name: recipient.name}), variant: "destructive" });
            const finalPlayers = room.players.map(p => ({
                ...p,
                status: p.id === recipientId ? 'Spectating' as PlayerStatus : ((p.status === 'Left' || p.status === 'Spectating') ? p.status : 'Waiting' as PlayerStatus)
            }));
            updateDoc(roomRef, {
                players: finalPlayers,
                subStatus: 'RoundEnd',
                donationRequest: null,
                showdownResult: null
            });
        }
        return;
    }
    
    // --- Post-Round Timers & Advancement ---
    if (room.subStatus === 'Showdown') {
      const timer = setTimeout(() => executeShowdown(), 3000);
      return () => clearTimeout(timer);
    } else if (room.subStatus === 'ShowdownResult') {
        const timer = setTimeout(() => {
            const playersWithResetStatus = room.players.map(p => ({
                ...p,
                status: (p.status === 'Winner' || p.status === 'Lost' || p.status === 'Tie') ? 'Waiting' as PlayerStatus : p.status
            }));
            updateDoc(roomRef, { subStatus: 'RoundEnd', showdownResult: null, players: playersWithResetStatus });
        }, 4000);
        return () => clearTimeout(timer);
    } else if (room.subStatus === 'SpinningWheel' && room.prizeWheel?.spinning) {
      const timer = setTimeout(() => {
          if (!room.prizeWheel) return;
          const { winnerId, prize } = room.prizeWheel;
          const finalPlayers = room.players.map(p => {
              if (p.id === winnerId) {
                  return { ...p, balance: p.balance + prize };
              }
              return p;
          });
          updateDoc(roomRef, { 'prizeWheel.spinning': false, players: finalPlayers });
      }, 5000);
      return () => clearTimeout(timer);
    } else if (room.subStatus === 'SpinningWheel' && !room.prizeWheel?.spinning) {
      const timer = setTimeout(() => {
          updateDoc(roomRef, { subStatus: 'RoundEnd', showdownResult: null });
      }, 3000);
      return () => clearTimeout(timer);
    } else if (room.subStatus === 'RoundEnd') {
        const timer = setTimeout(() => {
            const brokePlayer = room.players.find(p => p.balance <= 0 && p.status !== 'Left' && p.status !== 'Spectating');
            if (brokePlayer) {
                startDonationRound(brokePlayer.id);
            } else {
                advanceRound(room.players);
            }
        }, 2000); // 2-second delay before advancing to next round
        return () => clearTimeout(timer);
    }
    
    // --- Game Over Cleanup ---
    // Note: For persistent rooms, cleanup happens when the acting host redirects (see redirect useEffect above)
    // For non-persistent rooms, delete after a short delay
    if (room.status === 'Finished' && !room.isPersistent) {
        const timer = setTimeout(async () => {
            const roomRef = doc(db, 'rooms', roomId);
            await deleteDoc(roomRef);
        }, 5000); // 5-second delay before deleting non-persistent rooms
        return () => clearTimeout(timer);
    }

  }, [room, isActingHost, playerId, roomId, advanceRound, executeShowdown, startOfferPhase, nextPlayer, startDonationRound, toast, t]);

  const handleToggleMutePlayer = (targetPlayerId: string) => {
    setMutedPlayers(prev => ({
        ...prev,
        [targetPlayerId]: !prev[targetPlayerId]
    }));
  };
  
  function OfferPercentageDialog({ open, onOpenChange, room, humanPlayer }: { open: boolean, onOpenChange: (open: boolean) => void, room: Room, humanPlayer: Player }) {
    const [amount, setAmount] = useState(100); 
    const { t } = useLocalization();

    const otherActivePlayers = useMemo(() => {
        return room.players.filter(p => 
            p.id !== humanPlayer?.id && 
            p.status !== 'Folded' && 
            p.status !== 'Left' && 
            p.status !== 'Spectating' &&
            p.status !== 'Accepted'
        );
    }, [room.players, humanPlayer]);

    const numOtherActivePlayers = otherActivePlayers.length;
    
    const { availableBidForOffer, maxAmount } = useMemo(() => {
        const playersWhoAcceptedFirstOffer = room.players.filter(p => 
            p.status === 'Accepted' && 
            p.id !== humanPlayer.id && 
            p.acceptedOffer && 
            !p.acceptedOffer.isSecondOffer
        );
        
        const amountAlreadyPromised = playersWhoAcceptedFirstOffer.reduce((total, p) => {
            if (p.acceptedOffer) {
                const promisedAmount = p.acceptedOffer.amount || 0; 
                return total + promisedAmount;
            }
            return total;
        }, 0);

        const newAvailableBid = humanPlayer.currentBid - amountAlreadyPromised;
        
        
        const calculatedMaxAmount = numOtherActivePlayers > 0 
            ? Math.floor(newAvailableBid / numOtherActivePlayers / 100) * 100 
            : 100;
        
        return {
            availableBidForOffer: newAvailableBid,
            maxAmount: Math.max(100, calculatedMaxAmount) 
        };

    }, [room.players, humanPlayer, numOtherActivePlayers]);
    
    useEffect(() => {
        if (amount > maxAmount) {
            setAmount(maxAmount);
        }
    }, [maxAmount, amount]);

    const handleOfferSubmit = async () => {
        if (!room || !humanPlayer) return;
        const updatedPlayers = room.players.map(p => {
            if (p.status !== 'Folded' && p.id !== humanPlayer.id && p.status !== 'Accepted' && p.status !== 'Left' && p.status !== 'Spectating') {
                return { ...p, status: 'Deciding' as PlayerStatus };
            }
            return p;
        });
        
        
        await handleAction({
            subStatus: 'Responding',
            offer: { 
                amount,           
                isGiveNothing: false 
            },
            players: updatedPlayers,
        });
        onOpenChange(false);
    };

    const totalOfferAmount = (amount * numOtherActivePlayers).toLocaleString(undefined, { maximumFractionDigits: 0 });

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[425px] bg-background border-primary">
            <DialogHeader>
            <DialogTitle className="font-headline text-2xl text-accent">{t('room.offer_dialog_title')}</DialogTitle>
            <DialogDescription>
                {t('room.offer_dialog_desc', { count: numOtherActivePlayers })}
            </DialogDescription>
            </DialogHeader>
            <div className="py-4 space-y-6">
                <div className="text-center">
                    <p className="text-muted-foreground">{t('room.offer_dialog_prompt')}</p>
                    <p className="text-4xl font-bold text-accent">${amount.toLocaleString()}</p>
                    <p className="text-sm text-muted-foreground">
                        {t('room.offer_per_player')} × {numOtherActivePlayers} {t('room.players')}
                    </p>
                    <p className="text-muted-foreground">
                        {t('room.total_offer')}: ${totalOfferAmount}
                    </p>
                </div>
                <Slider
                    value={[amount]}
                    onValueChange={(value) => setAmount(value[0])}
                    min={100}           
                    max={maxAmount}     
                    step={100}          
                />
            </div>
            <DialogFooter>
              <Button onClick={handleOfferSubmit} className="bg-primary hover:bg-primary/90">{t('room.offer_dialog_submit')}</Button>
            </DialogFooter>
        </DialogContent>
        </Dialog>
    )
  }

  if (!room || !humanPlayer) {
    // Don't show joining screen if user is intentionally leaving
    if (isLeavingRoom) {
      return null; // Return nothing while navigating away
    }
    
    return (
      <div className="h-[100dvh] min-h-[100dvh] bg-background text-foreground flex flex-col items-center justify-center">
        <Loader2 className="h-12 w-12 animate-spin text-primary" />
        <p className="mt-4 text-lg">{t('room.joining_message')}</p>
      </div>
    );
  }

  if (room.status === 'Waiting') {
    const isHost = room.creatorId === playerId;
    return (
      <div className="h-[100dvh] min-h-[100dvh] bg-background text-foreground flex flex-col items-center justify-center p-4 sm:p-8">
        <header className="absolute top-4 start-4 flex items-center gap-2">
            <Button variant="ghost" onClick={handleLeaveRoom} className="text-muted-foreground hover:bg-secondary hover:text-foreground">
                <DoorOpen className="me-2 h-5 w-5" />
                {t('room.leave_button')}
            </Button>
            {isHost && isAuthenticated && (
                <InviteFriendsDialog room={room} humanPlayer={humanPlayer} />
            )}
        </header>
        <div className="absolute top-4 end-4 z-50 flex items-center gap-4">
            <div className="flex items-center gap-2 rounded-lg bg-card/80 p-2 border border-primary/20 backdrop-blur-sm">
                <span className="text-sm font-medium text-muted-foreground">{t('room.room_code_label')}</span>
                <span className="font-mono text-lg font-bold text-accent tracking-widest">{roomId}</span>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={handleCopy}>
                    <Copy className="h-4 w-4" />
                    <span className="sr-only">{t('room.copy_code_alt')}</span>
                </Button>
            </div>
        </div>
        
        <Card className="w-full max-w-2xl bg-card/80 backdrop-blur-sm border-primary/20 p-8 text-center">
            <CardHeader>
                <CardTitle className="font-headline text-4xl text-accent">{room.name}</CardTitle>
                <CardDescription>{t('room.waiting_title')}</CardDescription>
            </CardHeader>
            <CardContent>
                <div className="flex items-center justify-center gap-2 text-2xl font-bold mb-6">
                    <Users className="h-8 w-8 text-primary" />
                    <span>{t('room.waiting_players', { current: room.players.filter(p => p.status !== 'Left').length, max: room.maxPlayers })}</span>
                </div>
                
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
                    {room.players.filter(p => p.status !== 'Left').map(player => (
                        <div key={player.id} className="flex flex-col items-center gap-2">
                            <Avatar className="h-16 w-16 border-2 border-accent">
                                <AvatarImage src={player.avatar} alt={player.name} />
                                <AvatarFallback>{player.name.charAt(0)}</AvatarFallback>
                            </Avatar>
                            <span className="font-semibold truncate w-full">{player.name}</span>
                        </div>
                    ))}
                </div>

                <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <Loader2 className="h-8 w-8 animate-spin" />
                    <p className="text-lg">{t('room.waiting_title')}</p>
                    <p className="text-sm">{t('room.waiting_cta')}</p>
                </div>
            </CardContent>
        </Card>
      </div>
    );
  }


  return (
    <div className="h-[100dvh] min-h-[100dvh] bg-background text-foreground flex flex-col overflow-hidden" key={room.currentRound}>
        <CardPreloader />
        <style jsx>{`
            body { 
                background: radial-gradient(circle at 50% 50%, hsl(var(--card)) 0%, hsl(var(--background)) 75%);
            }
            @keyframes pulse-and-breathe {
              0%, 100% {
                transform: scale(1);
                opacity: 0.7;
              }
              50% {
                transform: scale(1.1);
                opacity: 1;
              }
            }
            .animate-pulse-and-breathe {
              animation: pulse-and-breathe 2s ease-in-out infinite;
            }
        `}</style>

        {showWinner && windowSize.width > 0 && (
          <Confetti
            width={windowSize.width}
            height={windowSize.height}
            recycle={false}
            numberOfPieces={400}
            gravity={0.1}
          />
        )}
        
        {/* Container for hidden audio elements */}
        <div className="absolute -top-full -left-full">
            {Object.entries(remoteStreams).map(([id, stream]) => (
                <RemoteAudioPlayer
                    key={id}
                    stream={stream}
                    muted={isDeafenedForAll || !!mutedPlayers[id]}
                />
            ))}
        </div>
        
        <div className="absolute top-4 end-4 z-50 flex items-center gap-2">
             <Button onClick={toggleMic} variant={isMicMuted || micPermission === 'denied' ? 'destructive' : 'outline'} size="icon" disabled={micPermission !== 'granted'}>
                {isMicMuted || micPermission !== 'granted' ? <MicOff /> : <Mic />}
             </Button>
             <Button onClick={toggleDeafen} variant={isDeafenedForAll ? 'destructive' : 'outline'} size="icon">
                {isDeafenedForAll ? <VolumeX /> : <Volume2 />}
             </Button>
            <Button onClick={handleLeaveRoom} variant="ghost" className="text-muted-foreground hover:bg-secondary hover:text-foreground">
                <DoorOpen className="me-2 h-5 w-5" />
                {t('room.leave_button')}
            </Button>
        </div>

        <div className="flex-1 flex flex-col min-h-0">

        <div className="w-full flex flex-wrap justify-center items-start gap-2 sm:gap-4 md:gap-8 p-2 sm:p-4 pt-4 sm:pt-8">
            {otherPlayers.map((player) => {
                 const isShowdown = room.subStatus === 'Showdown' || room.subStatus === 'ShowdownResult';
                 const isParticipant = room.showdownParticipants?.includes(player.id) ?? false;
                 const isRevealed = isShowdown && isParticipant;
                 return (
                    <OpponentDisplay 
                        key={player.id} 
                        player={player} 
                        isCurrent={room.players[room.currentPlayerIndex || 0]?.id === player.id} 
                        isRevealed={isRevealed}
                        onMuteToggle={() => handleToggleMutePlayer(player.id)}
                        isMutedByLocalUser={!!mutedPlayers[player.id] || isDeafenedForAll}
                        isSpeaking={speakingPlayerIds.includes(player.id)}
                    />
                 );
            })}
        </div>
      
      <main className="flex-1 min-h-0 flex items-center justify-center">
        {(() => {
          if (room.subStatus === 'SpinningWheel' && room.prizeWheel) {
            return (
              <PrizeWheel 
                  prize={room.prizeWheel.prize} 
                  spinning={room.prizeWheel.spinning} 
                  winnerName={room.players.find(p => p.id === room.prizeWheel?.winnerId)?.name || ''} 
              />
            );
          }
          if (room.subStatus === 'Donation' && room.donationRequest) {
            const { recipientId, potentialDonors, currentDonorIndex } = room.donationRequest;
            const recipient = room.players.find(p => p.id === recipientId);
            const currentDonor = room.players.find(p => p.id === potentialDonors[currentDonorIndex]);
            return (
              <div className="relative w-[min(30rem,92vw)] h-[min(16rem,28vh)] sm:h-64 bg-card/50 backdrop-blur-xl rounded-[3rem] sm:rounded-[5rem] border-2 border-primary/50 shadow-2xl shadow-primary/20 flex flex-col items-center justify-center space-y-1 sm:space-y-2 p-4 sm:p-8 text-center">
                <h2 className="font-headline text-3xl text-accent">{t('room.donation_for', {name: recipient?.name})}</h2>
                <p className="text-muted-foreground mt-2">{t('room.donation_waiting_for', {name: currentDonor?.name})}</p>
                <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary mt-4" />
              </div>
            );
          }
          return (
            <TableCenter
                room={room}
                timer={timer}
                highestBid={highestBid}
                highestBidderName={highestBidder?.name}
                lastAggressor={lastAggressor}
            />
          );
        })()}
      </main>

      <footer className="w-full p-2 sm:p-4 z-10">
         {room.status === 'Playing' && (
            <div className={`grid grid-cols-12 gap-2 sm:gap-4 items-end max-w-7xl mx-auto`}>
                <div className={cn("col-span-4", dir === 'rtl' ? 'order-last' : '')}>
                    <PlayerInfo player={humanPlayer} isCurrent={isPlayerTurn} room={room} roomId={roomId} isSpeaking={speakingPlayerIds.includes(humanPlayer.id)} isMuted={isMicMuted || micPermission !== 'granted'}/>
                </div>
                <div className="col-span-4 flex items-center justify-center">
                    {(() => {
                        if (humanPlayer.status === 'Spectating') {
                            return (
                                <div className="text-center text-muted-foreground">
                                    <Eye className="mx-auto h-12 w-12 mb-2" />
                                    <p className="font-bold">{t('room.spectating_title')}</p>
                                    <p>{t('room.spectating_desc')}</p>
                                </div>
                            );
                        }
                        const isShowdown = room.subStatus === 'Showdown' || room.subStatus === 'ShowdownResult';
                        const isParticipant = isShowdown && (room.showdownParticipants?.includes(humanPlayer.id) ?? false);
                        const isRevealed = isParticipant || humanPlayer.status === 'Folded' || room.status === 'Finished' || room.subStatus === 'RoundEnd' || room.subStatus === 'ShowdownResult';

                        return (
                            <PlayerHand 
                                cards={humanPlayer.hand || []} 
                                isRevealed={true}
                                roundId={room.currentRound}
                            />
                        );
                    })()}
                </div>
                <div className={cn("col-span-4", dir === 'rtl' ? 'order-first' : '')}>
                    <ActionBar 
                        {...{
                            room,
                            humanPlayer, 
                            highestBid, 
                            handleBid, 
                            handleFold, 
                            handleAllIn, 
                            bidInputValue, 
                            setBidInputValue, 
                            isBidPopoverOpen, 
                            setIsBidPopoverOpen, 
                            isPlayerTurn, 
                            onOfferPercentage: () => setIsOfferDialogOpen(true), 
                            canMakeOffer: otherActivePlayers.length > 0, 
                            onAcceptOffer: handleAcceptOffer, 
                            onRejectOffer: handleRejectOffer, 
                            onRevealCards: handleTriggerShowdown,
                            onGiveNothing: handleGiveNothing,
                            onDonate: handleDonate,
                            onRefuse: handleRefuse,
                            isReOffer: room.hasRejection || false,
                            isFinalOffer: room.hasSecondRejection || false,
                            subStatus: room.subStatus,
                            offer: room.offer,
                        }}
                    />
                </div>
            </div>
         )}
      </footer>
        </div>

      {room && humanPlayer && (
        <OfferPercentageDialog 
            open={isOfferDialogOpen}
            onOpenChange={setIsOfferDialogOpen}
            room={room}
            humanPlayer={humanPlayer}
        />
      )}
      
      <Dialog open={showWinner} onOpenChange={(open) => !open && handleBackToLobby()}>
        <DialogContent className="sm:max-w-lg bg-card border-primary">
            <DialogHeader className="text-center">
            <DialogTitle className="font-headline text-3xl text-accent">{t('room.game_over_title')}</DialogTitle>
            <DialogDescription>
                { room.players.filter(p => p.status !== 'Left' && p.status !== 'Spectating').length < 4 && room.status === 'Finished'
                ? t('room.game_over_desc_left')
                : t('room.game_over_desc_rounds', {rounds: room.totalRounds})
                }
                {room.isPersistent && (
                    <span className="block mt-2 text-sm text-muted-foreground">
                        {t('room.auto_redirect_message', { seconds: redirectCountdown }) || `You will be redirected to the lobby in ${redirectCountdown} seconds...`}
                    </span>
                )}
            </DialogDescription>
            </DialogHeader>
            {(() => {
                const allPlayersSorted = [...room.players]
                    .filter(p => p.status !== 'Spectating') // Exclude spectators from ranking
                    .sort((a, b) => {
                        if (a.status === 'Left' && b.status !== 'Left') return 1;
                        if (b.status === 'Left' && a.status !== 'Left') return -1;
                        return b.balance - a.balance;
                    });
                
                const playersWhoLeft = allPlayersSorted.filter(p => p.status === 'Left');
                const rankedPlayers = allPlayersSorted.filter(p => p.status !== 'Left');

                const first = rankedPlayers[0];
                const second = rankedPlayers[1];
                const third = rankedPlayers[2];
                const restOfRankedPlayers = rankedPlayers.slice(3);
                
                return (
                    <div className="space-y-4">
                        {/* Podium */}
                        <div className="flex justify-center items-end gap-2 sm:gap-4 py-6">
                            {/* Third Place */}
                            {third && (
                                <div className="flex flex-col items-center order-1 w-1/4 text-center">
                                    <Avatar className="h-16 w-16 sm:h-20 sm:w-20 border-4" style={{borderColor: '#CD7F32'}}>
                                        <AvatarImage src={third.avatar} alt={third.name} />
                                        <AvatarFallback>{third.name.charAt(0)}</AvatarFallback>
                                    </Avatar>
                                    <p className="font-semibold truncate w-full mt-2">{third.name}</p>
                                    <p className="text-sm text-muted-foreground">${third.balance.toLocaleString()}</p>
                                    <div className="font-bold text-3xl mt-1" style={{color: '#CD7F32'}}>3</div>
                                </div>
                            )}
                            {/* First Place */}
                            {first && (
                                <div className="flex flex-col items-center order-2 w-1/3 -mb-4 text-center">
                                    <Crown className="w-8 h-8 sm:w-10 sm:h-10 text-accent mb-1" />
                                    <Avatar className="h-24 w-24 sm:h-28 sm:w-28 border-4 border-accent">
                                        <AvatarImage src={first.avatar} alt={first.name} />
                                        <AvatarFallback>{first.name.charAt(0)}</AvatarFallback>
                                    </Avatar>
                                    <p className="font-bold text-lg truncate w-full mt-2">{first.name}</p>
                                    <p className="text-sm text-accent font-semibold">${first.balance.toLocaleString()}</p>
                                    <div className="font-bold text-3xl sm:text-5xl text-accent mt-1">1</div>
                                </div>
                            )}
                            {/* Second Place */}
                            {second && (
                                <div className="flex flex-col items-center order-3 w-1/4 text-center">
                                    <Avatar className="h-20 w-20 sm:h-24 sm:w-24 border-4 border-gray-400">
                                        <AvatarImage src={second.avatar} alt={second.name} />
                                        <AvatarFallback>{second.name.charAt(0)}</AvatarFallback>
                                    </Avatar>
                                    <p className="font-semibold truncate w-full mt-2">{second.name}</p>
                                    <p className="text-sm text-muted-foreground">${second.balance.toLocaleString()}</p>
                                    <div className="font-bold text-4xl text-gray-400 mt-1">2</div>
                                </div>
                            )}
                        </div>

                        {/* Divider */}
                        {(restOfRankedPlayers.length > 0 || playersWhoLeft.length > 0) && <Separator className="my-4" />}

                        {/* Rest of the players */}
                        {(restOfRankedPlayers.length > 0 || playersWhoLeft.length > 0) && (
                            <div className="max-h-[25vh] overflow-y-auto pe-4 space-y-2">
                                {restOfRankedPlayers.map((player, index) => (
                                    <div key={player.id} className="flex items-center justify-between p-2 rounded-lg bg-secondary">
                                        <div className="flex items-center gap-3">
                                            <span className="font-bold text-lg w-6 text-center text-muted-foreground">{index + 4}</span>
                                            <Avatar className="h-10 w-10">
                                                <AvatarImage src={player.avatar} alt={player.name} />
                                                <AvatarFallback>{player.name.charAt(0)}</AvatarFallback>
                                            </Avatar>
                                            <div>
                                                <p className="font-semibold">{player.name}</p>
                                                <p className="text-sm text-muted-foreground">${player.balance.toLocaleString()}</p>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                                {playersWhoLeft.map((player) => (
                                    <div key={player.id} className="flex items-center justify-between p-2 rounded-lg bg-secondary/50 opacity-70">
                                        <div className="flex items-center gap-3">
                                            <span className="font-bold text-lg w-6 text-center text-muted-foreground">-</span>
                                            <Avatar className="h-10 w-10">
                                                <AvatarImage src={player.avatar} alt={player.name} />
                                                <AvatarFallback>{player.name.charAt(0)}</AvatarFallback>
                                            </Avatar>
                                            <div>
                                                <p className="font-semibold">{player.name}</p>
                                                <Badge variant="outline" className="border-destructive text-destructive">{t('room.status.left')}</Badge>
                                            </div>
                                        </div>
                                        <DoorOpen className="w-5 h-5 text-muted-foreground" />
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                );
            })()}
            <DialogFooter className="justify-center">
                <Button 
                    onClick={handleBackToLobby}
                    className="bg-primary hover:bg-primary/90 mt-4 w-full"
                >
                    {t('room.back_to_lobby_button')}
                </Button>
            </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}