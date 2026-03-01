
'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Badge } from '@/components/ui/badge';
import { Users, LogOut, Crown, UserPlus, Loader2, Send, Check, X, Hourglass, Settings } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { doc, setDoc, getDoc, updateDoc, arrayUnion, arrayRemove, collection, query, where, getDocs, onSnapshot, writeBatch } from 'firebase/firestore';
import { db, auth } from '@/lib/firebase';
import { signOut } from 'firebase/auth';
import type { Player, Room, Invitation } from '@/types';
import { useToast } from '@/hooks/use-toast';
import { useLocalization } from '@/hooks/useLocalization';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { useSound } from '@/hooks/useSound';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { RadioGroup as RadioGroupPrimitive, RadioGroupItem } from '@/components/ui/radio-group';

const persistentRoomsConfig: Omit<Room, 'players' | 'status' | 'currentRound' | 'pot' | 'currentPlayerIndex' | 'creatorId' >[] = [
  // 4 Player Rooms
  { id: 'P4R10', name: '4 Players, 10 Rounds', maxPlayers: 4, totalRounds: 10, visibility: 'public', isPersistent: true },
  { id: 'P4R20', name: '4 Players, 20 Rounds', maxPlayers: 4, totalRounds: 20, visibility: 'public', isPersistent: true },
  { id: 'P4R30', name: '4 Players, 30 Rounds', maxPlayers: 4, totalRounds: 30, visibility: 'public', isPersistent: true },
  { id: 'P4R40', name: '4 Players, 40 Rounds', maxPlayers: 4, totalRounds: 40, visibility: 'public', isPersistent: true },
  { id: 'P4R50', name: '4 Players, 50 Rounds', maxPlayers: 4, totalRounds: 50, visibility: 'public', isPersistent: true },
  // 8 Player Rooms
  { id: 'P8R10', name: '8 Players, 10 Rounds', maxPlayers: 8, totalRounds: 10, visibility: 'public', isPersistent: true },
  { id: 'P8R20', name: '8 Players, 20 Rounds', maxPlayers: 8, totalRounds: 20, visibility: 'public', isPersistent: true },
  { id: 'P8R30', name: '8 Players, 30 Rounds', maxPlayers: 8, totalRounds: 30, visibility: 'public', isPersistent: true },
  { id: 'P8R40', name: '8 Players, 40 Rounds', maxPlayers: 8, totalRounds: 40, visibility: 'public', isPersistent: true },
  { id: 'P8R50', name: '8 Players, 50 Rounds', maxPlayers: 8, totalRounds: 50, visibility: 'public', isPersistent: true },
];

export default function LobbyPage() {
  const [pseudonym, setPseudonym] = useState('');
  const [playerId, setPlayerId] = useState('');
  const [playerTag, setPlayerTag] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [publicRooms, setPublicRooms] = useState<Room[]>([]);
  const [persistentRooms, setPersistentRooms] = useState<Room[]>([]);

  // Social States
  const [friends, setFriends] = useState<any[]>([]);
  const [pendingRequests, setPendingRequests] = useState<any[]>([]);
  const [sentRequests, setSentRequests] = useState<any[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [isSocialLoading, setIsSocialLoading] = useState(true);
  const [friendToRemove, setFriendToRemove] = useState<any | null>(null);
  
  const [friendTag, setFriendTag] = useState('');
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const { t, dir } = useLocalization();

  const isAuthenticated = playerId && playerTag;

  const getActiveCount = (room: Room) => (room.players || []).filter(p => p.status !== 'Left' && p.status !== 'Spectating').length;


  useEffect(() => {
    const initializePersistentRooms = async () => {
      const batch = writeBatch(db);
      const roomRefs = persistentRoomsConfig.map(config => doc(db, 'rooms', config.id));
      const roomDocs = await Promise.all(roomRefs.map(ref => getDoc(ref)));

      roomDocs.forEach((docSnapshot, index) => {
        if (!docSnapshot.exists()) {
          const config = persistentRoomsConfig[index];
          const newRoom: Room = {
            ...config,
            players: [],
            status: 'Waiting',
            currentRound: 0,
            pot: 0,
            currentPlayerIndex: 0,
            creatorId: 'system',
            finishedAt: null,
          };
          batch.set(docSnapshot.ref, newRoom);
        }
      });
      await batch.commit();
    };

    initializePersistentRooms();
  }, []);

  useEffect(() => {
    const nickname = searchParams.get('nickname');
    const pId = searchParams.get('playerId');
    const avatar = searchParams.get('avatar');
    const tag = searchParams.get('playerTag');

    if (nickname) setPseudonym(nickname);
    if (pId) setPlayerId(pId);
    if (tag) setPlayerTag(tag);
    
    if (avatar) {
      setAvatarUrl(avatar);
    } else if (nickname) {
      const randomColor = Math.floor(Math.random() * 16777215).toString(16).padStart(6, '0');
      const url = `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(nickname)}&backgroundType=gradientLinear&backgroundColor=${randomColor}`;
      setAvatarUrl(url);
    }
  }, [searchParams]);
  
  useEffect(() => {
    const q = query(
      collection(db, 'rooms'),
      where('visibility', '==', 'public')
    );

    const unsubscribe = onSnapshot(q, (querySnapshot) => {
      const allPublicRooms: Room[] = [];
      querySnapshot.forEach((doc) => {
        allPublicRooms.push({ id: doc.id, ...doc.data() } as Room);
      });

      // Auto-cleanup stuck persistent rooms (safety for closed tabs / mobile browsers)
      const now = Date.now();
      allPublicRooms.forEach((room) => {
        if (!room.isPersistent) return;
        const roomRef = doc(db, 'rooms', room.id);

        if (room.status === 'Finished') {
          const finishedAt = room.finishedAt ?? null;

          // Stamp finishedAt once for legacy docs
          if (finishedAt == null) {
            updateDoc(roomRef, { finishedAt: now }).catch(() => {});
            return;
          }

          // Force-reset if it's been finished for a while
          if (now - finishedAt > 60000) {
            updateDoc(roomRef, {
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
            }).catch(() => {});
          }
        } else if (room.status === 'Waiting') {
          // If room is waiting but has only Left/Spectating players, wipe them
          if (getActiveCount(room) === 0 && (room.players?.length || 0) > 0) {
            updateDoc(roomRef, { players: [] }).catch(() => {});
          }
        }
      });


      const userCreated = allPublicRooms.filter(room => !room.isPersistent && getActiveCount(room) < room.maxPlayers && room.status === 'Waiting');
      const persistent = allPublicRooms.filter(room => room.isPersistent);

      setPublicRooms(userCreated);
      setPersistentRooms(persistent);
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !playerId) return;

    setIsSocialLoading(true);
    const userRef = doc(db, 'users', playerId);
    const unsubscribe = onSnapshot(userRef, async (userSnap) => {
        if (userSnap.exists()) {
            const userData = userSnap.data();
            
            const fetchUserList = async (ids: string[]) => {
                if (!ids || ids.length === 0) return [];
                const userPromises = ids.map(id => getDoc(doc(db, 'users', id)));
                const userDocs = await Promise.all(userPromises);
                return userDocs.filter(doc => doc.exists()).map(doc => ({ id: doc.id, ...doc.data() }));
            };

            setFriends(await fetchUserList(userData.friends || []));
            setPendingRequests(await fetchUserList(userData.pendingFriendRequests || []));
            setSentRequests(await fetchUserList(userData.sentFriendRequests || []));
            setInvitations(userData.invitations || []);
        }
        setIsSocialLoading(false);
    }, (error) => {
        console.error("Error with user snapshot:", error);
        toast({ title: "Error", description: "Could not load your social data in real-time.", variant: "destructive" });
        setIsSocialLoading(false);
    });

    return () => unsubscribe(); // Cleanup listener on component unmount

  }, [isAuthenticated, playerId, toast]);
  
  const handleLogout = async () => {
    try {
      await signOut(auth);
      router.push('/');
    } catch (error) {
      console.error("Error signing out:", error);
      toast({
        title: t('common.error'),
        description: t('lobby.toast.logout_error'),
        variant: "destructive",
      });
    }
  };
  
  const handleJoinRoom = async (roomId: string) => {
    if (!roomId || !pseudonym || !playerId) {
      toast({ title: t('common.error'), description: t('lobby.toast.missing_info'), variant: 'destructive' });
      return;
    }

    const roomRef = doc(db, 'rooms', roomId);
    const roomSnap = await getDoc(roomRef);

    if (!roomSnap.exists()) {
      toast({ title: t('common.error'), description: t('lobby.toast.room_not_found', { code: roomId }), variant: 'destructive' });
      return;
    }

    const roomData = roomSnap.data() as Room;

    if (roomData.status === 'Finished' && !roomData.isPersistent) {
      toast({ title: t('common.error'), description: t('lobby.toast.game_finished'), variant: 'destructive' });
      return;
    }
    
    if (roomData.status === 'Playing' && !roomData.players.some(p => p.id === playerId)) {
      toast({ title: t('common.error'), description: t('lobby.toast.game_in_progress'), variant: 'destructive' });
      return;
    }

    const activeCount = roomData.players.filter(p => p.status !== 'Left' && p.status !== 'Spectating').length;
    const alreadyInRoom = roomData.players.some(p => p.id === playerId && p.status !== 'Left' && p.status !== 'Spectating');

    if (activeCount >= roomData.maxPlayers && !alreadyInRoom) {
      toast({ title: t('common.error'), description: t('lobby.toast.room_full'), variant: 'destructive' });
      return;
    }

    if (!roomData.players.some(p => p.id === playerId)) {
      const newPlayer: Player = {
        id: playerId,
        name: pseudonym,
        avatar: avatarUrl,
        balance: 500000,
        hand: [],
        status: 'Waiting',
        currentBid: 0,
      };
      
      if (playerTag) {
        newPlayer.playerTag = playerTag;
      }
      
      const newPlayerList = [...roomData.players, newPlayer];
      
      const updates: Partial<Room> = {
          players: arrayUnion(newPlayer)
      };

      if (roomData.visibility === 'public' && !roomData.isPersistent && (activeCount + 1) === roomData.maxPlayers) {
          updates.visibility = 'private';
      }

      await updateDoc(roomRef, updates);
    }

    router.push(`/room/${roomId}?nickname=${pseudonym}&playerId=${playerId}`);
  }

  const handleJoinWithCode = async (event: React.FormEvent) => {
    event.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (code.length !== 6) {
      toast({ title: t('common.error'), description: t('lobby.toast.invalid_code'), variant: 'destructive' });
      return;
    }
    handleJoinRoom(code);
  };

  const handleAddFriend = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!friendTag || !playerId) {
      toast({ title: t('common.error'), description: t('lobby.social.toast.error_friend_tag_empty'), variant: 'destructive' });
      return;
    }
    if (friendTag === playerTag) {
      toast({ title: t('common.error'), description: t('lobby.social.toast.error_add_self'), variant: 'destructive' });
      return;
    }

    if (friends.some(f => f.playerTag === friendTag)) {
        toast({ title: t('lobby.social.toast.error_already_friends_title'), description: t('lobby.social.toast.error_already_friends_desc') });
        return;
    }
    if (sentRequests.some(f => f.playerTag === friendTag)) {
        toast({ title: t('lobby.social.toast.error_request_sent_title'), description: t('lobby.social.toast.error_request_sent_desc') });
        return;
    }
    if (pendingRequests.some(f => f.playerTag === friendTag)) {
        toast({ title: t('lobby.social.toast.error_request_pending_title'), description: t('lobby.social.toast.error_request_pending_desc') });
        return;
    }

    const usersRef = collection(db, 'users');
    const q = query(usersRef, where('playerTag', '==', friendTag));
    const querySnapshot = await getDocs(q);

    if (querySnapshot.empty) {
      toast({ title: t('common.error'), description: t('lobby.social.toast.error_player_not_found', { friendTag }), variant: 'destructive' });
      return;
    }

    const friendDoc = querySnapshot.docs[0];
    const friendId = friendDoc.id;
    const friendData = friendDoc.data();

    const userRef = doc(db, 'users', playerId);
    const friendRef = doc(db, 'users', friendId);

    await updateDoc(userRef, { sentFriendRequests: arrayUnion(friendId) });
    await updateDoc(friendRef, { pendingFriendRequests: arrayUnion(playerId) });
    
    setSentRequests(prev => [...prev, { id: friendId, ...friendData }]);
    setFriendTag('');
    toast({ title: t('lobby.social.toast.friend_request_sent_title'), description: t('lobby.social.toast.friend_request_sent_desc') });
  };
  
  const handleAcceptRequest = async (requester: any) => {
    if (!playerId) return;

    const requesterId = requester.id;
    const userRef = doc(db, 'users', playerId);
    const requesterRef = doc(db, 'users', requesterId);

    await updateDoc(userRef, { friends: arrayUnion(requesterId), pendingFriendRequests: arrayRemove(requesterId) });
    await updateDoc(requesterRef, { friends: arrayUnion(playerId), sentFriendRequests: arrayRemove(playerId) });

    setPendingRequests(prev => prev.filter(req => req.id !== requesterId));
    setFriends(prev => [...prev, requester]);

    toast({ title: t('lobby.social.toast.friend_added_title'), description: t('lobby.social.toast.friend_added_desc', { displayName: requester.displayName }) });
  };

  const handleDeclineRequest = async (requester: any) => {
    if (!playerId) return;

    const requesterId = requester.id;
    const userRef = doc(db, 'users', playerId);
    const requesterRef = doc(db, 'users', requesterId);

    await updateDoc(userRef, { pendingFriendRequests: arrayRemove(requesterId) });
    await updateDoc(requesterRef, { sentFriendRequests: arrayRemove(playerId) });

    setPendingRequests(prev => prev.filter(req => req.id !== requesterId));

    toast({ title: t('lobby.social.toast.request_declined_title'), description: t('lobby.social.toast.request_declined_desc', { displayName: requester.displayName }), variant: "destructive" });
  };
  
  const handleRemoveFriend = async (friendToRemove: any) => {
    if (!playerId || !friendToRemove) return;

    const userRef = doc(db, 'users', playerId);
    const friendRef = doc(db, 'users', friendToRemove.id);

    try {
        await updateDoc(userRef, { friends: arrayRemove(friendToRemove.id) });
        await updateDoc(friendRef, { friends: arrayRemove(playerId) });

        setFriends(prev => prev.filter(f => f.id !== friendToRemove.id));
        toast({ title: t('lobby.social.toast.friend_removed_title'), description: t('lobby.social.toast.friend_removed_desc') });
    } catch (error) {
        console.error("Error removing friend:", error);
        toast({ title: t('common.error'), description: "Could not remove friend. Please try again.", variant: "destructive" });
    } finally {
        setFriendToRemove(null);
    }
  };

  const handleDeclineInvite = async (invite: Invitation) => {
    if (!playerId) return;
    const userRef = doc(db, 'users', playerId);
    await updateDoc(userRef, {
      invitations: arrayRemove(invite)
    });
    toast({ title: t('lobby.social.toast.invite_declined_title'), description: t('lobby.social.toast.invite_declined_desc', { roomName: invite.roomName }) });
  };

  const handleAcceptInvite = async (invite: Invitation) => {
      if (!playerId || !pseudonym) {
          toast({ title: t('common.error'), description: t('lobby.social.toast.cannot_accept_no_info'), variant: 'destructive' });
          return;
      }
  
      const roomRef = doc(db, 'rooms', invite.roomId);
      const roomSnap = await getDoc(roomRef);
  
      if (!roomSnap.exists()) {
          toast({ title: t('common.error'), description: t('lobby.social.toast.room_does_not_exist'), variant: 'destructive' });
          // Directly remove the invite without calling handleDeclineInvite, to prevent a second toast.
          const userRef = doc(db, 'users', playerId);
          await updateDoc(userRef, { invitations: arrayRemove(invite) });
          return;
      }
      
      const roomData = roomSnap.data() as Room;
  
      if (roomData.status === 'Finished') {
        toast({ title: t('common.error'), description: t('lobby.toast.game_finished'), variant: 'destructive' });
        const userRef = doc(db, 'users', playerId);
        await updateDoc(userRef, { invitations: arrayRemove(invite) });
        return;
      }

    const activeCount = roomData.players.filter(p => p.status !== 'Left' && p.status !== 'Spectating').length;
    const alreadyInRoom = roomData.players.some(p => p.id === playerId && p.status !== 'Left' && p.status !== 'Spectating');

    if (activeCount >= roomData.maxPlayers && !alreadyInRoom) {
          toast({ title: t('common.error'), description: t('lobby.toast.room_full'), variant: 'destructive' });
          return;
      }
  
      const userRef = doc(db, 'users', playerId);
      await updateDoc(userRef, { invitations: arrayRemove(invite) });
  
      if (!roomData.players.some(p => p.id === playerId)) {
          const newPlayer: Player = {
              id: playerId,
              name: pseudonym,
              avatar: avatarUrl,
              balance: 500000,
              hand: [],
              status: 'Waiting',
              currentBid: 0,
          };
          if (playerTag) {
            newPlayer.playerTag = playerTag;
          }
          await updateDoc(roomRef, {
              players: arrayUnion(newPlayer),
          });
      }
  
      router.push(`/room/${invite.roomId}?nickname=${pseudonym}&playerId=${playerId}&playerTag=${playerTag}&avatar=${avatarUrl}`);
  };

  function SettingsDialog() {
    const { isSoundEnabled, setIsSoundEnabled } = useSound();
    return (
      <DialogContent className="sm:max-w-md bg-background border-primary">
        <DialogHeader>
          <DialogTitle className="font-headline text-2xl text-accent">{t('lobby.settings.title')}</DialogTitle>
          <DialogDescription>{t('lobby.settings.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-6 py-4">
          <div className="flex items-center justify-between rounded-lg border p-3 shadow-sm">
              <div className="space-y-0.5">
                  <Label className="font-semibold">{t('lobby.settings.sound_label')}</Label>
                  <p className="text-xs text-muted-foreground">{t('lobby.settings.sound_description')}</p>
              </div>
              <Switch
                  checked={isSoundEnabled}
                  onCheckedChange={setIsSoundEnabled}
              />
          </div>
          <div className="space-y-2">
            <LanguageSwitcher />
          </div>
        </div>
      </DialogContent>
    );
  }

  function RemoveFriendDialog() {
    return (
      <AlertDialog open={!!friendToRemove} onOpenChange={(open) => !open && setFriendToRemove(null)}>
        <AlertDialogContent className="bg-background border-primary">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('lobby.social.remove_friend_dialog_title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('lobby.social.remove_friend_dialog_desc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setFriendToRemove(null)}>{t('lobby.social.remove_friend_dialog_cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              onClick={() => handleRemoveFriend(friendToRemove)}
            >
              {t('lobby.social.remove_friend_dialog_confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  function AddFriendDialog() {
    return (
      <Dialog>
        <DialogTrigger asChild>
          <Button className="w-full">
            <UserPlus className="me-2 h-5 w-5" />
            {t('lobby.social.add_friend_button')}
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-[425px] bg-background border-primary">
          <form onSubmit={handleAddFriend}>
            <DialogHeader>
              <DialogTitle className="font-headline text-2xl text-accent">{t('lobby.social.add_friend_dialog_title')}</DialogTitle>
              <DialogDescription>
                {t('lobby.social.add_friend_dialog_desc')}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="friendTag" className="text-end">
                  {t('lobby.social.player_tag_label')}
                </Label>
                <Input id="friendTag" value={friendTag} onChange={(e) => setFriendTag(e.target.value)} className="col-span-3" />
              </div>
            </div>
            <DialogFooter>
              <Button type="submit" className="bg-primary hover:bg-primary/90">
                <Send className="me-2 h-4 w-4" />
                {t('lobby.social.send_request_button')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    );
  }

  function CreateRoomDialog() {
    const [roomName, setRoomName] = useState("The High Stakes Club");
    const [maxPlayers, setMaxPlayers] = useState("8");
    const [totalRounds, setTotalRounds] = useState("10");
    const [visibility, setVisibility] = useState<'public' | 'private'>('private');

    const handleCreateRoom = async (event: React.FormEvent) => {
      event.preventDefault();
      if (!pseudonym || !playerId) {
        toast({ title: t('common.error'), description: t('lobby.toast.player_info_not_set'), variant: 'destructive' });
        return;
      }

      const newRoomId = Math.random().toString(36).substring(2, 8).toUpperCase();
      
      const hostPlayer: Player = {
        id: playerId,
        name: pseudonym,
        avatar: avatarUrl,
        balance: 500000,
        hand: [],
        status: 'Waiting',
        currentBid: 0,
      };

      if (playerTag) {
        hostPlayer.playerTag = playerTag;
      }

      const newRoom: Room = {
        id: newRoomId,
        name: roomName,
        players: [hostPlayer],
        maxPlayers: parseInt(maxPlayers),
        totalRounds: parseInt(totalRounds),
        currentRound: 0,
        status: 'Waiting',
        creatorId: playerId,
        pot: 0,
        currentPlayerIndex: 0,
        visibility: visibility,
      };

      const roomRef = doc(db, "rooms", newRoomId);
      await setDoc(roomRef, newRoom);

      router.push(`/room/${newRoomId}?nickname=${pseudonym}&playerId=${playerId}`);
    };

    return (
      <Dialog>
        <DialogTrigger asChild>
          <Button className="w-full text-lg h-12 bg-accent text-accent-foreground hover:bg-accent/90">
            <Crown className="me-2 h-5 w-5" />
            {t('lobby.create_room_button')}
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-[425px] bg-background border-primary">
          <form onSubmit={handleCreateRoom}>
            <DialogHeader>
              <DialogTitle className="font-headline text-2xl text-accent">{t('lobby.create_dialog_title')}</DialogTitle>
              <DialogDescription>
                {t('lobby.create_dialog_desc')}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="name" className="text-end">
                  {t('lobby.create_dialog_room_name')}
                </Label>
                <Input id="name" value={roomName} onChange={(e) => setRoomName(e.target.value)} className="col-span-3" />
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="players" className="text-end">
                  {t('lobby.create_dialog_players')}
                </Label>
                <Select value={maxPlayers} onValueChange={setMaxPlayers}>
                  <SelectTrigger className="col-span-3">
                    <SelectValue placeholder={t('lobby.create_dialog_players_placeholder')} />
                  </SelectTrigger>
                  <SelectContent>
                    {[4, 5, 6, 7, 8].map(num => (
                      <SelectItem key={num} value={String(num)}>{num} {t('common.players')}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="rounds" className="text-end">
                  {t('lobby.create_dialog_rounds')}
                </Label>
                <Select value={totalRounds} onValueChange={setTotalRounds}>
                  <SelectTrigger className="col-span-3">
                    <SelectValue placeholder={t('lobby.create_dialog_rounds_placeholder')} />
                  </SelectTrigger>
                  <SelectContent>
                    {[10, 20, 30, 40, 50].map(num => (
                      <SelectItem key={num} value={String(num)}>{num} {t('common.rounds')}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-end">{t('lobby.create_dialog_visibility')}</Label>
                <RadioGroupPrimitive
                  defaultValue="private"
                  className="col-span-3 flex gap-4"
                  onValueChange={(value: 'public' | 'private') => setVisibility(value)}
                >
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="private" id="r-private" />
                    <Label htmlFor="r-private">{t('lobby.create_dialog_private')}</Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="public" id="r-public" />
                    <Label htmlFor="r-public">{t('lobby.create_dialog_public')}</Label>
                  </div>
                </RadioGroupPrimitive>
              </div>
            </div>
            <DialogFooter>
              <Button type="submit" className="bg-primary hover:bg-primary/90">{t('lobby.create_dialog_submit')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    );
  }

  const PlayerInfoBlock = () => (
    <Dialog>
      <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          dir={dir}
          className={cn(
            "flex items-center gap-4 focus:outline-none",
            dir === 'rtl' ? "text-right" : "text-left"
          )}
        >
          <Avatar className="cursor-pointer">
            <AvatarImage src={avatarUrl} alt="Player" />
            <AvatarFallback>{pseudonym ? pseudonym.charAt(0) : 'P'}</AvatarFallback>
          </Avatar>
          <div>
            <p className="font-bold">{pseudonym}</p>
            {playerTag ? (
              <p className="text-sm text-accent font-mono">{playerTag}</p>
            ) : (
              <p className="text-sm text-muted-foreground">{t('lobby.anonymous')}</p>
            )}
          </div>
        </button>
      </DropdownMenuTrigger>

        <DropdownMenuContent
          align={dir === 'rtl' ? 'end' : 'start'}
          className={cn(
            "bg-background border-primary min-w-[12rem]",
            dir === 'rtl' ? "text-right" : "text-left"
          )}
        >
          <DropdownMenuLabel>{t('lobby.menu.title')}</DropdownMenuLabel>
          <DropdownMenuSeparator />

          <DialogTrigger asChild>
            <DropdownMenuItem
              className={cn(
                "flex items-center",
                dir === 'rtl' ? "flex-row-reverse justify-start" : "justify-start"
              )}
            >
              <Settings className="ms-2 rtl:ms-0 rtl:me-2 h-4 w-4" />
              <span>{t('lobby.menu.settings')}</span>
            </DropdownMenuItem>
          </DialogTrigger>

          <DropdownMenuItem
            onClick={handleLogout}
            className={cn(
              "flex items-center",
              dir === 'rtl' ? "flex-row-reverse justify-start" : "justify-start"
            )}
          >
            <LogOut className="ms-2 rtl:ms-0 rtl:me-2 h-4 w-4" />
            <span>{t('lobby.menu.logout')}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SettingsDialog />
    </Dialog>
  );

  const LogoBlock = () => (
    <Link href="/" dir="ltr" className={cn("flex items-center gap-2", dir === 'ltr' && 'flex-row-reverse')}>
      <div className="relative h-8 w-8">
        <Image
          src="https://cdn.jsdelivr.net/gh/abdu200h/Royal-Bidders/Rlogo.svg"
          alt="Royal Bidders Logo"
          fill
          priority
        />
      </div>
      <h1 className="font-headline text-2xl text-accent">{t('lobby.title')}</h1>
    </Link>
  );

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header
        className={cn(
          "flex items-center justify-between p-4 border-b border-primary/20 bg-card shadow-md"
        )}
      >
        <PlayerInfoBlock />
        <LogoBlock />
      </header>
      
      <main className="flex-grow p-4 md:p-8">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="md:col-span-2 space-y-8">
              <div>
                  <h2 className="font-headline text-3xl mb-4 text-accent">{t('lobby.new_game_title')}</h2>
                  <Card className="bg-card border-primary/30">
                      <CardHeader>
                          <CardTitle className="font-headline text-xl">{t('lobby.new_game_card_title')}</CardTitle>
                          <CardDescription>{t('lobby.new_game_card_desc')}</CardDescription>
                      </CardHeader>
                      <CardContent>
                      <CreateRoomDialog />
                      </CardContent>
                  </Card>
              </div>
              <div>
                  <h2 className="font-headline text-3xl mb-4 text-accent">{t('lobby.join_code_title')}</h2>
                  <Card className="bg-card border-primary/30">
                      <CardHeader>
                          <CardTitle className="font-headline text-xl">{t('lobby.join_code_card_title')}</CardTitle>
                          <CardDescription>{t('lobby.join_code_card_desc')}</CardDescription>
                      </CardHeader>
                      <CardContent>
                          <form onSubmit={handleJoinWithCode} className="flex gap-2">
                              <Input
                              placeholder={t('lobby.join_code_placeholder')}
                              value={joinCode}
                              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                              maxLength={6}
                              className="flex-grow font-mono tracking-widest text-center"
                              />
                              <Button type="submit" className="bg-primary hover:bg-primary/90">{t('lobby.join_button')}</Button>
                          </form>
                      </CardContent>
                  </Card>
              </div>
          </div>
          <div className="md:col-span-1 space-y-8">
             {isAuthenticated && (
              <div>
                <h2 className="font-headline text-3xl mb-4 text-accent">{t('lobby.social.title')}</h2>
                <Card className="bg-card border-primary/30">
                  <CardHeader>
                    <CardTitle>{t('lobby.social.card_title')}</CardTitle>
                    <CardDescription>{t('lobby.social.card_description')}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Tabs defaultValue="friends">
                      <TabsList className="grid w-full grid-cols-4">
                        <TabsTrigger value="friends">{t('lobby.social.tab_friends')}</TabsTrigger>
                        <TabsTrigger value="requests" className="relative">
                          {t('lobby.social.tab_requests')}
                          {pendingRequests.length > 0 && (
                            <Badge className="absolute -top-2 -right-2 h-5 w-5 justify-center p-0">{pendingRequests.length}</Badge>
                          )}
                        </TabsTrigger>
                        <TabsTrigger value="sent">{t('lobby.social.tab_sent')}</TabsTrigger>
                        <TabsTrigger value="invites" className="relative">
                          {t('lobby.social.tab_invites')}
                          {invitations.length > 0 && (
                            <Badge className="absolute -top-2 -right-2 h-5 w-5 justify-center p-0">{invitations.length}</Badge>
                          )}
                        </TabsTrigger>
                      </TabsList>
                      {isSocialLoading ? (
                        <div className="flex justify-center items-center h-48">
                          <Loader2 className="h-8 w-8 animate-spin" />
                        </div>
                      ) : (
                        <>
                          <TabsContent value="friends" className="mt-4">
                            <div className="space-y-4 max-h-60 overflow-y-auto pe-2">
                              {friends.length > 0 ? friends.map(friend => (
                                <div key={friend.id} className="flex items-center justify-between">
                                  <div className="flex items-center gap-3">
                                    <Avatar>
                                      <AvatarImage src={friend.photoURL} />
                                      <AvatarFallback>{friend.displayName.charAt(0)}</AvatarFallback>
                                    </Avatar>
                                    <div>
                                      <p className="font-semibold">{friend.displayName}</p>
                                      <p className="text-sm text-muted-foreground">{friend.playerTag}</p>
                                    </div>
                                  </div>
                                   <Button size="icon" variant="ghost" className="h-8 w-8 text-red-500 hover:bg-red-500/10 hover:text-red-500" onClick={() => setFriendToRemove(friend)}>
                                    <X className="h-5 w-5" />
                                  </Button>
                                </div>
                              )) : (
                                <p className="text-sm text-muted-foreground text-center py-4">{t('lobby.social.empty_friends')}</p>
                              )}
                            </div>
                          </TabsContent>
                          <TabsContent value="requests" className="mt-4">
                             <div className="space-y-4 max-h-60 overflow-y-auto pe-2">
                              {pendingRequests.length > 0 ? pendingRequests.map(request => (
                                <div key={request.id} className="flex items-center justify-between">
                                  <div className="flex items-center gap-3">
                                    <Avatar>
                                      <AvatarImage src={request.photoURL} />
                                      <AvatarFallback>{request.displayName.charAt(0)}</AvatarFallback>
                                    </Avatar>
                                    <div>
                                      <p className="font-semibold">{request.displayName}</p>
                                      <p className="text-sm text-muted-foreground">{request.playerTag}</p>
                                    </div>
                                  </div>
                                  <div className="flex gap-2">
                                    <Button size="icon" variant="ghost" className="h-8 w-8 text-green-500 hover:bg-green-500/10 hover:text-green-500" onClick={() => handleAcceptRequest(request)}>
                                      <Check className="h-5 w-5" />
                                    </Button>
                                    <Button size="icon" variant="ghost" className="h-8 w-8 text-red-500 hover:bg-red-500/10 hover:text-red-500" onClick={() => handleDeclineRequest(request)}>
                                      <X className="h-5 w-5" />
                                    </Button>
                                  </div>
                                </div>
                              )) : (
                                <p className="text-sm text-muted-foreground text-center py-4">{t('lobby.social.empty_requests')}</p>
                              )}
                            </div>
                          </TabsContent>
                          <TabsContent value="sent" className="mt-4">
                            <div className="space-y-4 max-h-60 overflow-y-auto pe-2">
                                {sentRequests.length > 0 ? sentRequests.map(request => (
                                  <div key={request.id} className="flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                      <Avatar>
                                        <AvatarImage src={request.photoURL} />
                                        <AvatarFallback>{request.displayName.charAt(0)}</AvatarFallback>
                                      </Avatar>
                                      <div>
                                        <p className="font-semibold">{request.displayName}</p>
                                        <p className="text-sm text-muted-foreground">{request.playerTag}</p>
                                      </div>
                                    </div>
                                    <Badge variant="outline" className="flex items-center gap-1.5 text-muted-foreground">
                                      <Hourglass className="h-3 w-3" />
                                      {t('lobby.social.pending_badge')}
                                    </Badge>
                                  </div>
                                )) : (
                                  <p className="text-sm text-muted-foreground text-center py-4">{t('lobby.social.empty_sent')}</p>
                                )}
                            </div>
                          </TabsContent>
                          <TabsContent value="invites" className="mt-4">
                            <div className="space-y-4 max-h-60 overflow-y-auto pe-2">
                              {invitations.length > 0 ? invitations.map((invite, index) => (
                                <div key={`${invite.roomId}-${index}`} className="flex items-center justify-between p-2 rounded-lg bg-secondary/50">
                                  <div className="flex items-center gap-3">
                                    <Avatar>
                                      <AvatarImage src={invite.inviterAvatar} />
                                      <AvatarFallback>{invite.inviterName.charAt(0)}</AvatarFallback>
                                    </Avatar>
                                    <div>
                                      <p className="font-semibold">{invite.roomName}</p>
                                      <p className="text-sm text-muted-foreground">From {invite.inviterName}</p>
                                    </div>
                                  </div>
                                  <div className="flex gap-2">
                                    <Button size="icon" variant="ghost" className="h-8 w-8 text-green-500 hover:bg-green-500/10 hover:text-green-500" onClick={() => handleAcceptInvite(invite)}>
                                      <Check className="h-5 w-5" />
                                    </Button>
                                    <Button size="icon" variant="ghost" className="h-8 w-8 text-red-500 hover:bg-red-500/10 hover:text-red-500" onClick={() => handleDeclineInvite(invite)}>
                                      <X className="h-5 w-5" />
                                    </Button>
                                  </div>
                                </div>
                              )) : (
                                <p className="text-sm text-muted-foreground text-center py-4">{t('lobby.social.empty_invites')}</p>
                              )}
                            </div>
                          </TabsContent>
                        </>
                      )}
                    </Tabs>
                  </CardContent>
                  <CardFooter>
                    <AddFriendDialog />
                  </CardFooter>
                </Card>
              </div>
            )}
             <div>
                  <h2 className="font-headline text-3xl mb-4 text-accent">{t('lobby.public_rooms_title')}</h2>
                    <Card className="bg-card border-primary/30">
                        <CardContent className="p-2">
                           <Accordion type="single" collapsible className="w-full" defaultValue="item-1">
                                <AccordionItem value="item-1">
                                    <AccordionTrigger className="text-lg font-semibold px-4">{t('lobby.persistent_lobbies_title')}</AccordionTrigger>
                                    <AccordionContent>
                                        <div className="space-y-0 max-h-60 overflow-y-auto">
                                            {persistentRooms.length > 0 ? (
                                                persistentRooms.map(room => {
                                                    const isFull = getActiveCount(room) >= room.maxPlayers || room.status !== 'Waiting';
                                                    return (
                                                        <div key={room.id} className="flex items-center justify-between p-3 border-b last:border-b-0">
                                                        <div className="flex-grow">
                                                            <p className="font-semibold">{t('lobby.persistent_room_name', { players: room.maxPlayers, rounds: room.totalRounds })}</p>
                                                            <div className="flex items-center text-sm text-muted-foreground">
                                                            <Users className="h-4 w-4 me-2"/>
                                                            <span>{getActiveCount(room)} / {room.maxPlayers}</span>
                                                            {isFull && <Badge variant="destructive" className="ms-2">{t('lobby.room_full_badge')}</Badge>}
                                                            </div>
                                                        </div>
                                                        <Button onClick={() => handleJoinRoom(room.id)} size="sm" disabled={isFull}>{t('lobby.join_button')}</Button>
                                                        </div>
                                                    )
                                                })
                                            ) : (
                                                <div className="flex flex-col items-center justify-center text-center text-muted-foreground h-48 p-6">
                                                    <Loader2 className="h-12 w-12 mb-4 animate-spin" />
                                                </div>
                                            )}
                                        </div>
                                    </AccordionContent>
                                </AccordionItem>
                                <AccordionItem value="item-2">
                                    <AccordionTrigger className="text-lg font-semibold px-4">{t('lobby.user_created_rooms_title')}</AccordionTrigger>
                                    <AccordionContent>
                                        {publicRooms.length > 0 ? (
                                            <div className="space-y-0 max-h-60 overflow-y-auto">
                                                {publicRooms.map(room => (
                                                <div key={room.id} className="flex items-center justify-between p-3 border-b last:border-b-0">
                                                    <div className="flex-grow">
                                                    <p className="font-semibold">{room.name}</p>
                                                    <div className="flex items-center text-sm text-muted-foreground">
                                                        <Users className="h-4 w-4 me-2"/>
                                                        <span>{getActiveCount(room)} / {room.maxPlayers}</span>
                                                    </div>
                                                    </div>
                                                    <Button onClick={() => handleJoinRoom(room.id)} size="sm">{t('lobby.join_button')}</Button>
                                                </div>
                                                ))}
                                            </div>
                                            ) : (
                                            <div className="flex flex-col items-center justify-center text-center text-muted-foreground h-48 p-6">
                                                <Users className="h-12 w-12 mb-4" />
                                                <p className="font-bold">{t('lobby.no_public_rooms')}</p>
                                                <p className="text-sm">{t('lobby.no_public_rooms_desc')}</p>
                                            </div>
                                            )}
                                    </AccordionContent>
                                </AccordionItem>
                            </Accordion>
                        </CardContent>
                    </Card>
              </div>
          </div>
        </div>
      </main>
      <RemoveFriendDialog />
    </div>
  );
}
