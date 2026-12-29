import { defaultModel, gemini } from './gemini';
import { rules } from './rules';
/** "model" is the choice of one agent. Empty means the model in GEMINI_MODEL. "lessons" are the approved lessons of that agent. */
export const ai = (model = '', lessons: string[] = []) => (process.env.GEMINI_API_KEY ? gemini(model || defaultModel(), lessons) : rules);
export { defaultModel };
