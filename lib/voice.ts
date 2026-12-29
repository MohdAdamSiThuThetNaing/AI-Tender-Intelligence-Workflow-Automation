import { agentAi, isPaused, track } from './agents/run';
import type { User } from './auth';
import { badRequest, conflict } from './errors';
import { listTenders } from './register';
import { getSettings } from './settings';

export const MAX_SECONDS = 60;
const RATE = 16_000;
/** One minute of 16-bit sound, one channel, with some room for the end of a recording. */
export const MAX_BYTES = 44 + (MAX_SECONDS + 2) * RATE * 2;

/** The app sends one simple format. Anything else is refused before it reaches the AI. Returns the length in seconds. */
export function checkWav(b: Buffer) {
  const ok = b.length > 44 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 16) === 'WAVEfmt ' && b.toString('latin1', 36, 40) === 'data'
    && b.readUInt16LE(20) === 1 && b.readUInt16LE(22) === 1 && b.readUInt32LE(24) === RATE && b.readUInt16LE(34) === 16;
  if (!ok) throw badRequest('This is not a recording from the app.');
  const seconds = (b.length - 44) / (RATE * 2);
  if (seconds < 0.4) throw badRequest('The recording is too short. Ask your question, then press Stop.');
  return seconds;
}

/** Turns a spoken question into text. The recording is only in memory and is never saved. */
export async function transcribe(user: User, audio: Buffer) {
  if (await isPaused('assistant')) throw conflict('The Tender Assistant is paused. An administrator can turn it on under Agents.');
  const p = agentAi('assistant', await getSettings());
  if (!p.transcribe) throw conflict('Asking by voice needs AI. Type your question instead.');
  const seconds = checkWav(audio);
  // Names help with spelling. They come only from tenders that this person may see.
  const names = (await listTenders(user)).slice(0, 100).map((t) => `${t.code} ${t.title}`);
  return track('assistant', { label: 'A spoken question', userId: user.id }, async (note) => {
    note({ summary: '', provider: p.name });
    const text = (await p.transcribe!(audio, names)).trim().replace(/\s+/g, ' ').slice(0, 2000);
    const heard = text.length > 1 && !/\[no speech\]/i.test(text);
    note({ summary: heard ? `Wrote down ${Math.round(seconds)} seconds of speech.` : 'No speech was heard.' });
    if (!heard) throw badRequest('No question was heard. Speak closer to the microphone and try again.');
    return { text };
  });
}
