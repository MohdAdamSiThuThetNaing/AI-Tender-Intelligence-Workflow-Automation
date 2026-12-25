import { LoginForm } from '@/components/login';
export default function Page() {
  return <div className="login">
    <header><h1>AI Tender Intelligent Workflow Automation</h1><p>From the first email to the final result. AI advises, people decide.</p></header>
    <main><h2 style={{ fontSize: '1.5rem' }}>Sign in</h2><LoginForm /></main>
  </div>;
}
