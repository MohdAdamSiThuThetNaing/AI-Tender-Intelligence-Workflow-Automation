import { gemini } from './gemini';
import { rules } from './rules';
export const ai = () => (process.env.GEMINI_API_KEY ? gemini : rules);
