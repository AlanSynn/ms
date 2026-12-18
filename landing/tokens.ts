// The app's chrome tokens (index.html, DESIGN.md "Chrome") for the static pages
// beside it: the landing page and the class space teacher page use no colors of
// their own. This copies the --ms-* declarations a stylesheet refers to, with the
// tokens those declarations refer to in turn.
export const chromeTokens = (indexHtml: string, css: string, source = 'landing/landing.css') => {
  const block = indexHtml.match(/:root\s*\{([^}]*)\}/)?.[1];
  if (!block) throw new Error('index.html has no :root token block.');
  const declarations = new Map([...block.matchAll(/(--ms-[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
  const used = new Set<string>();
  const visit = (text: string) => {
    for (const [, name] of text.matchAll(/var\((--ms-[\w-]+)/g)) {
      if (used.has(name)) continue;
      const value = declarations.get(name);
      if (value === undefined) throw new Error(`${source} uses ${name}, which index.html does not define.`);
      used.add(name);
      visit(value);
    }
  };
  visit(css);
  return `:root{${[...used].sort().map(name => `${name}:${declarations.get(name)};`).join('')}}`;
};
