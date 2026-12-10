import { createHash } from 'node:crypto';
import { cp, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { thirdPartyNotices } from './licenses.mjs';

const root = path.resolve(import.meta.dirname, '..');
const output = path.join(root, 'dist-web');
await cp(path.join(import.meta.dirname, 'static'), output, { recursive: true });
const index = path.join(output, 'index.html');
const html = (await readFile(index, 'utf8')).replace('</head>', `    <link rel="manifest" href="./manifest.webmanifest" />
    <link rel="apple-touch-icon" href="./pwa/icon-192.png" />
    <link rel="stylesheet" href="./pwa/fonts.css" />
    <script type="module" src="./pwa/register.js"></script>
  </head>`);
await writeFile(index, html);
await writeFile(path.join(output, 'THIRD-PARTY-LICENSES.txt'), await thirdPartyNotices());
const worker = await readFile(path.join(import.meta.dirname, 'service-worker.js'), 'utf8');
const files = (await readdir(output, { recursive: true, withFileTypes: true }))
  .filter(item => item.isFile()).map(item => path.relative(output, path.join(item.parentPath, item.name))).sort();
const hash = createHash('sha256').update(worker);
for (const file of files) hash.update(file).update(await readFile(path.join(output, file)));
const urls = ['./', ...files.map(file => './' + file.split(path.sep).join('/'))];
const version = hash.digest('hex').slice(0, 20);
await writeFile(path.join(output, 'sw.js'),
  `const buildVersion = ${JSON.stringify(version)};\nconst buildFiles = ${JSON.stringify(urls)};\n${worker}`);
console.log(`Prepared static web release ${version}: ${files.length} local files.`);
