// Prints the two pages of the first dialog as plain HTML. The build puts them into the start page (startPage in
// vite.config.ts), and runtime/firstScreen.ts shows them on a first visit until the app is here. They come from the
// component that the app itself shows, so they look the same.
import { renderToStaticMarkup } from 'react-dom/server';

import { GettingStartedDialog } from '../components/shell/GettingStartedDialog';
import { enabledLessons } from '../landing/content';

/** What a student can press before the app is here. Files, and what the browser remembers, have to wait for it. */
const ANSWERED = /^(?:getting-started-(?:close|card-guided|card-humanoid)|guided-project-card-[\w-]+)$/;

const nothing = () => undefined;
const page = (startsWithGuides: boolean) => renderToStaticMarkup(<GettingStartedDialog guidedLessons={enabledLessons()}
  startsWithGuides={startsWithGuides} hideForSession={false} onLesson={nothing} onSample={nothing} onPackage={nothing}
  onOpenProject={nothing} onRecover={nothing} onHideForSessionChange={nothing} onClose={nothing} />)
  .replace(/<(button|input)([^>]*?)(\/?>)/g, (_tag, name: string, attributes: string, end: string) => {
    const id = /data-testid="([^"]*)"/.exec(attributes)?.[1] ?? '';
    return `<${name}${ANSWERED.test(id) ? ` data-press="${id}"` : ' disabled'}${attributes}${end}`;
  })
  .replace(/ data-(?!press=)[\w-]+="[^"]*"/g, '');

process.stdout.write(page(false) + page(true));
