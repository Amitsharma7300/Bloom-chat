export function oneViewLabel(type: string, opened: boolean) {
  if (opened) return 'Opened';
  return type === 'video' ? 'Play' : 'View';
}

export function isChatAtBottom(offset: number, viewport: number, content: number) {
  return content - viewport - Math.max(0, offset) <= 2;
}
