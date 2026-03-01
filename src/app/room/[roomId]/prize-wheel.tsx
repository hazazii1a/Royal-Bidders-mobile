
'use client';

import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Gift, Loader2 } from 'lucide-react';
import { useLocalization } from '@/hooks/useLocalization';
import { useSound } from '@/hooks/useSound';

interface PrizeWheelProps {
  prize: number;
  spinning: boolean;
  winnerName: string;
}

const PrizeWheel: React.FC<PrizeWheelProps> = ({ prize, spinning, winnerName }) => {
  const { t } = useLocalization();
  const { playSound } = useSound();
  const wasSpinning = useRef(spinning);

  useEffect(() => {
    if (wasSpinning.current && !spinning) {
      if (prize > 0) {
        playSound('prize');
      } else {
        playSound('lose');
      }
    }
    wasSpinning.current = spinning;
  }, [spinning, prize, playSound]);

  return (
    <div className="grid place-items-center h-64 w-full">
      <AnimatePresence mode="wait">
        {spinning ? (
          <motion.div
            key="spinning"
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ duration: 0.5 }}
            className="text-center flex flex-col items-center justify-center space-y-4 [grid-area:1/1]"
          >
            <h2 className="text-2xl text-muted-foreground font-headline">{t('room.wheel_won_pot', {name: winnerName})}</h2>
            <h3 className="text-3xl font-bold text-accent font-headline">{t('room.wheel_bonus')}</h3>
            <Loader2 className="h-24 w-24 text-primary animate-spin" />
          </motion.div>
        ) : (
           <motion.div
             key="result"
             initial={{ opacity: 0, scale: 0.5 }}
             animate={{ opacity: 1, scale: 1 }}
             transition={{ type: 'spring', duration: 0.5 }}
             className="text-center flex flex-col items-center justify-center space-y-2 [grid-area:1/1]"
           >
             <Gift className="h-20 w-20 text-accent" />
             <h2 className="text-2xl font-bold text-foreground font-headline">
               {t('room.wheel_prize_title')}
             </h2>
             <p className="text-5xl font-bold text-primary">${prize.toLocaleString()}</p>
           </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default PrizeWheel;
