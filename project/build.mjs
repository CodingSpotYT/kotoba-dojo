import { build } from 'esbuild';
import fs from 'fs';
import path from 'path';

const out = 'dist';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// kuromoji's browser dictionary loader imports Node's `path`; provide a minimal join().
const pathShim = path.resolve('src/shared/path-shim.js');
fs.writeFileSync(pathShim, `// Keeps the URL scheme intact (chrome-extension://id/...) while collapsing duplicate slashes elsewhere.
export const join = (...parts) => {
  const s = parts.filter(Boolean).join('/');
  const m = /^([a-z][a-z0-9+.-]*:\\/\\/)/i.exec(s);
  const head = m ? m[1] : '';
  return head + s.slice(head.length).replace(/\\/{2,}/g, '/');
};
export default { join };
`);

const common = { bundle: true, format: 'iife', target: 'chrome116', minify: true, logLevel: 'warning', alias: { path: pathShim }, loader: { '.css': 'text' }, define: { 'process.env.NODE_ENV': '"production"' } };
const entries = {
  'content.js': 'src/content/main.js',
  'youtube-main.js': 'src/content/youtube-main.js',
  'background.js': 'src/background/sw.js',
  'offscreen.js': 'src/offscreen/offscreen.js',
  'engine.js': 'src/engine/worker.js',
  'popup.js': 'src/popup/popup.js',
  'options.js': 'src/options/options.js',
};
for (const [o, i] of Object.entries(entries)) await build({ ...common, entryPoints: [i], outfile: `${out}/${o}` });

for (const f of fs.readdirSync('static')) fs.copyFileSync(`static/${f}`, `${out}/${f}`);
fs.copyFileSync('src/content/content.css', `${out}/content.css`);
fs.copyFileSync('src/ui/ui.css', `${out}/ui.css`);
fs.cpSync('dict', `${out}/dict`, { recursive: true });
fs.cpSync('node_modules/kuromoji/dict', `${out}/kuromoji-dict`, { recursive: true });
fs.mkdirSync(`${out}/icons`, { recursive: true });
console.log('built ->', out);
