export const recTone = (r?: string | null) => (r === 'Go' ? 'good' : r === 'No-Go' ? 'bad' : r ? 'warn' : '');
