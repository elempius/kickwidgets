import { readFileSync } from 'node:fs';

// The page HTML embeds one classic script; tests execute it in a vm.
export const pageScript = html => html.match(/<script>([\s\S]*?)<\/script>/)[1];

// Wrangler loads these files as text modules; under node we read them directly.
export const sourceText = name => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
