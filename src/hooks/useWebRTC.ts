
'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { db } from '@/lib/firebase';
import { collection, addDoc, onSnapshot, query, where, deleteDoc, serverTimestamp } from 'firebase/firestore';
import type { Player, RTCMessage } from '@/types';
import freeice from 'freeice';

type MicPermission = 'prompt' | 'granted' | 'denied';

export function useWebRTC(roomId: string, localPlayerId: string | null, remotePlayers: Player[], isEnabled: boolean) {
    const peerConnections = useRef<Record<string, RTCPeerConnection>>({});
    const localStreamRef = useRef<MediaStream | null>(null);
    const audioContextRef = useRef<AudioContext | null>(null);
    const analyserNodes = useRef<Record<string, AnalyserNode>>({});
    const candidateQueue = useRef<Record<string, RTCIceCandidate[]>>({});
    
    // Use a ref for politeness to avoid re-renders and callback dependency issues
    const politenessRef = useRef<Record<string, boolean>>({});

    const [isMicMuted, setIsMicMuted] = useState(true);
    const [isDeafened, setIsDeafened] = useState(false);
    const [speakingPlayerIds, setSpeakingPlayerIds] = useState<string[]>([]);
    const [micPermission, setMicPermission] = useState<MicPermission>('prompt');
    const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});

    const initializeAudioContext = useCallback(() => {
        if (typeof window !== 'undefined' && !audioContextRef.current) {
            try {
                const context = new (window.AudioContext || (window as any).webkitAudioContext)();
                if (context.state === 'suspended') {
                    context.resume();
                }
                audioContextRef.current = context;
            } catch(e) {
                console.error("AudioContext not supported");
            }
        }
    }, []);

    const sendSignalingMessage = useCallback(async (to: string, type: RTCMessage['type'], data: any) => {
        if (!roomId || !localPlayerId) return;
        try {
            await addDoc(collection(db, 'rooms', roomId, 'rtcMessages'), {
                from: localPlayerId,
                to,
                type,
                data,
                timestamp: serverTimestamp(),
            });
        } catch (error) {
            console.error("Error sending signaling message:", error);
        }
    }, [roomId, localPlayerId]);

    const createPeerConnection = useCallback((remotePlayerId: string) => {
        if (peerConnections.current[remotePlayerId] || !localPlayerId) {
            return peerConnections.current[remotePlayerId];
        }

        const pc = new RTCPeerConnection({ iceServers: freeice() });
        politenessRef.current[remotePlayerId] = localPlayerId < remotePlayerId; // Determine politeness
        
        pc.onicecandidate = (event) => {
            if (event.candidate) {
                sendSignalingMessage(remotePlayerId, 'candidate', event.candidate.toJSON());
            }
        };

        pc.ontrack = (event) => {
            setRemoteStreams(prev => ({...prev, [remotePlayerId]: event.streams[0]}));
            const audioContext = audioContextRef.current;
            if (audioContext && !analyserNodes.current[remotePlayerId]) {
                const source = audioContext.createMediaStreamSource(event.streams[0]);
                const analyser = audioContext.createAnalyser();
                analyser.fftSize = 512;
                analyser.smoothingTimeConstant = 0.4;
                source.connect(analyser);
                analyserNodes.current[remotePlayerId] = analyser;
            }
        };

        pc.onnegotiationneeded = async () => {
            try {
                // Only "impolite" peer (or initiator) sends the offer
                if (!politenessRef.current[remotePlayerId]) return;
                
                await pc.setLocalDescription(await pc.createOffer());
                sendSignalingMessage(remotePlayerId, 'offer', pc.localDescription?.toJSON());
            } catch (err) {
                console.error('Error creating offer:', err);
            }
        };
        
        if (localStreamRef.current) {
            localStreamRef.current.getTracks().forEach(track => {
                pc.addTrack(track, localStreamRef.current!);
            });
        }
        
        peerConnections.current[remotePlayerId] = pc;
        return pc;
    }, [localPlayerId, sendSignalingMessage]);

    const handleSignalingMessage = useCallback(async (message: RTCMessage) => {
        const { from, type, data } = message;
        
        if (!peerConnections.current[from]) {
           createPeerConnection(from);
        }
        const pc = peerConnections.current[from];
        
        try {
            if (type === 'offer') {
                const isPolite = politenessRef.current[from];
                const isMakingOffer = pc.signalingState === 'have-local-offer';
                
                // Perfect negotiation logic
                if (isMakingOffer && !isPolite) {
                    return; // Ignore offer if we're impolite and have one pending.
                }

                await pc.setRemoteDescription(new RTCSessionDescription(data));
                await pc.setLocalDescription(await pc.createAnswer());
                sendSignalingMessage(from, 'answer', pc.localDescription?.toJSON());

            } else if (type === 'answer') {
                await pc.setRemoteDescription(new RTCSessionDescription(data));
            } else if (type === 'candidate') {
                 if (pc.remoteDescription) {
                    await pc.addIceCandidate(new RTCIceCandidate(data));
                } else {
                    if (!candidateQueue.current[from]) candidateQueue.current[from] = [];
                    candidateQueue.current[from].push(data);
                }
            }

            if (pc.remoteDescription && candidateQueue.current[from]) {
                for (const candidate of candidateQueue.current[from]) {
                    await pc.addIceCandidate(new RTCIceCandidate(candidate));
                }
                delete candidateQueue.current[from];
            }
        } catch (error) {
            console.error(`Error handling ${type} from ${from}:`, error);
        }
    }, [createPeerConnection, sendSignalingMessage]);

    const cleanupConnections = useCallback(() => {
        localStreamRef.current?.getTracks().forEach(track => track.stop());
        localStreamRef.current = null;
        Object.values(peerConnections.current).forEach(pc => pc.close());
        peerConnections.current = {};
        if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
            audioContextRef.current.close().catch(() => {});
            audioContextRef.current = null;
        }
        setRemoteStreams({});
        setSpeakingPlayerIds([]);
    }, []);

    useEffect(() => {
        if (!isEnabled || !localPlayerId) {
            cleanupConnections();
            return;
        }
    }, [isEnabled, localPlayerId, cleanupConnections]);
    

    useEffect(() => {
        if (!isEnabled || !localPlayerId) {
            return;
        }

        initializeAudioContext();

        const setupMic = async () => {
            if (micPermission === 'granted' && !localStreamRef.current) {
                try {
                    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
                    stream.getTracks().forEach(track => track.enabled = !isMicMuted);
                    localStreamRef.current = stream;
                    
                    Object.values(peerConnections.current).forEach(pc => {
                        stream.getTracks().forEach(track => pc.addTrack(track, stream));
                    });
                } catch (error) {
                    console.error("Could not get microphone stream:", error);
                    setMicPermission('denied'); // Update permission state if it fails later
                }
            }
        };

        const checkPermissionAndSetup = async () => {
            try {
                const result = await navigator.permissions.query({ name: 'microphone' as PermissionName });
                if (result.state === 'granted') {
                    setMicPermission('granted');
                    setupMic();
                } else if (result.state === 'denied') {
                    setMicPermission('denied');
                } else {
                    setMicPermission('prompt');
                }
            } catch (e) {
                // Fallback for browsers that don't support permissions.query
                if (!localStreamRef.current && micPermission === 'prompt') {
                    try {
                        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
                        stream.getTracks().forEach(track => track.stop()); // Don't use it yet, just checking
                        setMicPermission('granted');
                    } catch {
                        setMicPermission('denied');
                    }
                }
            }
        };
        
        checkPermissionAndSetup();

        const q = query(collection(db, 'rooms', roomId, 'rtcMessages'), where('to', '==', localPlayerId));
        const unsubscribe = onSnapshot(q, (snapshot) => {
            snapshot.docChanges().forEach((change) => {
                if (change.type === 'added') {
                    handleSignalingMessage(change.doc.data() as RTCMessage);
                    deleteDoc(change.doc.ref);
                }
            });
        });

        const currentPeerIds = Object.keys(peerConnections.current);
        const remotePlayerIds = remotePlayers.map(p => p.id);

        remotePlayerIds.forEach(id => {
            if (!currentPeerIds.includes(id) && id !== localPlayerId) {
                createPeerConnection(id);
            }
        });

        currentPeerIds.forEach(id => {
            if (!remotePlayerIds.includes(id)) {
                peerConnections.current[id]?.close();
                delete peerConnections.current[id];
                delete politenessRef.current[id];
                delete analyserNodes.current[id];
                setRemoteStreams(prev => {
                    const newStreams = {...prev};
                    delete newStreams[id];
                    return newStreams;
                });
            }
        });

        return () => {
            unsubscribe();
        }
    }, [remotePlayers, isEnabled, localPlayerId, handleSignalingMessage, createPeerConnection, roomId, micPermission, isMicMuted, initializeAudioContext]);


    const toggleMic = useCallback(() => {
        if (micPermission !== 'granted' || !localStreamRef.current) {
            // If permission is 'prompt', try to get it now.
            if (micPermission === 'prompt') {
                navigator.mediaDevices.getUserMedia({ audio: true, video: false })
                    .then(stream => {
                        localStreamRef.current = stream;
                        setIsMicMuted(false); // Unmute on successful permission grant
                        stream.getTracks().forEach(track => {
                            track.enabled = true;
                            Object.values(peerConnections.current).forEach(pc => pc.addTrack(track, stream));
                        });
                        setMicPermission('granted');
                    })
                    .catch(() => {
                        setMicPermission('denied');
                    });
            }
            return;
        }

        const newMutedState = !isMicMuted;
        localStreamRef.current.getAudioTracks().forEach(track => {
            track.enabled = !newMutedState;
        });
        setIsMicMuted(newMutedState);
    }, [isMicMuted, micPermission]);

    const toggleDeafen = useCallback(() => setIsDeafened(prev => !prev), []);
    
    useEffect(() => {
        if (!isEnabled || !audioContextRef.current || isDeafened) {
            if (speakingPlayerIds.length > 0) setSpeakingPlayerIds([]);
            return;
        };

        const checkSpeakers = () => {
            if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
                audioContextRef.current.resume();
            }

            const currentlySpeaking: string[] = [];
            const threshold = 10;

            Object.entries(analyserNodes.current).forEach(([id, analyser]) => {
                if (!analyser) return;
                const dataArray = new Uint8Array(analyser.frequencyBinCount);
                analyser.getByteFrequencyData(dataArray);
                let sum = 0;
                for(let i = 0; i < dataArray.length; i++) {
                    sum += dataArray[i];
                }
                const average = sum / dataArray.length;
                
                if (average > threshold) { 
                    currentlySpeaking.push(id);
                }
            });

            setSpeakingPlayerIds(prev => {
                const newSet = new Set(currentlySpeaking);
                const prevSet = new Set(prev);
                if (newSet.size === prevSet.size && [...newSet].every(id => prevSet.has(id))) {
                    return prev;
                }
                return currentlySpeaking;
            });
        };

        const interval = setInterval(checkSpeakers, 200);
        return () => clearInterval(interval);
    }, [isEnabled, isDeafened, speakingPlayerIds.length]);

    // Cleanup on component unmount
    useEffect(() => {
        return () => {
          cleanupConnections();
        };
      }, [cleanupConnections]);


    return { isMicMuted, isDeafened, speakingPlayerIds, micPermission, toggleMic, toggleDeafen, remoteStreams };
}
