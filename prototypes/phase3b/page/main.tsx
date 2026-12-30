import { createRoot } from 'react-dom/client';
import { Build } from './Build';
import { effectsOf } from './Effects';
import { Extremes, sweepOf } from './Extremes';
import { linesOfFigures } from './Same';
import './theme.css';

// ?view=build で「作る」の見本、?view=same で図の文字の一覧、?view=sweep で端の寸法の 1 サイクル、?view=effects で欄ごとに図の変わる所、無ければ、値の端での断面図
const view = new URLSearchParams(location.search).get('view');
createRoot(document.getElementById('root') as HTMLElement).render(view === 'build' ? <Build /> : view === 'same' ? <pre id="lines">{linesOfFigures()}</pre> : view === 'sweep' ? <pre id="lines">{sweepOf()}</pre> : view === 'effects' ? <pre id="lines">{effectsOf()}</pre> : <Extremes />);
