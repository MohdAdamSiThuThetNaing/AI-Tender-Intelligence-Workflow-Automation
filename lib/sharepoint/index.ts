import type { Settings } from '../settings';
import { simulated } from './simulated';
import type { SharePointProvider } from './types';
/** The only place that chooses a provider. A Microsoft Graph provider plugs in here. */
export const sharepoint = (s: Settings): SharePointProvider => simulated(s.general.simulateOutage);
