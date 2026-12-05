// Lets node:test import the CSS and client scripts that Wrangler loads as text modules.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const textFile = /\.css$|-client\.js$/;

registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith('file:') && textFile.test(new URL(url).pathname)) {
      return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(readFileSync(fileURLToPath(url), 'utf8'))};` };
    }
    return nextLoad(url, context);
  }
});
