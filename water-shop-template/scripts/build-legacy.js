import { build } from 'esbuild';

await build({
  entryPoints: ['public/app.js'],
  outfile: 'public/app.legacy.js',
  target: ['chrome58'],
  minify: true,
  legalComments: 'none'
});
