import { createRoot } from 'react-dom/client';
import { Build } from './Build';
import { Extremes } from './Extremes';
import { linesOfFigures } from './Same';
import './theme.css';

// ?view=build で「作る」の見本、?view=same で図の文字の一覧、無ければ、値の端での断面図
const view = new URLSearchParams(location.search).get('view');
createRoot(document.getElementById('root') as HTMLElement).render(view === 'build' ? <Build /> : view === 'same' ? <pre id="lines">{linesOfFigures()}</pre> : <Extremes />);
