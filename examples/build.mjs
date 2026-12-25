// お試しページを1枚の HTML にまとめる。examples/dist/index.html ができる。
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const result = await build({ entryPoints: [join(here, 'main.js')], bundle: true, format: 'iife', minify: true, write: false });
const js = result.outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = readFileSync(join(here, 'index.html'), 'utf8').replace('/*__JS__*/', () => js);
mkdirSync(join(here, 'dist'), { recursive: true });
writeFileSync(join(here, 'dist', 'index.html'), html);
console.log('wrote examples/dist/index.html');
