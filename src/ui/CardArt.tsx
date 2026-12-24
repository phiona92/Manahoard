import { useState } from 'react';
import { imageUrl } from '../data/client.ts';

/** The picture as Scryfall delivers it, or a plain card with the name if there is none or no connection. */
export function CardArt({ sid, name, type, size = 'grid', back, img = true }: { sid: string; name: string; type: string; size?: 'thumb' | 'grid' | 'display'; back?: boolean; img?: boolean }) {
  const [failed, setFailed] = useState('');
  const url = imageUrl(sid, size, back);
  if (!img || failed === url) return <span className="art blank"><b>{name}</b><span>{type}</span></span>;
  return <img className="art" src={url} alt="" loading="lazy" decoding="async" crossOrigin="anonymous" onError={() => setFailed(url)} />;
}
