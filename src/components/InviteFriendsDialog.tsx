
'use client';

import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { Loader2, Send, UserPlus } from 'lucide-react';
import { useToast } from "@/hooks/use-toast";
import { useLocalization } from '@/hooks/useLocalization';
import { db } from '@/lib/firebase';
import { doc, getDoc, updateDoc, arrayUnion } from 'firebase/firestore';
import type { Room, Player, Invitation } from '@/types';

interface InviteFriendsDialogProps {
  room: Room;
  humanPlayer: Player;
}

export default function InviteFriendsDialog({ room, humanPlayer }: InviteFriendsDialogProps) {
  const [isInviteDialogOpen, setIsInviteDialogOpen] = useState(false);
  const [isFriendsLoading, setIsFriendsLoading] = useState(false);
  const [friends, setFriends] = useState<any[]>([]);
  const [invitedFriends, setInvitedFriends] = useState<string[]>([]);
  const { toast } = useToast();
  const { t } = useLocalization();

  useEffect(() => {
    if (isInviteDialogOpen && humanPlayer?.id) {
      const fetchFriends = async () => {
        setIsFriendsLoading(true);
        const userRef = doc(db, 'users', humanPlayer.id);
        const userSnap = await getDoc(userRef);
        if (userSnap.exists() && userSnap.data().friends) {
          const friendIds = userSnap.data().friends;
          if (friendIds.length > 0) {
            const friendPromises = friendIds.map((id: string) => getDoc(doc(db, 'users', id)));
            const friendDocs = await Promise.all(friendPromises);
            const friendsData = friendDocs.filter(doc => doc.exists()).map(doc => ({ id: doc.id, ...doc.data() }));
            setFriends(friendsData);
          } else {
            setFriends([]);
          }
        }
        setIsFriendsLoading(false);
      };
      fetchFriends();
    }
  }, [humanPlayer?.id, isInviteDialogOpen]);

  const handleInviteFriend = async (friend: any) => {
    if (!room || !humanPlayer) return;

    const friendRef = doc(db, "users", friend.id);
    const invitation: Invitation = {
      roomId: room.id,
      roomName: room.name,
      inviterId: humanPlayer.id,
      inviterName: humanPlayer.name,
      inviterAvatar: humanPlayer.avatar,
    };

    try {
      await updateDoc(friendRef, {
        invitations: arrayUnion(invitation)
      });
      setInvitedFriends(prev => [...prev, friend.id]);
      toast({ title: t('room.invite_dialog.toast.invite_sent_title'), description: t('room.invite_dialog.toast.invite_sent_desc') });
    } catch (error) {
      console.error("Error sending invite:", error);
      toast({ title: t("common.error"), description: t('room.invite_dialog.toast.invite_error_desc'), variant: "destructive" });
    }
  };

  return (
    <Dialog open={isInviteDialogOpen} onOpenChange={setIsInviteDialogOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="text-foreground hover:bg-secondary hover:text-foreground">
          <UserPlus className="me-2 h-5 w-5" />
          {t('room.invite_dialog.button_text')}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md bg-background border-primary">
        <DialogHeader>
          <DialogTitle className="font-headline text-2xl text-accent">{t('room.invite_dialog.title')}</DialogTitle>
          <DialogDescription>{t('room.invite_dialog.description')}</DialogDescription>
        </DialogHeader>
        <Separator />
        <h3 className="text-lg font-medium">{t('room.invite_dialog.your_friends_label')}</h3>
        <div className="space-y-2 max-h-48 overflow-y-auto pe-2">
          {isFriendsLoading ? (
            <div className="flex justify-center items-center h-24">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
          ) : friends.length > 0 ? (
            friends.map(friend => (
              <div key={friend.id} className="flex items-center justify-between gap-3 p-2 rounded-md bg-secondary">
                <div className='flex items-center gap-3'>
                  <Avatar>
                    <AvatarImage src={friend.photoURL} />
                    <AvatarFallback>{friend.displayName.charAt(0)}</AvatarFallback>
                  </Avatar>
                  <div>
                    <p className="font-semibold">{friend.displayName}</p>
                    <p className="text-sm text-muted-foreground">{friend.playerTag}</p>
                  </div>
                </div>
                <Button
                  size="sm"
                  onClick={() => handleInviteFriend(friend)}
                  disabled={invitedFriends.includes(friend.id) || (room?.players.some(p => p.id === friend.id) ?? false)}
                >
                  {room?.players.some(p => p.id === friend.id)
                    ? t('room.invite_dialog.in_room_button')
                    : invitedFriends.includes(friend.id)
                      ? t('room.invite_dialog.invited_button')
                      : <><Send className="me-2 h-4 w-4" /> {t('room.invite_dialog.invite_button')}</>
                  }
                </Button>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground text-center py-4">{t('room.invite_dialog.no_friends')}</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
