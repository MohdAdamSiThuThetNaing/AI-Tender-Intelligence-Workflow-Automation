import { defaultModel, gemini } from './gemini';
import { rules } from './rules';
/** "model" is the choice of one agent. Empty means the model in GEMINI_MODEL. */
export const ai = (model = '') => (process.env.GEMINI_API_KEY ? gemini(model || defaultModel()) : rules);
export { defaultModel };
