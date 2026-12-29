'use client';
import { useEffect, useRef, useState } from 'react';

const RATE = 16_000, MAX = 60;

/** Makes a small, plain sound file from whatever format this browser records. */
async function toWav(blob: Blob) {
  const ctx = new AudioContext();
  let sound: AudioBuffer;
  try { sound = await ctx.decodeAudioData(await blob.arrayBuffer()); } finally { ctx.close(); }
  const off = new OfflineAudioContext(1, Math.max(1, Math.min(Math.ceil(sound.duration * RATE), (MAX + 1) * RATE)), RATE), src = off.createBufferSource();
  src.buffer = sound; src.connect(off.destination); src.start();
  const x = (await off.startRendering()).getChannelData(0), v = new DataView(new ArrayBuffer(44 + x.length * 2));
  const word = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, x.length * 2, true);
  let peak = 0;
  x.forEach((s, i) => { const c = Math.max(-1, Math.min(1, s)); peak = Math.max(peak, Math.abs(c)); v.setInt16(44 + i * 2, c * 32767, true); });
  return { file: new Blob([v], { type: 'audio/wav' }), silent: peak < 0.01 };
}

const why = (e: any) => e?.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it for this page in your browser, then try again.'
  : e?.name === 'NotFoundError' ? 'No microphone was found.' : e?.name === 'NotReadableError' ? 'Another app is using the microphone. Close it and try again.' : e?.message || 'The recording did not work. Type your question instead.';

async function write(file: Blob) {
  const r = await fetch('/api/assistant/voice', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: file }).catch(() => { throw new Error('The server could not be reached. Check your connection and try again.'); });
  if (r.status === 401) { location.href = '/login'; throw new Error('Please sign in.'); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error?.message ?? 'Something went wrong.');
  return j.text as string;
}

const Svg = ({ d }: { d: string }) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={d} /></svg>;
const MIC = 'M12 3.500a3 3 0 00-3 3V11a3 3 0 006 0V6.500a3 3 0 00-3-3zM5.500 11a6.500 6.500 0 0013 0M12 17.500V21';

export type VoiceState = 'off' | 'starting' | 'on' | 'writing';
/** Records one question. The microphone is on only between the two presses. */
export function useVoice(onText: (t: string) => void, onError: (m: string) => void) {
  const [state, setState] = useState<VoiceState>('off'), [seconds, setSeconds] = useState(0), [stream, setStream] = useState<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null), run = useRef(0), cb = useRef({ onText, onError }); cb.current = { onText, onError };
  const release = (s?: MediaStream | null) => { s?.getTracks().forEach((t) => t.stop()); setStream(null); };
  const cancel = () => { run.current++; const r = rec.current; rec.current = null; if (r?.state === 'recording') r.stop(); release(r?.stream); setState('off'); };
  const start = async () => {
    const id = ++run.current, mine = () => run.current === id;
    cb.current.onError(''); setSeconds(0); setState('starting');
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error(window.isSecureContext ? 'This browser cannot record sound. Type your question instead.' : 'The microphone works only on a secure address (https) or on localhost.');
      const s = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      if (!mine()) return s.getTracks().forEach((t) => t.stop());
      const r = new MediaRecorder(s), parts: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      r.onstop = async () => {
        if (!mine()) return;
        rec.current = null; release(s); setState('writing');
        try {
          const { file, silent } = await toWav(new Blob(parts, { type: r.mimeType }));
          if (silent) throw new Error('No question was heard. Check that the right microphone is on, then try again.');
          const text = await write(file);
          if (mine()) { setState('off'); cb.current.onText(text); }
        } catch (e) { if (mine()) { setState('off'); cb.current.onError(why(e)); } }
      };
      rec.current = r; r.start(); setStream(s); setState('on');
    } catch (e) { if (mine()) { setState('off'); cb.current.onError(why(e)); } }
  };
  const stop = () => { if (rec.current?.state === 'recording') rec.current.stop(); };
  useEffect(() => {
    if (state !== 'on') return;
    const from = Date.now(), t = setInterval(() => { const n = Math.floor((Date.now() - from) / 1000); setSeconds(n); if (n >= MAX) stop(); }, 250);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel(); };
    addEventListener('keydown', key);
    return () => { clearInterval(t); removeEventListener('keydown', key); };
  }, [state]);
  // Leaving the page turns the microphone off.
  useEffect(() => () => { run.current++; const r = rec.current; rec.current = null; if (r?.state === 'recording') r.stop(); r?.stream.getTracks().forEach((t) => t.stop()); }, []);
  return { state, seconds, stream, start, stop, cancel };
}

/** Bars that follow the real loudness, so a person sees that the microphone hears them. */
function Level({ stream }: { stream: MediaStream }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const ctx = new AudioContext(), a = ctx.createAnalyser(); a.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(a);
    const data = new Uint8Array(a.fftSize), past: number[] = Array(28).fill(0);
    const t = setInterval(() => {
      a.getByteTimeDomainData(data);
      let m = 0; for (const v of data) m = Math.max(m, Math.abs(v - 128) / 128);
      past.push(Math.min(1, m * 2.2)); past.shift();
      [...(box.current?.children ?? [])].forEach((x, i) => { (x as HTMLElement).style.transform = `scaleY(${0.1 + past[i] * 0.9})`; });
    }, 70);
    return () => { clearInterval(t); ctx.close(); };
  }, [stream]);
  return <span className="level" ref={box} aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} />)}</span>;
}

export const MicButton = ({ v, disabled }: { v: ReturnType<typeof useVoice>; disabled: boolean }) => <button type="button" className="mic" title="Ask by voice" aria-label="Ask by voice" disabled={disabled} onClick={v.start}><Svg d={MIC} /></button>;

/** Takes the place of the text field while a question is spoken. */
export function VoiceBar({ v }: { v: ReturnType<typeof useVoice> }) {
  const left = MAX - v.seconds, stop = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (v.state === 'on') stop.current?.focus(); }, [v.state]);
  return <div className="voice" role="group" aria-label="Ask by voice">
    <span className={`voice-dot ${v.state === 'on' ? 'on' : ''}`}><Svg d={MIC} /></span>
    <span className="voice-text" role="status">{v.state === 'starting' ? 'Allow the microphone…' : v.state === 'writing' ? 'Writing down your question…' : 'Listening. Ask your question.'}</span>
    {v.state === 'on' && v.stream && <Level stream={v.stream} />}
    {v.state === 'on' && <span className="voice-time small" aria-hidden="true">{left <= 10 ? `${left} s left` : `0:${String(v.seconds).padStart(2, '0')}`}</span>}
    <button type="button" onClick={v.cancel}>Cancel</button>
    {v.state === 'on' && <button type="button" className="main" ref={stop} onClick={v.stop}>Stop and ask</button>}
  </div>;
}
