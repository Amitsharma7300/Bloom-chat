import React from 'react';

export default function ChatVideo({ source }: { source: string }) {
  return <video src={source} autoPlay controls controlsList="nodownload" disablePictureInPicture style={{ width: '100%', height: '70%', objectFit: 'contain' }} />;
}
