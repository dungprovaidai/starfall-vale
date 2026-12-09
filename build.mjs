// Bundles the game into one self-contained file: dist/index.html
import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const dev = process.argv.includes('--dev');

const result = await esbuild.build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: !dev,
  format: 'iife',
  target: 'es2022',
  write: false,
  legalComments: 'eof',
  logOverride: { 'empty-import-meta': 'silent' },
});

const font = (family, pkg, weight) => {
  const data = readFileSync(`node_modules/@fontsource/${pkg}/files/${pkg}-latin-${weight}-normal.woff2`).toString('base64');
  return `@font-face{font-family:'${family}';font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${data}) format('woff2')}`;
};
const fonts = [font('Cinzel', 'cinzel', 600), font('Cinzel', 'cinzel', 700), font('Spectral', 'spectral', 400), font('Spectral', 'spectral', 500)].join('\n');

const css = `${fonts}\n${readFileSync('src/styles.css', 'utf8')}`;
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('src/index.html', 'utf8')
  .replace('/*__CSS__*/', () => css)
  .replace('/*__JS__*/', () => js);

mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html);
console.log(`dist/index.html  ${(html.length / 1048576).toFixed(2)} MB`);
