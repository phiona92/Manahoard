import { useEffect, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { t } from '../i18n.ts';

/** Null while there is no text, empty if it is too long for one code. */
export function qrOf(text: string): string | null {
  if (!text) return null;
  try { const q = qrcode(0, 'L'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 12, scalable: true }); } catch { return ''; }
}

/** Reads a code with the camera. The library for it is only loaded here. */
export function Reader({ hint, paste, go, known, onText }: { hint: string; paste: string; go: string; /** Whether a code is of the wanted kind; others are passed over. */ known: (s: string) => boolean; onText: (s: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'on' | 'off'>('on');
  const [text, setText] = useState('');
  const told = useRef({ known, onText });
  told.current = { known, onText };
  useEffect(() => {
    let live = true, stream: MediaStream | null = null, timer: ReturnType<typeof setTimeout>;
    void (async () => {
      try {
        const [{ default: read }, s] = await Promise.all([import('jsqr'), navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } } })]);
        stream = s;
        if (!live) return s.getTracks().forEach((x) => x.stop());
        const v = video.current!, c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true })!;
        v.srcObject = s;
        await v.play().catch(() => undefined);
        // Whether a dense code is read depends on how its dots meet the pixels, so each look uses another size.
        const sizes = [1440, 900, 1200, 700];
        let turn = 0;
        const look = () => {
          if (!live) return;
          if (v.videoWidth) {
            const k = Math.min(1, sizes[turn++ % sizes.length]! / Math.max(v.videoWidth, v.videoHeight));
            c.width = v.videoWidth * k; c.height = v.videoHeight * k;
            ctx.drawImage(v, 0, 0, c.width, c.height);
            const hit = read(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
            if (hit?.data && told.current.known(hit.data)) return told.current.onText(hit.data);
          }
          timer = setTimeout(look, 80);
        };
        look();
      } catch { if (live) setState('off'); }
    })();
    return () => { live = false; clearTimeout(timer); stream?.getTracks().forEach((x) => x.stop()); };
  }, []);
  return <>
    <p>{hint}</p>
    {state === 'on' ? <video ref={video} className="reader" playsInline muted /> : <p className="hint warn flat">{t('camDenied')}</p>}
    <form className="inline" onSubmit={(e) => { e.preventDefault(); onText(text); }}><input className="text" value={text} placeholder={paste} aria-label={paste} onChange={(e) => setText(e.target.value)} /><button className="btn" disabled={!text.trim()}>{go}</button></form>
  </>;
}
