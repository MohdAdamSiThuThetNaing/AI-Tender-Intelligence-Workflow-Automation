import { LoginForm } from '@/components/login';
const PATH: [string, string, boolean?][] = [['Identified', 'AI reads and scores'], ['Pursuit', 'Portfolio Leader decides', true], ['Preparation', 'Folder and documents'], ['Go / No-Go', 'Executive decides', true], ['Proposal', 'Compliance matrix'], ['Submission', 'Sent by a person'], ['Result', 'Won or lost, with lessons']];
export default function Page() {
  return <div className="login">
    <header><div><h1>Tender Buddy 2027</h1><p>From the first email to the final result. AI advises, people decide.</p></div>
      <ol className="path" aria-label="The stages of a tender">{PATH.map(([a, b, person]) => <li key={a} className={person ? 'person' : ''}>{a}<span>{b}</span></li>)}</ol></header>
    <main><h2 style={{ fontSize: '1.7rem' }}>Sign in</h2><LoginForm /></main>
  </div>;
}
