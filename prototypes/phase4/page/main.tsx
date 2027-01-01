import { createRoot } from 'react-dom/client';
import { HelpDialog } from './Dialog';
import './theme.css';

// ?lang=en で英語、?tab=engines で、初めに開くタブ
const params = new URLSearchParams(location.search);
createRoot(document.getElementById('root') as HTMLElement).render(<HelpDialog language={params.get('lang') === 'en' ? 'en' : 'ja'} start={{ tab: params.get('tab') === 'start' ? 'start' : 'engines', top: 0 }} onClose={() => undefined} />);
