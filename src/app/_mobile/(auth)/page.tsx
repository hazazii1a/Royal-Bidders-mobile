
'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { GameIcon } from '@/components/game-icon';
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { auth, db } from '@/lib/firebase';
import { GoogleAuthProvider, FacebookAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult } from 'firebase/auth';
import { useToast } from '@/hooks/use-toast';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from '@/components/ui/dialog';
import { HelpCircle } from 'lucide-react';
import { useLocalization } from '@/hooks/useLocalization';

const GoogleIcon = () => (
  <svg className="me-2 h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
    <path d="M12 5.16c1.56 0 2.95.54 4.04 1.58l3.11-3.11C17.45 1.99 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    <path d="M1 1h22v22H1z" fill="none"/>
  </svg>
);

const FacebookIcon = () => (
  <svg className="me-2 h-5 w-5" viewBox="0 0 24 24" fill="currentColor" color="#1877F2">
    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
  </svg>
);

export default function LoginPage() {
  const [nickname, setNickname] = useState('');
  const router = useRouter();
  const { toast } = useToast();
  const { t } = useLocalization();

  // Always use redirect on mobile (this page is only shown on mobile)
  const isMobile = true;

  useEffect(() => {
    getRedirectResult(auth).then(async (result) => {
      if (!result?.user) return;
      const user = result.user;
      const userRef = doc(db, 'users', user.uid);
      const userSnap = await getDoc(userRef);
      let playerTag: string;
      if (userSnap.exists()) {
        playerTag = userSnap.data().playerTag;
      } else {
        playerTag = `#Player${String(Math.floor(Math.random() * 900000) + 100000)}`;
        await setDoc(userRef, { uid: user.uid, displayName: user.displayName, email: user.email, photoURL: user.photoURL, playerTag });
      }
      const displayName = (user.displayName || 'New Player').slice(0, 8);
      const avatarUrl = user.photoURL;
      router.push(`/lobby?nickname=${encodeURIComponent(displayName)}&playerId=${user.uid}&playerTag=${encodeURIComponent(playerTag)}${avatarUrl ? `&avatar=${encodeURIComponent(avatarUrl)}` : ''}`);
    }).catch(() => {});
  }, [router]);

  const handleFacebookSignIn = async () => {
    const provider = new FacebookAuthProvider();
    try {
      if (isMobile) {
        await signInWithRedirect(auth, provider);
        return;
      }
      const result = await signInWithPopup(auth, provider);
      const user = result.user;
      
      const userRef = doc(db, 'users', user.uid);
      const userSnap = await getDoc(userRef);
      
      let playerTag: string;
      let userData;

      if (userSnap.exists()) {
        userData = userSnap.data();
        playerTag = userData.playerTag;
        if (userData.displayName !== user.displayName || userData.photoURL !== user.photoURL) {
          await updateDoc(userRef, {
            displayName: user.displayName,
            photoURL: user.photoURL,
          });
        }
      } else {
        playerTag = `#Player${String(Math.floor(Math.random() * 900000) + 100000)}`;
        userData = {
          uid: user.uid,
          displayName: user.displayName,
          email: user.email,
          photoURL: user.photoURL,
          playerTag: playerTag,
        };
        await setDoc(userRef, userData);
      }

      const displayName = (user.displayName || 'New Player').slice(0, 8);
      const avatarUrl = user.photoURL;

      router.push(
        `/lobby?nickname=${encodeURIComponent(
          displayName
        )}&playerId=${user.uid}&playerTag=${encodeURIComponent(playerTag)}${
          avatarUrl ? `&avatar=${encodeURIComponent(avatarUrl)}` : ''
        }`
      );
    } catch (error: any) {
      if (error.code === 'auth/popup-closed-by-user') {
        console.log('Sign-in popup closed by user.');
        return;
      }
      if (error.code === 'auth/account-exists-with-different-credential') {
        toast({
            title: "Account Exists",
            description: "An account with this email already exists. Please sign in with the original method you used.",
            variant: "destructive",
        });
        return;
      }
      console.error("Error during Facebook sign-in:", error);
      toast({
        title: "Sign-In Error",
        description: "Could not sign in with Facebook. Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleGoogleSignIn = async () => {
    const provider = new GoogleAuthProvider();
    try {
      if (isMobile) {
        await signInWithRedirect(auth, provider);
        return;
      }
      const result = await signInWithPopup(auth, provider);
      const user = result.user;
      
      const userRef = doc(db, 'users', user.uid);
      const userSnap = await getDoc(userRef);
      
      let playerTag: string;
      let userData;

      if (userSnap.exists()) {
        userData = userSnap.data();
        playerTag = userData.playerTag;
        if (userData.displayName !== user.displayName || userData.photoURL !== user.photoURL) {
          await updateDoc(userRef, {
            displayName: user.displayName,
            photoURL: user.photoURL,
          });
        }
      } else {
        playerTag = `#Player${String(Math.floor(Math.random() * 900000) + 100000)}`;
        userData = {
          uid: user.uid,
          displayName: user.displayName,
          email: user.email,
          photoURL: user.photoURL,
          playerTag: playerTag,
        };
        await setDoc(userRef, userData);
      }

      const displayName = (user.displayName || 'New Player').slice(0, 8);
      const avatarUrl = user.photoURL;

      router.push(
        `/lobby?nickname=${encodeURIComponent(
          displayName
        )}&playerId=${user.uid}&playerTag=${encodeURIComponent(playerTag)}${
          avatarUrl ? `&avatar=${encodeURIComponent(avatarUrl)}` : ''
        }`
      );
    } catch (error: any) {
      if (error.code === 'auth/popup-closed-by-user') {
        console.log('Sign-in popup closed by user.');
        return;
      }
       if (error.code === 'auth/account-exists-with-different-credential') {
        toast({
            title: "Account Exists",
            description: "An account with this email already exists. Please sign in with the original method you used.",
            variant: "destructive",
        });
        return;
      }
      console.error("Error during Google sign-in:", error);
      toast({
        title: "Sign-In Error",
        description: "Could not sign in with Google. Please try again.",
        variant: "destructive",
      });
    }
  };

  const handlePlayAsGuest = () => {
    if (!nickname.trim()) return;
    const playerId = `player_${Math.random().toString(36).substring(2, 9)}`;
    router.push(`/lobby?nickname=${encodeURIComponent(nickname)}&playerId=${playerId}`);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && nickname.trim()) {
      handlePlayAsGuest();
    }
  }

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-background px-4 py-6">
      <div className="w-full max-w-md">
        <Card className="relative border-2 border-primary/50 shadow-lg shadow-primary/20">
          <CardHeader className="items-center px-6 pt-8 pb-3 sm:px-8 sm:pt-12 sm:pb-4">
            <GameIcon className="h-28 w-56 sm:h-40 sm:w-80 text-primary" />
          </CardHeader>
          <CardContent className="space-y-4 px-6 pb-6 sm:px-8 sm:pb-8">
            <Button onClick={handleGoogleSignIn} variant="outline" className="w-full h-12 text-base sm:text-lg bg-white text-black hover:bg-gray-100">
              <GoogleIcon />
              {t('login.google_signin')}
            </Button>
            <Button onClick={handleFacebookSignIn} variant="outline" className="w-full h-12 text-base sm:text-lg bg-white text-black hover:bg-gray-100">
              <FacebookIcon />
              {t('login.facebook_signin')}
            </Button>
            
            <div className="relative py-2">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-card px-2 text-muted-foreground">
                  {t('login.guest_prompt')}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="nickname">{t('login.nickname_label')}</Label>
              <Input
                id="nickname"
                placeholder={t('login.nickname_placeholder')}
                value={nickname}
                onChange={(e) => setNickname(e.target.value.slice(0, 8))}
                onKeyDown={handleKeyDown}
                maxLength={8}
              />
            </div>

            <Button
              className="w-full h-12 text-base sm:text-lg bg-primary hover:bg-primary/90"
              onClick={handlePlayAsGuest}
              disabled={!nickname.trim()}
            >
              {t('login.play_guest_button')}
            </Button>
            
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="link" className="w-full mt-2 text-muted-foreground">
                  <HelpCircle className="me-2 h-4 w-4" />
                  {t('login.how_to_play')}
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-md bg-background border-primary">
                <DialogHeader>
                  <DialogTitle className="font-headline text-2xl text-accent">{t('login.rules_title')}</DialogTitle>
                  <DialogDescription>
                    {t('login.rules_description')}
                  </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4 max-h-[60vh] overflow-y-auto pe-4 text-sm">
                    <h3 className="font-headline text-lg text-accent">{t('login.rules_goal_title')}</h3>
                    <p className="text-muted-foreground">
                        {t('login.rules_goal_text')}
                    </p>

                    <h3 className="font-headline text-lg text-accent">{t('login.rules_strength_title')}</h3>
                    <p className="text-muted-foreground">
                        {t('login.rules_strength_text')}
                    </p>
                    <ul className="list-disc ps-5 space-y-2 text-muted-foreground">
                        <li>
                            <span className="font-bold text-foreground">{t('login.rules_strength_quads')}</span> {t('login.rules_strength_quads_desc')}
                            <br />
                            <span className="text-xs"> (e.g., Q, Q, Q, Q)</span>
                        </li>
                        <li>
                            <span className="font-bold text-foreground">{t('login.rules_strength_trips')}</span> {t('login.rules_strength_trips_desc')}
                            <br />
                            <span className="text-xs"> (e.g., J, J, J, 8)</span>
                        </li>
                        <li>
                            <span className="font-bold text-foreground">{t('login.rules_strength_two_pair')}</span> {t('login.rules_strength_two_pair_desc')}
                            <br />
                            <span className="text-xs"> (e.g., K, K, 7, 7)</span>
                        </li>
                        <li>
                            <span className="font-bold text-foreground">{t('login.rules_strength_one_pair')}</span> {t('login.rules_strength_one_pair_desc')}
                            <br />
                            <span className="text-xs"> (e.g., A, A, K, 9)</span>
                        </li>
                        <li>
                            <span className="font-bold text-foreground">{t('login.rules_strength_high_card')}</span> {t('login.rules_strength_high_card_desc')}
                        </li>
                    </ul>

                    <h3 className="font-headline text-lg text-accent">{t('login.rules_tiebreaker_title')}</h3>
                    <p className="text-muted-foreground">
                        {t('login.rules_tiebreaker_text')}
                    </p>
                    <ul className="list-disc ps-5 space-y-2 text-muted-foreground mt-2">
                        <li>
                            <span className="font-bold text-foreground">{t('login.rules_tiebreaker_sets')}</span> {t('login.rules_tiebreaker_sets_desc')}
                        </li>
                        <li>
                            <span className="font-bold text-foreground">{t('login.rules_tiebreaker_two_pair')}</span> {t('login.rules_tiebreaker_two_pair_desc')}
                            <br />
                            <span className="text-xs"> (e.g., A,A,8,8 beats K,K,Q,Q. And K,K,J,J beats K,K,9,9).</span>
                        </li>
                        <li>
                            <span className="font-bold text-foreground">{t('login.rules_tiebreaker_one_pair')}</span> {t('login.rules_tiebreaker_one_pair_desc')}
                            <br />
                            <span className="text-xs"> (e.g., Hand 1: A,A,K,Q. Hand 2: A,A,K,9. Both have a pair of Aces and a King kicker. Hand 1 wins because its final kicker, Q, is higher than Hand 2's 9).</span>
                        </li>
                    </ul>

                    <h3 className="font-headline text-lg text-accent">{t('login.rules_flow_title')}</h3>
                    <p className="text-muted-foreground">
                        {t('login.rules_flow_text')}
                    </p>
                </div>
              </DialogContent>
            </Dialog>

          </CardContent>
        </Card>
      </div>
    </main>
  );
}
