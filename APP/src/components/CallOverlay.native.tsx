import { callAccess } from '../lib/callAccess';
import { callVideoLayout, hasLiveVideo } from '../lib/callVideoState';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Dimensions, Modal, NativeModules, PanResponder, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, LinearGradient, Text, TouchableOpacity, View } from './ThemedPrimitives';
import { palette } from '../constants/theme';
import PersonAvatar from './PersonAvatar';
import { connectRealtime, getIceServers, sendRealtime } from '../lib/api';
import { AudioRoute, getAudioState, setAudioRoute, startCallAudio, stopCallAudio } from '../lib/callAudio';
import type { CallMode, CallOverlayProps } from './CallOverlay.types';

// ── Conditionally load react-native-webrtc (unavailable in Expo Go) ──
let RTCIceCandidate: any;
let RTCPeerConnection: any;
let RTCSessionDescription: any;
let RTCMediaStream: any;
let RTCViewComponent: any;
let mediaDevices: any;
let webrtcAvailable = false;

try {
  if (NativeModules.WebRTCModule) {
    const webrtc = require('react-native-webrtc');
    RTCIceCandidate = webrtc.RTCIceCandidate;
    RTCPeerConnection = webrtc.RTCPeerConnection;
    RTCSessionDescription = webrtc.RTCSessionDescription;
    RTCMediaStream = webrtc.MediaStream;
    RTCViewComponent = webrtc.RTCView;
    mediaDevices = webrtc.mediaDevices;
    webrtc.registerGlobals();
    webrtcAvailable = true;
  }
} catch {
  webrtcAvailable = false;
}

type CallPhase = 'idle' | 'incoming' | 'outgoing' | 'connecting' | 'connected';
type Signal = { callId?: string; action?: string; error?: string; type: string; conversationId: string; fromUserId: string; payload?: Record<string, any> };
type PipCorner = 'topRight' | 'topLeft' | 'bottomRight' | 'bottomLeft';

const PIP_WIDTH = 118;
const PIP_HEIGHT = 168;

export default function CallOverlay({
  conversationId,
  conversationStartedAtMs,
  premium,
  directCallUnlocked,
  currentUserId,
  currentUserAvatar,
  currentUserGender = 'Other',
  partner,
  request,
  incoming,
  onClose,
  onReport,
  onBlock,
}: CallOverlayProps) {
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<CallPhase>('idle');
  const [mode, setMode] = useState<CallMode>('Voice');
  const [localStream, setLocalStream] = useState<any>(null);
  const [remoteStream, setRemoteStream] = useState<any>(null);
  const [muted, setMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [remoteCameraEnabled, setRemoteCameraEnabled] = useState(true);
  const [, refreshRemoteTracks] = useState(0);
  const [facingFront, setFacingFront] = useState(true);
  const [audioRoute, setActiveAudioRoute] = useState<AudioRoute>('earpiece');
  const [bluetoothAvailable, setBluetoothAvailable] = useState(false);
  const [bluetoothName, setBluetoothName] = useState<string | null>(null);
  const [swapped, setSwapped] = useState(false);
  const [pipCorner, setPipCorner] = useState<PipCorner>('bottomRight');
  const [elapsed, setElapsed] = useState(0);
  const speakerOn = audioRoute === 'speaker';
  const bluetoothOn = audioRoute === 'bluetooth';

  const phaseRef = useRef<CallPhase>('idle');
  const modeRef = useRef<CallMode>('Voice');
  const videoAuthorizedRef = useRef(false);
  const accessRef = useRef({ conversationStartedAtMs, premium, directCallUnlocked });
  accessRef.current = { conversationStartedAtMs, premium, directCallUnlocked };
  const allowMode = useCallback((next: CallMode) => {
    if (videoAuthorizedRef.current) return true;
    const current = accessRef.current;
    const access = callAccess(current.conversationStartedAtMs, current.premium, current.directCallUnlocked);
    const seconds = next === 'Video' ? access.videoRemaining : access.audioRemaining;
    if (!seconds) return true;
    Alert.alert(next === 'Video' ? 'Video Call Locked' : 'Audio Call Locked', `${next === 'Video' ? 'Video' : 'Audio'} unlocks in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}. Your current call can continue.`);
    return false;
  }, []);
  const mutedRef = useRef(false);
  const cameraEnabledRef = useRef(true);
  const callIdRef = useRef<string | null>(null);
  const peerRef = useRef<any>(null);
  const localRef = useRef<any>(null);
  const remoteRef = useRef<any>(null);
  const turnConfiguredRef = useRef(false);
  const pendingCandidates = useRef<any[]>([]);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRequestId = useRef<number | null>(null);
  const lastIncomingCallId = useRef<string | null>(null);
  const pipDrag = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;

  const setCallPhase = (next: CallPhase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  const emit = useCallback(
    (type: string, payload: Record<string, unknown> = {}) => {
      if (!callIdRef.current) return;
      sendRealtime({
        type,
        conversationId,
        targetUserId: partner.id,
        payload: { callId: callIdRef.current,
          ...(['call.accepted', 'call.offer', 'call.answer', 'call.media'].includes(type) ? { cameraEnabled: modeRef.current === 'Video' && cameraEnabledRef.current } : {}),
          ...payload },
      });
    },
    [conversationId, partner.id]
  );

  // Obtain local camera + microphone early so self-preview appears immediately like WhatsApp
  const ensureLocalStream = useCallback(async (callMode: CallMode) => {
    if (!webrtcAvailable) {
      Alert.alert(
        'Calls unavailable',
        'Voice/video calls require the installed Android/iOS build. They are not available in Expo Go.'
      );
      throw new Error('WebRTC not available');
    }
    if (localRef.current) {
      const hasVideo = localRef.current.getVideoTracks?.().length > 0;
      if (callMode === 'Voice' || hasVideo) return localRef.current;
      localRef.current.getTracks().forEach((track: any) => track.stop());
      localRef.current = null;
    }
    const stream = await mediaDevices.getUserMedia({
      audio: true,
      video:
        callMode === 'Video'
          ? { facingMode: 'user', width: 1280, height: 720, frameRate: 24 }
          : false,
    });
    localRef.current = stream;
    stream.getVideoTracks().forEach((track: any) => { track.enabled = cameraEnabledRef.current; });
    stream.getAudioTracks().forEach((track: any) => { track.enabled = !mutedRef.current; });
    setLocalStream(stream);
    setCameraEnabled(cameraEnabledRef.current);
    setFacingFront(true);
    return stream;
  }, []);

  const syncLocalMedia = useCallback(async (callMode: CallMode, peer: any) => {
    const stream = await mediaDevices.getUserMedia({
      audio: true,
      video: callMode === 'Video' ? { facingMode: 'user', width: 1280, height: 720, frameRate: 24 } : false,
    });
    const senders = peer.getSenders();
    const tracks = stream.getTracks();
    for (const track of tracks) {
      if (track.kind === 'audio') track.enabled = !mutedRef.current;
      if (track.kind === 'video') track.enabled = cameraEnabledRef.current;
      const sender = senders.find((item: any) => item.track?.kind === track.kind) ??
        peer.getTransceivers?.().find((item: any) => !item.sender.track && item.receiver?.track?.kind === track.kind)?.sender;
      if (sender) await sender.replaceTrack(track);
      else peer.addTrack(track, stream);
    }
    if (callMode === 'Voice') {
      for (const sender of senders) {
        if (sender.track?.kind === 'video') await sender.replaceTrack(null);
      }
    }
    localRef.current?.getTracks().forEach((track: any) => track.stop());
    localRef.current = stream;
    setLocalStream(stream);
    if (callMode === 'Video') setFacingFront(true);
    setCameraEnabled(cameraEnabledRef.current);
  }, []);

  const cleanup = useCallback(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    peerRef.current?.close();
    peerRef.current = null;
    localRef.current?.getTracks().forEach((track: any) => track.stop());
    localRef.current = null;
    remoteRef.current = null;
    turnConfiguredRef.current = false;
    pendingCandidates.current = [];
    callIdRef.current = null;
    videoAuthorizedRef.current = false;
    void stopCallAudio();
    setLocalStream(null);
    setRemoteStream(null);
    setRemoteCameraEnabled(true);
    setMuted(false);
    mutedRef.current = false;
    setCameraEnabled(true);
    cameraEnabledRef.current = true;
    setFacingFront(true);
    setActiveAudioRoute('earpiece');
    setBluetoothAvailable(false);
    setBluetoothName(null);
    setSwapped(false);
    setElapsed(0);
    setCallPhase('idle');
    onClose();
  }, [onClose]);

  const configureAudioForCall = useCallback((callMode: CallMode) => {
    // WhatsApp default when no Bluetooth connected: Video -> Speaker, Audio -> Earpiece.
    // If Bluetooth is ALREADY connected, native startCallAudio automatically continues via Bluetooth!
    const defaultSpeaker = callMode === 'Video';
    void startCallAudio(callMode, defaultSpeaker).then((state) => {
      setActiveAudioRoute(state.route);
      setBluetoothAvailable(state.bluetoothAvailable);
      setBluetoothName(state.bluetoothName);
    }).catch(error => Alert.alert('Call audio unavailable', error instanceof Error ? error.message : 'Could not configure call audio.'));
  }, []);

  const createPeer = useCallback(
    async (callMode: CallMode) => {
      if (peerRef.current) return peerRef.current;
      const stream = await ensureLocalStream(callMode);
      const iceServers = await getIceServers().catch(() => [{ urls: 'stun:stun.l.google.com:19302' }]);
      turnConfiguredRef.current = iceServers.some((server: any) => {
        const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
        return urls.some((url: string) => /^turns?:/i.test(url));
      });
      const peer = new RTCPeerConnection({ iceServers });
      peerRef.current = peer;
      stream.getTracks().forEach((track: any) => {
        const sender = peer.addTrack(track, stream);
        if (track.kind === 'video' && sender?.getParameters && sender?.setParameters) {
          const parameters = sender.getParameters();
          parameters.encodings = parameters.encodings?.length ? parameters.encodings : [{}];
          parameters.encodings[0].maxBitrate = 2_500_000;
          parameters.encodings[0].maxFramerate = 24;
          void sender.setParameters(parameters).catch(() => {});
        }
      });
      peer.onicecandidate = (event: any) => {
        if (event.candidate) emit('call.ice', { candidate: event.candidate.toJSON() });
      };
      peer.ontrack = (event: any) => {
        if (peerRef.current !== peer) return;
        let streamFromEvent = event.streams?.[0] ?? remoteRef.current;
        if (!streamFromEvent && RTCMediaStream) streamFromEvent = new RTCMediaStream();
        if (!streamFromEvent) return;
        if (!event.streams?.[0] && event.track && !streamFromEvent.getTracks?.().some((track: any) => track.id === event.track.id)) {
          streamFromEvent.addTrack(event.track);
        }
        remoteRef.current = streamFromEvent;
        // Publish a fresh render stream for every track event. WebRTC often
        // delivers audio and video separately on the same MediaStream object;
        // reusing that object can leave RTCView mounted with a black first frame.
        const renderStream = new RTCMediaStream();
        streamFromEvent.getTracks?.().forEach((track: any) => renderStream.addTrack(track));
        setRemoteStream(renderStream);
      };
      peer.onconnectionstatechange = () => {
        if (peerRef.current !== peer) return;
        if (peer.connectionState === 'connected') {
          setCallPhase('connected');
          emit('call.media', { requestState: true });
        }
        if (peer.connectionState === 'failed') {
          Alert.alert(
            'Call could not connect',
            turnConfiguredRef.current
              ? 'The call relay could not establish a media path. Check both devices’ network connections, then try again.'
              : 'The Bloom call server has no TURN relay configured. Calls between mobile networks may fail until TURN_URL and TURN_SHARED_SECRET are set on the API server.'
          );
          cleanup();
        }
      };
      peer.oniceconnectionstatechange = () => {
        if (peer.iceConnectionState === 'disconnected') {
          timeoutRef.current = setTimeout(() => {
            if (peerRef.current === peer && peer.iceConnectionState === 'disconnected') {
              Alert.alert('Call connection lost', 'The other person may have lost their network connection.');
              cleanup();
            }
          }, 8000);
        } else if (peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed') {
          if (timeoutRef.current) clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }
      };
      return peer;
    },
    [cleanup, emit, ensureLocalStream]
  );

  const flushCandidates = useCallback(async (peer: any) => {
    const queued = pendingCandidates.current.splice(0);
    for (const candidate of queued) await peer.addIceCandidate(new RTCIceCandidate(candidate));
  }, []);

  const finishRemoteCall = useCallback(
    (signal: Signal) => {
      if (signal.payload?.callId !== callIdRef.current) return;
      if (signal.type === 'call.declined') Alert.alert('Call declined', `${partner.name} declined the call.`);
      if (signal.type === 'call.busy') Alert.alert('Busy', `${partner.name} is already on another call.`);
      cleanup();
    },
    [cleanup, partner.name]
  );

  const handleSignal = useCallback(
    async (signal: Signal) => {
      if (signal.type === 'connected') {
        if (phaseRef.current !== 'idle') emit('call.media', { requestState: true });
        return;
      }
      if (signal.conversationId !== conversationId) return;
      if (signal.type === 'call.locked') {
        if (signal.callId && signal.callId !== callIdRef.current) return;
        if (signal.action === 'renegotiation') {
          videoAuthorizedRef.current = false;
          if (peerRef.current?.signalingState === 'have-local-offer') await peerRef.current.setLocalDescription({ type: 'rollback' }).catch(() => {});
          await syncLocalMedia('Voice', peerRef.current).catch(() => {});
          modeRef.current = 'Voice'; setMode('Voice'); configureAudioForCall('Voice');
          Alert.alert('Video Call Locked', String(signal.error || 'Please wait for the video timer to finish. Your audio call can continue.'));
        } else if (phaseRef.current === 'outgoing') cleanup();
        return;
      }
      if (signal.fromUserId !== partner.id) return;
      const payload = signal.payload ?? {};
      if (signal.type === 'call.invite') {
        if (phaseRef.current !== 'idle') {
          sendRealtime({ type: 'call.busy', conversationId, targetUserId: partner.id, payload: { callId: payload.callId } });
          return;
        }
        callIdRef.current = String(payload.callId ?? '');
        const incomingMode: CallMode = payload.mode === 'Video' ? 'Video' : 'Voice';
        setRemoteCameraEnabled(incomingMode === 'Video' && payload.cameraEnabled !== false);
        videoAuthorizedRef.current = incomingMode === 'Video';
        modeRef.current = incomingMode;
        setMode(incomingMode);
        setCallPhase('incoming');
        configureAudioForCall(incomingMode);
        // Start self-camera preview immediately for incoming video call like WhatsApp
        if (incomingMode === 'Video' && webrtcAvailable) {
          void ensureLocalStream('Video').catch(() => {});
        }
        return;
      }
      if (payload.callId !== callIdRef.current) return;
      if (['call.media', 'call.accepted', 'call.offer', 'call.answer'].includes(signal.type) && typeof payload.cameraEnabled === 'boolean') {
        setRemoteCameraEnabled(payload.cameraEnabled);
      }
      if (signal.type === 'call.media') {
        if (payload.requestState === true) emit('call.media');
        return;
      }
      if (signal.type === 'call.accepted' && phaseRef.current === 'outgoing') {
        try {
          setCallPhase('connecting');
          const peer = await createPeer(modeRef.current);
          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);
          emit('call.offer', { description: peer.localDescription?.toJSON() ?? offer });
        } catch (error) {
          Alert.alert(
            'Call could not start',
            error instanceof Error ? error.message : 'Please check microphone and camera permissions.'
          );
          emit('call.end');
          cleanup();
        }
        return;
      }
      if (signal.type === 'call.offer') {
        try {
          const peer = peerRef.current ?? (await createPeer(modeRef.current));
          const nextMode: CallMode = payload.mode === 'Video' ? 'Video' : payload.mode === 'Voice' ? 'Voice' : modeRef.current;
          if (nextMode === 'Video') videoAuthorizedRef.current = true;
          if (nextMode !== modeRef.current) {
            await syncLocalMedia(nextMode, peer);
            modeRef.current = nextMode;
            setMode(nextMode);
            configureAudioForCall(nextMode);
          }
          const wasConnected = phaseRef.current === 'connected';
          await peer.setRemoteDescription(new RTCSessionDescription(payload.description));
          await flushCandidates(peer);
          const answer = await peer.createAnswer();
          await peer.setLocalDescription(answer);
          emit('call.answer', { description: peer.localDescription?.toJSON() ?? answer, mode: nextMode });
          if (!wasConnected) setCallPhase('connecting');
        } catch (error) {
          Alert.alert('Call could not connect', error instanceof Error ? error.message : 'Please try again.');
          emit('call.end');
          cleanup();
        }
        return;
      }
      if (signal.type === 'call.answer') {
        const peer = peerRef.current;
        if (!peer) return;
        try {
          await peer.setRemoteDescription(new RTCSessionDescription(payload.description));
          await flushCandidates(peer);
        } catch {
          emit('call.end');
          cleanup();
        }
        return;
      }
      if (signal.type === 'call.ice' && payload.candidate) {
        const peer = peerRef.current;
        if (!peer || !peer.remoteDescription) pendingCandidates.current.push(payload.candidate);
        else {
          try {
            await peer.addIceCandidate(new RTCIceCandidate(payload.candidate));
          } catch {
            /* ignore stale ICE after a call reset */
          }
        }
        return;
      }
      if (signal.type === 'call.end' || signal.type === 'call.declined' || signal.type === 'call.busy') {
        finishRemoteCall(signal);
      }
    },
    [cleanup, configureAudioForCall, conversationId, createPeer, emit, ensureLocalStream, finishRemoteCall, flushCandidates, partner.id, syncLocalMedia]
  );

  useEffect(() => connectRealtime((event) => { void handleSignal(event as Signal); }), [handleSignal]);

  useEffect(() => {
    const tracks = remoteStream?.getVideoTracks?.() ?? [];
    const update = () => refreshRemoteTracks(value => value + 1);
    for (const track of tracks) {
      track.addEventListener?.('mute', update);
      track.addEventListener?.('unmute', update);
      track.addEventListener?.('ended', update);
    }
    remoteStream?.addEventListener?.('removetrack', update);
    return () => {
      for (const track of tracks) {
        track.removeEventListener?.('mute', update);
        track.removeEventListener?.('unmute', update);
        track.removeEventListener?.('ended', update);
      }
      remoteStream?.removeEventListener?.('removetrack', update);
    };
  }, [remoteStream]);

  const startCall = useCallback(
    (callMode: CallMode) => {
      if (phaseRef.current !== 'idle') return;
      if (!allowMode(callMode)) return;
      if (!webrtcAvailable) {
        Alert.alert(
          'Calls unavailable',
          'Voice/video calls require the installed Android/iOS build. They are not available in Expo Go.'
        );
        return;
      }
      const callId = `${currentUserId}-${Date.now()}`;
      callIdRef.current = callId;
      videoAuthorizedRef.current = callMode === 'Video';
      modeRef.current = callMode;
      setMode(callMode);
      setCallPhase('outgoing');
      configureAudioForCall(callMode);
      // Immediately start local camera for Video calls so user sees themselves while calling (WhatsApp style)
      if (callMode === 'Video') {
        void ensureLocalStream('Video').catch(() => {});
      }
      sendRealtime({ type: 'call.invite', conversationId, targetUserId: partner.id, payload: { callId, mode: callMode, cameraEnabled: callMode === 'Video' && cameraEnabledRef.current } });
      timeoutRef.current = setTimeout(() => {
        if (callIdRef.current === callId && phaseRef.current === 'outgoing') {
          emit('call.end');
          Alert.alert('No answer', `${partner.name} did not answer the call.`);
          cleanup();
        }
      }, 35_000);
    },
    [allowMode, cleanup, configureAudioForCall, conversationId, currentUserId, emit, ensureLocalStream, partner.id, partner.name]
  );

  useEffect(() => {
    if (!request || lastRequestId.current === request.id) return;
    lastRequestId.current = request.id;
    startCall(request.mode);
  }, [request, startCall]);

  useEffect(() => {
    if (!incoming || lastIncomingCallId.current === incoming.callId || phaseRef.current !== 'idle') return;
    lastIncomingCallId.current = incoming.callId;
    callIdRef.current = incoming.callId;
    modeRef.current = incoming.mode;
    setMode(incoming.mode);
    setCallPhase('incoming');
    configureAudioForCall(incoming.mode);
    if (incoming.mode === 'Video' && webrtcAvailable) {
      void ensureLocalStream('Video').catch(() => {});
    }
  }, [configureAudioForCall, ensureLocalStream, incoming]);

  const accept = useCallback(async () => {
    try {
      setCallPhase('connecting');
      await createPeer(modeRef.current);
      emit('call.accepted');
    } catch (error) {
      Alert.alert(
        'Permission needed',
        error instanceof Error ? error.message : 'Allow Bloom to use your microphone and camera to take calls.'
      );
      emit('call.declined');
      cleanup();
    }
  }, [cleanup, createPeer, emit]);

  const decline = useCallback(() => {
    emit('call.declined');
    cleanup();
  }, [cleanup, emit]);

  const hangup = useCallback(() => {
    emit('call.end');
    cleanup();
  }, [cleanup, emit]);

  useEffect(() => {
    if (phase === 'idle') return;
    const syncAudio = () => {
      void getAudioState().then((state) => {
        setBluetoothAvailable(state.bluetoothAvailable);
        setBluetoothName(state.bluetoothName);
        setActiveAudioRoute(state.route);
      });
    };
    const timer = setInterval(syncAudio, 2500);
    return () => clearInterval(timer);
  }, [phase, audioRoute]);

  useEffect(() => {
    if (phase !== 'connected') return;
    const timer = setInterval(() => setElapsed((current) => current + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      peerRef.current?.close();
      localRef.current?.getTracks().forEach((track: any) => track.stop());
      void stopCallAudio();
    },
    []
  );

  const toggleMute = () => {
    const next = !muted;
    localRef.current?.getAudioTracks().forEach((track: any) => {
      track.enabled = !next;
    });
    mutedRef.current = next;
    setMuted(next);
  };

  const toggleSpeaker = () => {
    const target: AudioRoute = speakerOn ? (bluetoothAvailable ? 'bluetooth' : 'earpiece') : 'speaker';
    void setAudioRoute(target).then((state) => {
      setActiveAudioRoute(state.route);
      setBluetoothAvailable(state.bluetoothAvailable);
      setBluetoothName(state.bluetoothName);
      if (!state.switched) Alert.alert('Audio output unchanged', 'The phone could not switch the call audio output. Try again or disconnect your headset.');
    }).catch(error => Alert.alert('Could not switch speaker', error instanceof Error ? error.message : 'Please try again.'));
  };

  const toggleBluetooth = () => {
    if (bluetoothOn) {
      void setAudioRoute('earpiece').then((state) => {
        setActiveAudioRoute(state.route);
        setBluetoothAvailable(state.bluetoothAvailable);
        setBluetoothName(state.bluetoothName);
      }).catch(error => Alert.alert('Could not switch audio', error instanceof Error ? error.message : 'Please try again.'));
      return;
    }
    void setAudioRoute('bluetooth').then((state) => {
      setBluetoothAvailable(state.bluetoothAvailable);
      setBluetoothName(state.bluetoothName);
      if (state.switched && state.route === 'bluetooth') {
        setActiveAudioRoute('bluetooth');
      } else {
        setActiveAudioRoute(state.route);
        Alert.alert(
          'No Bluetooth audio device connected',
          'Connect your Bluetooth earbuds, headset, or speaker in your phone settings to route call audio to Bluetooth.'
        );
      }
    }).catch(error => Alert.alert('Could not switch Bluetooth', error instanceof Error ? error.message : 'Please try again.'));
  };

  const toggleCamera = () => {
    const next = !cameraEnabledRef.current;
    localRef.current?.getVideoTracks().forEach((track: any) => {
      track.enabled = next;
    });
    cameraEnabledRef.current = next;
    setCameraEnabled(next);
    emit('call.media', { cameraEnabled: next });
  };

  const switchCallMode = useCallback(async () => {
    if (phaseRef.current !== 'connected' || !peerRef.current) return;
    const nextMode: CallMode = modeRef.current === 'Video' ? 'Voice' : 'Video';
    if (!allowMode(nextMode)) return;
    try {
      const peer = peerRef.current;
      await syncLocalMedia(nextMode, peer);
      modeRef.current = nextMode;
      setMode(nextMode);
      configureAudioForCall(nextMode);
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      emit('call.offer', { description: peer.localDescription?.toJSON() ?? offer, mode: nextMode });
    } catch (error) {
      Alert.alert('Could not switch call', error instanceof Error ? error.message : 'Check camera and microphone permissions, then try again.');
    }
  }, [allowMode, configureAudioForCall, emit, syncLocalMedia]);

  const flipCamera = () => {
    const track = localRef.current?.getVideoTracks()[0] as unknown as { _switchCamera?: () => void } | undefined;
    if (track?._switchCamera) {
      track._switchCamera();
      setFacingFront((prev) => !prev);
    }
  };

  // Draggable WhatsApp-style Picture-in-Picture corner snap
  const pipPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gesture) => Math.abs(gesture.dx) > 6 || Math.abs(gesture.dy) > 6,
        onPanResponderMove: Animated.event([null, { dx: pipDrag.x, dy: pipDrag.y }], { useNativeDriver: false }),
        onPanResponderRelease: (evt) => {
          const { width, height } = Dimensions.get('window');
          const x = evt.nativeEvent.pageX;
          const y = evt.nativeEvent.pageY;
          const nextCorner: PipCorner =
            y < height / 2
              ? x < width / 2
                ? 'topLeft'
                : 'topRight'
              : x < width / 2
                ? 'bottomLeft'
                : 'bottomRight';
          setPipCorner(nextCorner);
          Animated.spring(pipDrag, { toValue: { x: 0, y: 0 }, useNativeDriver: false, bounciness: 6 }).start();
        },
      }),
    [pipDrag]
  );

  const timeLabel = `${Math.floor(elapsed / 60).toString().padStart(2, '0')}:${(elapsed % 60).toString().padStart(2, '0')}`;
  const visible = phase !== 'idle';
  const title =
    phase === 'incoming'
      ? `Incoming ${mode.toLowerCase()} call…`
      : phase === 'outgoing'
        ? 'Ringing…'
        : phase === 'connected'
          ? timeLabel
          : 'Connecting…';

  const RTCView = RTCViewComponent;
  const isVideo = mode === 'Video';
  const videoSwitchRemaining = videoAuthorizedRef.current ? 0 : callAccess(conversationStartedAtMs, premium, directCallUnlocked).videoRemaining;
  const localUrl = localStream ? (localStream as any).toURL?.() : null;
  const remoteUrl = remoteStream ? (remoteStream as any).toURL?.() : null;

  // WhatsApp-style Video Layout Logic:
  // - Before remoteStream arrives: show local camera full-screen (zOrder=0) with ringing overlay
  // - Once remoteStream arrives: show remote full-screen (zOrder=0) + self camera in floating PiP (zOrder=1)
  // - Tapping the PiP swaps Main ↔ PiP!
  const { hasBothStreams, mainShowsLocal, mainCameraOff, pipShowsLocal, pipCameraOff } = callVideoLayout({
    isVideo, connected: phase === 'connected', hasRemoteStream: Boolean(remoteUrl),
    remoteHasLiveVideo: hasLiveVideo(remoteStream), localCameraEnabled: cameraEnabled, remoteCameraEnabled, swapped,
  });
  const mainStreamUrl = mainShowsLocal ? localUrl : remoteUrl;
  const mainMirror = mainShowsLocal ? facingFront : false;
  const pipStreamUrl = pipShowsLocal ? localUrl : remoteUrl;
  const pipMirror = pipShowsLocal ? facingFront : false;

  const pipPositionStyle =
    pipCorner === 'topLeft'
      ? { top: insets.top + 82, left: 16 }
      : pipCorner === 'topRight'
        ? { top: insets.top + 82, right: 16 }
        : pipCorner === 'bottomLeft'
          ? { bottom: insets.bottom + 122, left: 16 }
          : { bottom: insets.bottom + 122, right: 16 };

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={hangup}>
      <View style={styles.screen}>
        {/* ── BACKGROUND FULL-SCREEN STAGE (zOrder = 0) ── */}
        {isVideo && mainStreamUrl && !mainCameraOff && RTCView ? (
          <RTCView
            streamURL={mainStreamUrl}
            objectFit="cover"
            mirror={mainMirror}
            zOrder={0}
            style={styles.fullVideo}
          />
        ) : (
          <LinearGradient colors={isVideo ? ['#1B0B15', '#3D1227', '#190A13'] : ['#1E0914', '#5A1632', '#260A16']} style={styles.voiceStage}>
            <View style={styles.avatarRingOuter}>
              <View style={styles.avatarRingInner}>
                <PersonAvatar
                  avatar={mainShowsLocal ? currentUserAvatar : partner.avatar}
                  gender={mainShowsLocal ? currentUserGender : partner.gender}
                  style={styles.avatar}
                />
              </View>
            </View>
            <Text style={styles.partnerName}>{mainShowsLocal ? 'You (Camera off)' : partner.name}</Text>
            <Text style={styles.status}>{title}</Text>
            {!isVideo && (
              <View style={styles.routeBadge}>
                <Ionicons
                  name={bluetoothOn ? 'bluetooth' : speakerOn ? 'volume-high' : 'ear-outline'}
                  size={13}
                  color={bluetoothOn ? '#7CCBFF' : '#73DDBB'}
                />
                <Text style={styles.routeBadgeText}>
                  {bluetoothOn
                    ? `Bluetooth${bluetoothName ? ` · ${bluetoothName}` : ' Connected'}`
                    : speakerOn
                      ? 'Speakerphone ON'
                      : 'Phone Audio'}
                </Text>
              </View>
            )}
          </LinearGradient>
        )}

        {/* Ringing / Connecting Overlay over self-camera preview (WhatsApp style) */}
        {isVideo && !hasBothStreams && !mainCameraOff && (
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(18,6,14,0.72)', 'rgba(18,6,14,0.22)', 'rgba(18,6,14,0.78)']}
            style={styles.waitingVideo}
          >
            <PersonAvatar avatar={partner.avatar} gender={partner.gender} style={styles.waitingAvatar} />
            <Text style={styles.partnerName}>{partner.name}</Text>
            <Text style={styles.status}>{title}</Text>
          </LinearGradient>
        )}

        {/* ── TOP HEADER ── */}
        <View style={[styles.callHeader, { paddingTop: Math.max(insets.top + 12, 46) }]}>
          <View style={styles.headerLeft}>
            <View style={styles.securePill}>
              <Ionicons name="lock-closed" size={12} color="#73DDBB" />
              <Text style={styles.secureText}>End-to-end private {mode.toLowerCase()} call</Text>
            </View>
            {isVideo && hasBothStreams && (
              <View style={styles.timerRow}>
                <Text style={styles.headerPartner}>{partner.name}</Text>
                <Text style={styles.headerDot}>•</Text>
                <Text style={styles.headerTimer}>{title}</Text>
                {bluetoothOn && (
                  <>
                    <Text style={styles.headerDot}>•</Text>
                    <Ionicons name="bluetooth" size={12} color="#7CCBFF" />
                  </>
                )}
              </View>
            )}
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Report ${partner.name}`} onPress={onReport} style={styles.headerCircle}>
              <Ionicons name="flag-outline" size={18} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Block ${partner.name}`} onPress={onBlock} style={styles.headerCircle}>
              <Ionicons name="ban-outline" size={18} color="#FF8BA5" />
            </TouchableOpacity>
            {isVideo && (
              <TouchableOpacity accessibilityLabel="Switch camera" onPress={flipCamera} style={styles.headerCircle}>
                <Ionicons name="camera-reverse-outline" size={21} color="#FFFFFF" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* ── FLOATING WHATSAPP-STYLE PICTURE-IN-PICTURE SELF CAMERA (zOrder = 1) ── */}
        {hasBothStreams && (
          <Animated.View
            {...pipPanResponder.panHandlers}
            style={[
              styles.pipContainer,
              pipPositionStyle,
              { transform: [{ translateX: pipDrag.x }, { translateY: pipDrag.y }] },
            ]}
          >
            <TouchableOpacity
              activeOpacity={0.92}
              accessibilityLabel="Tap to swap camera views"
              onPress={() => setSwapped((prev) => !prev)}
              style={styles.pipInner}
            >
              {pipStreamUrl && !pipCameraOff && RTCView ? (
                <RTCView
                  streamURL={pipStreamUrl}
                  objectFit="cover"
                  mirror={pipMirror}
                  zOrder={1}
                  style={styles.pipVideo}
                />
              ) : (
                <View style={styles.pipAvatarFallback}>
                  <PersonAvatar
                    avatar={pipShowsLocal ? currentUserAvatar : partner.avatar}
                    gender={pipShowsLocal ? currentUserGender : partner.gender}
                    style={styles.pipFallbackImg}
                  />
                  <View style={styles.pipCamOffPill}>
                    <Ionicons name="videocam-off" size={12} color="#FFFFFF" />
                  </View>
                </View>
              )}
              <View pointerEvents="none" style={styles.pipLabelPill}>
                <Text style={styles.pipLabelText}>{pipShowsLocal ? 'You' : partner.name}</Text>
              </View>
            </TouchableOpacity>
          </Animated.View>
        )}

        {/* ── BOTTOM WHATSAPP-STYLE CALL CONTROLS ── */}
        <View style={[styles.bottomArea, { paddingBottom: Math.max(insets.bottom + 14, 28) }]}>
          {phase === 'incoming' ? (
            <View style={styles.incomingActions}>
              <TouchableOpacity onPress={decline} style={styles.incomingCol}>
                <View style={[styles.actionButton, styles.decline]}>
                  <Ionicons name="call" size={27} color="#FFFFFF" style={{ transform: [{ rotate: '135deg' }] }} />
                </View>
                <Text style={styles.actionLabel}>Decline</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => { void accept(); }} style={styles.incomingCol}>
                <View style={[styles.actionButton, styles.accept]}>
                  <Ionicons name={isVideo ? 'videocam' : 'call'} size={27} color="#FFFFFF" />
                </View>
                <Text style={styles.actionLabel}>Answer</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.whatsappDock}>
              {phase === 'connected' && (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={isVideo ? 'Switch to voice call' : 'Switch to video call'}
                onPress={() => { void switchCallMode(); }}
                style={styles.control}
              >
                <View style={styles.controlCircle}>
                  <Ionicons name={isVideo ? 'call' : 'videocam'} size={21} color="#FFFFFF" />
                </View>
                <Text style={styles.controlText} numberOfLines={1}>{isVideo ? 'Voice call' : videoSwitchRemaining ? `Video in ${Math.floor(videoSwitchRemaining / 60)}:${String(videoSwitchRemaining % 60).padStart(2, '0')}` : 'Video call'}</Text>
              </TouchableOpacity>
              )}

              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={speakerOn ? 'Turn speaker off' : 'Turn speaker on'}
                accessibilityState={{ selected: speakerOn }}
                onPress={toggleSpeaker}
                style={styles.control}
              >
                <View style={[styles.controlCircle, speakerOn && styles.controlActiveWhite]}>
                  <Ionicons
                    name={speakerOn ? 'volume-high' : 'volume-medium-outline'}
                    size={21}
                    color={speakerOn ? '#170A13' : '#FFFFFF'}
                  />
                </View>
                <Text style={styles.controlText}>{speakerOn ? 'Speaker' : 'Phone'}</Text>
              </TouchableOpacity>

              {/* Separate Bluetooth Audio Output Button — Available on BOTH Audio & Video Calls */}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={bluetoothOn ? 'Switch off Bluetooth audio' : 'Route audio to Bluetooth'}
                accessibilityState={{ selected: bluetoothOn }}
                onPress={toggleBluetooth}
                style={styles.control}
              >
                <View style={[styles.controlCircle, bluetoothOn && styles.controlActiveBlue]}>
                  <Ionicons
                    name="bluetooth"
                    size={21}
                    color={bluetoothOn ? '#FFFFFF' : bluetoothAvailable ? '#8ED6FF' : 'rgba(255,255,255,0.72)'}
                  />
                </View>
                <Text style={styles.controlText} numberOfLines={1}>Bluetooth</Text>
              </TouchableOpacity>

              {/* Video-only Camera On/Off (Flip camera stays one-tap in the top-right header) */}
              {isVideo && (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
                  onPress={toggleCamera}
                  style={styles.control}
                >
                  <View style={[styles.controlCircle, !cameraEnabled && styles.controlActiveWhite]}>
                    <Ionicons
                      name={cameraEnabled ? 'videocam' : 'videocam-off'}
                      size={21}
                      color={!cameraEnabled ? '#170A13' : '#FFFFFF'}
                    />
                  </View>
                  <Text style={styles.controlText}>{cameraEnabled ? 'Video' : 'Cam off'}</Text>
                </TouchableOpacity>
              )}

              {/* Mute Button */}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={muted ? 'Unmute microphone' : 'Mute microphone'}
                accessibilityState={{ selected: muted }}
                onPress={toggleMute}
                style={styles.control}
              >
                <View style={[styles.controlCircle, muted && styles.controlActiveWhite]}>
                  <Ionicons
                    name={muted ? 'mic-off' : 'mic'}
                    size={21}
                    color={muted ? '#170A13' : '#FFFFFF'}
                  />
                </View>
                <Text style={styles.controlText}>{muted ? 'Unmute' : 'Mute'}</Text>
              </TouchableOpacity>

              {/* Red Hangup Button */}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="End call"
                onPress={hangup}
                style={styles.control}
              >
                <View style={[styles.controlCircle, styles.hangup]}>
                  <Ionicons name="call" size={22} color="#FFFFFF" style={{ transform: [{ rotate: '135deg' }] }} />
                </View>
                <Text style={styles.controlText}>End</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#13070F', justifyContent: 'space-between' },
  fullVideo: { ...(StyleSheet.absoluteFill as object) },
  voiceStage: { ...(StyleSheet.absoluteFill as object), alignItems: 'center', justifyContent: 'center', paddingBottom: 70 },
  avatarRingOuter: { width: 192, height: 192, borderRadius: 96, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' },
  avatarRingInner: { width: 158, height: 158, borderRadius: 79, backgroundColor: 'rgba(255,255,255,0.11)', alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 136, height: 136, borderRadius: 68, borderWidth: 3, borderColor: 'rgba(255,255,255,0.85)' },
  waitingVideo: { ...(StyleSheet.absoluteFill as object), alignItems: 'center', justifyContent: 'center', paddingBottom: 90 },
  waitingAvatar: { width: 112, height: 112, borderRadius: 56, borderWidth: 3, borderColor: 'rgba(255,255,255,0.85)' },
  partnerName: { color: '#FFFFFF', fontSize: 25, fontWeight: '900', marginTop: 16, textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  status: { color: 'rgba(255,255,255,0.84)', fontSize: 14, fontWeight: '700', marginTop: 6 },
  routeBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 16, backgroundColor: 'rgba(20,10,18,0.55)', paddingHorizontal: 13, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  routeBadgeText: { color: '#E8F7F1', fontSize: 11, fontWeight: '800' },

  callHeader: { paddingHorizontal: 18, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', zIndex: 10 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerLeft: { flex: 1, alignItems: 'flex-start', gap: 6 },
  securePill: { flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: 'rgba(18,8,15,0.62)', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16 },
  secureText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' },
  timerRow: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(18,8,15,0.55)', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14 },
  headerPartner: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '900' },
  headerDot: { color: 'rgba(255,255,255,0.6)', fontSize: 12 },
  headerTimer: { color: '#73DDBB', fontSize: 12, fontWeight: '800' },
  headerCircle: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(18,8,15,0.62)', alignItems: 'center', justifyContent: 'center' },

  // WhatsApp-style floating Picture-in-Picture self-camera card
  pipContainer: {
    position: 'absolute',
    width: PIP_WIDTH,
    height: PIP_HEIGHT,
    borderRadius: 18,
    zIndex: 20,
    elevation: 10,
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  pipInner: {
    flex: 1,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#25101D',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.88)',
  },
  pipVideo: { width: '100%', height: '100%' },
  pipAvatarFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2B1121' },
  pipFallbackImg: { width: 62, height: 62, borderRadius: 31, borderWidth: 2, borderColor: 'rgba(255,255,255,0.6)' },
  pipCamOffPill: { position: 'absolute', top: 8, right: 8, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center' },
  pipLabelPill: { position: 'absolute', bottom: 7, left: 7, backgroundColor: 'rgba(15,6,12,0.68)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  pipLabelText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '900' },

  bottomArea: { paddingHorizontal: 16, zIndex: 15 },
  whatsappDock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    backgroundColor: 'rgba(22, 10, 18, 0.86)',
    borderRadius: 32,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  control: { alignItems: 'center', gap: 6, minWidth: 54 },
  controlCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlActiveWhite: { backgroundColor: '#FFFFFF' },
  controlActiveBlue: { backgroundColor: '#1E88E5' },
  controlText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  hangup: { backgroundColor: '#E53935' },

  incomingActions: { flexDirection: 'row', justifyContent: 'space-evenly', paddingBottom: 24 },
  incomingCol: { alignItems: 'center', gap: 8 },
  actionButton: { width: 70, height: 70, borderRadius: 35, alignItems: 'center', justifyContent: 'center' },
  decline: { backgroundColor: '#E53935' },
  accept: { backgroundColor: '#25D366' },
  actionLabel: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
});
