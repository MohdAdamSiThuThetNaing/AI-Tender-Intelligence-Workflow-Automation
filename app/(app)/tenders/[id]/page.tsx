import { notFound } from 'next/navigation';
import { TenderView } from '@/components/tender';
import { agentAi } from '@/lib/agents/run';
import { tenderDetail } from '@/lib/detail';
import { AppError } from '@/lib/errors';
import { requireUser } from '@/lib/session';
import { getSettings } from '@/lib/settings';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const d = await tenderDetail(u, (await params).id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  return <TenderView initial={JSON.parse(JSON.stringify(d))} portfolios={(await getSettings()).profile.portfolios} isAi={agentAi('assistant', await getSettings()).isAi} me={{ role: u.role, portfolio: u.portfolio }} />;
}
