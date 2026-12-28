import { Chat } from '@/components/chat';
import { agentAi } from '@/lib/agents/run';
import { requireUser } from '@/lib/session';
import { getSettings } from '@/lib/settings';
export default async function Page() { await requireUser(); const p = agentAi('assistant', await getSettings()); return <><h1>Ask about your tenders</h1><Chat provider={p.name} isAi={p.isAi} suggestions={['Which tenders are closing within the next seven days?', 'Which tenders are waiting for approval?', 'Show all tenders we lost and the reasons why.']} /></>; }
