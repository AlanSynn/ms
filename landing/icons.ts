// The step strip on the landing page shows the same icons as the app's workflow
// rail, rendered once at build time to inline SVG (lucide marks them
// aria-hidden), so the page needs no script or icon font for them.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StagePaneNavIcon, type StageIconName } from '../components/stages/stageLayout';

export const stageIconSvg = (stage: StageIconName) =>
  renderToStaticMarkup(createElement(StagePaneNavIcon, { icon: stage }));
