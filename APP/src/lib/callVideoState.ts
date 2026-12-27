type VideoTrack = { readyState?: string; enabled?: boolean; muted?: boolean };
export function hasLiveVideo(stream: { getVideoTracks?: () => VideoTrack[] } | null): boolean {
  return Boolean(stream?.getVideoTracks?.().some(track => track.readyState !== 'ended' && track.enabled !== false && track.muted !== true));
}

export function callVideoLayout({ isVideo, connected, hasRemoteStream, remoteHasLiveVideo, localCameraEnabled, remoteCameraEnabled, swapped }: {
  isVideo: boolean; connected: boolean; hasRemoteStream: boolean; remoteHasLiveVideo: boolean;
  localCameraEnabled: boolean; remoteCameraEnabled: boolean; swapped: boolean;
}) {
  // An established call keeps its remote stage even when that camera has no playable track.
  const hasBothStreams = isVideo && (hasRemoteStream || connected);
  const mainShowsLocal = isVideo && (!hasBothStreams || swapped);
  const pipShowsLocal = !swapped;
  const remoteCameraOff = !remoteCameraEnabled || !remoteHasLiveVideo;
  return {
    hasBothStreams, mainShowsLocal, pipShowsLocal,
    mainCameraOff: mainShowsLocal ? !localCameraEnabled : remoteCameraOff,
    pipCameraOff: pipShowsLocal ? !localCameraEnabled : remoteCameraOff,
  };
}
