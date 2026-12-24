import { Chat } from '@/components/chat';
import { ai } from '@/lib/ai';
import { requireUser } from '@/lib/session';
export default async function Page() { await requireUser(); return <><h1>Ask about your tenders</h1><Chat provider={ai().name} isAi={ai().isAi} suggestions={['Which tenders are closing within the next seven days?', 'Which tenders are waiting for approval?', 'Show all tenders we lost and the reasons why.']} /></>; }
