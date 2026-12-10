import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const licenses = [
  ['Inter Variable', 'node_modules/@fontsource-variable/inter/LICENSE'],
  ['Noto Sans SC Variable (Fontsource)', 'node_modules/@fontsource-variable/noto-sans-sc/LICENSE'],
  ['Noto Sans SC UI subset', 'desktop/fonts/OFL.txt'],
  ['Material Symbols by Google (attribution)', 'third-party/material-symbols-notice.txt'],
  ['Apache License 2.0 for Material Symbols', 'third-party/material-symbols-apache-2.0.txt'],
  ['React', 'node_modules/react/LICENSE'],
  ['React DOM', 'node_modules/react-dom/LICENSE'],
  ['Scheduler', 'node_modules/scheduler/LICENSE'],
  ['Vite runtime helpers', 'node_modules/vite/LICENSE.md'],
];

export async function thirdPartyNotices() {
  return (await Promise.all(licenses.map(async ([label, file]) =>
    label + '\n' + await readFile(path.join(root, file), 'utf8')
  ))).join('\n\n');
}
