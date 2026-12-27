import { useEffect, useState } from 'react';
import { Text } from './ThemedPrimitives';
import { useVideoPlayer, VideoView } from 'expo-video';
import * as FileSystem from 'expo-file-system/legacy';

export default function ChatVideo({ source }: { source: string }) {
  const [error, setError] = useState('');
  const player = useVideoPlayer(null);
  useEffect(() => {
    let active = true;
    const match = /^data:video\/(mp4|quicktime|webm);base64,(.+)$/.exec(source);
    if (!match || !FileSystem.cacheDirectory) { setError('Video unavailable'); return; }
    const uri = `${FileSystem.cacheDirectory}bloom-video-${Date.now()}-${Math.random().toString(36).slice(2)}.${match[1] === 'quicktime' ? 'mov' : match[1]}`;
    void (async () => {
      try {
        await FileSystem.writeAsStringAsync(uri, match[2], { encoding: FileSystem.EncodingType.Base64 });
        if (!active) { await FileSystem.deleteAsync(uri, { idempotent: true }); return; }
        await player.replaceAsync(uri);
        if (active) player.play();
      } catch { if (active) setError('Could not play this video'); }
    })();
    const status = player.addListener('statusChange', event => { if (active && event.status === 'error') setError('Could not play this video'); });
    return () => {
      active = false;
      status.remove();
      try { player.pause(); } catch { /* The hook may already have released the player. */ }
      void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
    };
  }, [source, player]);
  if (error) return <Text style={{ color: '#FFFFFF' }}>{error}</Text>;
  return <VideoView player={player} nativeControls contentFit="contain" allowsPictureInPicture={false} style={{ width: '100%', height: '70%' }} />;
}
