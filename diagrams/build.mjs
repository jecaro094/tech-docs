// Regenerates public/docs/diagrams/<name>-{dark,light}.webp from diagrams/<name>.json
// with archify (https://github.com/tt-a1i/archify, built with 3.3.4).
//
//   node diagrams/build.mjs              # every diagram
//   node diagrams/build.mjs iot-sequence # just one
//
// Expects an archify checkout next to this repo; override with ARCHIFY_DIR
// (the folder that contains bin/archify.mjs). Not part of `npm run build`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const archify = process.env.ARCHIFY_DIR ?? path.resolve(here, '../../archify/archify');
const site = path.resolve(here, '../public/docs/diagrams');

if (!fs.existsSync(path.join(archify, 'bin/archify.mjs'))) {
  throw new Error(`archify not found in ${archify}; clone it or set ARCHIFY_DIR`);
}

const run = (args) =>
  execFileSync('node', ['bin/archify.mjs', ...args], { cwd: archify, stdio: ['ignore', 'pipe', 'inherit'] });

const only = process.argv[2];
const names = fs
  .readdirSync(here)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.slice(0, -'.json'.length))
  .filter((n) => !only || n === only);
if (!names.length) throw new Error(`no diagram named ${only}`);

fs.mkdirSync(site, { recursive: true });
for (const name of names) {
  const source = path.join(here, `${name}.json`);
  const kind = JSON.parse(fs.readFileSync(source, 'utf8')).diagram_type;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'archify-'));
  // layout and legibility gates; throws if the diagram does not pass
  run(['finalize', kind, source, path.join(tmp, `${name}.html`), '--quality', 'showcase', '--json', '--no-update-notice']);
  for (const theme of ['dark', 'light']) {
    run(['export-svg', kind, source, path.join(tmp, theme), '--theme', theme, '--quality', 'showcase']);
    // drop the 30px outer frame, trim empty background, add a small even margin
    const raw = await sharp(path.join(tmp, `${theme}.svg`), { density: 200 }).png().toBuffer();
    const { width, height } = await sharp(raw).metadata();
    const cropped = await sharp(raw)
      .extract({ left: 30, top: 30, width: width - 60, height: height - 60 })
      .png()
      .toBuffer();
    const trimmed = await sharp(cropped).trim({ threshold: theme === 'dark' ? 40 : 12 }).png().toBuffer();
    const { data } = await sharp(trimmed).raw().toBuffer({ resolveWithObject: true });
    await sharp(trimmed)
      .extend({ top: 28, bottom: 28, left: 28, right: 28, background: { r: data[0], g: data[1], b: data[2], alpha: 1 } })
      .webp({ quality: 90 })
      .toFile(path.join(site, `${name}-${theme}.webp`));
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('ok', name);
}
