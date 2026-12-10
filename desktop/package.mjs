import { packager } from '@electron/packager';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { thirdPartyNotices } from '../web/licenses.mjs';

const root = path.resolve(import.meta.dirname, '..');
const electronVersion = '45.6.1';
const name = 'Focus Space';
const appBundleId = 'app.focusspace.desktop';
const platform = process.platform;
const mac = platform === 'darwin';
const arch = process.env.FOCUS_SPACE_ARCH ?? process.arch;
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
if (!(mac && ['arm64', 'x64'].includes(arch)) && !(platform === 'win32' && arch === 'x64')) {
  throw new Error('Build with macOS (arm64 or x64), or Windows x64.');
}

const work = path.join(root, 'work');
const outputs = path.resolve(root, process.env.FOCUS_SPACE_OUTPUT_DIR || 'outputs/Focus Space ' + version);
await mkdir(work, { recursive: true });
await mkdir(outputs, { recursive: true });
const staging = await mkdtemp(path.join(work, 'package-'));
const source = path.join(staging, 'source');
const previous = path.join(staging, 'previous');
const target = path.join(outputs, mac ? name + '.app' : name + '-win32-' + arch);
const cache = path.join(work, 'electron-cache');
const zipName = `electron-v${electronVersion}-${platform}-${arch}.zip`;
const zip = path.join(cache, zipName);

async function verifiedCache() {
  const checksum = path.join(cache, `SHASUMS256-${electronVersion}.txt`);
  if (!existsSync(zip) || !existsSync(checksum)) return undefined;
  const line = (await readFile(checksum, 'utf8')).split('\n').find(row => row.trimEnd().endsWith(' *' + zipName)
    || row.trimEnd().endsWith('  ' + zipName));
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(zip)) hash.update(chunk);
  if (!line || hash.digest('hex') !== line.slice(0, 64)) throw new Error('The cached Electron archive failed checksum verification.');
  return cache;
}

try {
  await mkdir(source);
  await Promise.all([
    copyFile(path.join(import.meta.dirname, 'main.cjs'), path.join(source, 'main.cjs')),
    ...['preload.cjs', 'surfaces.cjs', 'ipc-schema.cjs', 'experience.cjs'].map(file =>
      copyFile(path.join(import.meta.dirname, file), path.join(source, file))),
    copyFile(path.join(root, 'web/static/pwa/icon-192.png'), path.join(source, 'app-icon.png')),
    cp(path.join(import.meta.dirname, 'status-icons'), path.join(source, 'status-icons'), { recursive: true }),
    cp(path.join(root, 'dist'), path.join(source, 'web'), {
      recursive: true, filter: entry => !path.basename(entry).startsWith('export-focus-space.'),
    }),
    writeFile(path.join(source, 'package.json'), JSON.stringify({
      name: 'focus-space', productName: name, version, main: 'main.cjs',
      author: 'Focus Space', description: 'Focus timer and personal insights',
    })),
  ]);
  const packagedWeb = path.join(source, 'web');
  const fontSource = path.join(import.meta.dirname, 'fonts');
  const index = path.join(packagedWeb, 'index.html');
  await Promise.all([
    copyFile(path.join(fontSource, 'NotoSansSC-Variable.ttf'), path.join(packagedWeb, 'assets/NotoSansSC-Variable.ttf')),
    copyFile(path.join(fontSource, 'desktop-fonts.css'), path.join(packagedWeb, 'assets/desktop-fonts.css')),
    writeFile(index, (await readFile(index, 'utf8')).replace('</head>', '<link rel="stylesheet" href="/assets/desktop-fonts.css"></head>')),
    writeFile(path.join(source, 'THIRD-PARTY-LICENSES.txt'), await thirdPartyNotices()),
  ]);
  const [bundle] = await packager({
    dir: source, out: path.join(staging, 'release'), name, platform, arch, electronVersion,
    electronZipDir: await verifiedCache(), prune: false, asar: true, appBundleId,
    appCategoryType: 'public.app-category.productivity', appVersion: version,
    icon: path.join(import.meta.dirname, mac ? 'icon.icns' : 'icon.ico'),
  });
  const built = mac ? path.join(bundle, name + '.app') : bundle;
  if (mac) {
    execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', built], { stdio: 'inherit' });
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', built], { stdio: 'inherit' });
  }
  if (existsSync(target)) await rename(target, previous);
  try {
    await rename(built, target);
  } catch (error) {
    if (existsSync(previous)) await rename(previous, target);
    throw error;
  }
  console.log(target);
} finally {
  // Preserve the prior app if an interrupted replacement leaves no output.
  if (!existsSync(previous) || existsSync(target)) await rm(staging, { recursive: true, force: true });
}
