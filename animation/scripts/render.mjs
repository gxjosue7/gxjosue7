// Export quadro a quadro: Playwright faz seek na timeline, captura o #stage em 2x
// (supersampling) e o ffmpeg reduz, gera a paleta global e monta o GIF.
//
// uso: node scripts/render.mjs [--out ../assets/volleyball-animation.gif] [--stills 0,2.68,3.7]
import { createRequire } from 'node:module';
import { mkdir, rm, stat, copyFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  })
);
const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(root, 'out');
const framesDir = join(outDir, 'frames');
const outGif = args.out ? join(root, args.out) : join(root, '..', 'assets', 'volleyball-animation.gif');
const SS = Number(args.ss ?? 2);

const server = await serve(0);
const port = server.address().port;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 400 }, deviceScaleFactor: SS });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`http://127.0.0.1:${port}/index.html?render`);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 }).catch(() => {});
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
const meta = await page.evaluate(() => window.__meta);
const stage = page.locator('#stage');

async function shot(t, file) {
  await page.evaluate((tt) => window.__renderAt(tt), t);
  await stage.screenshot({ path: file, animations: 'disabled' });
}

await mkdir(outDir, { recursive: true });

if (args.stills) {
  const times = String(args.stills).split(',').map(Number);
  for (const t of times) {
    const f = join(outDir, `still_${t.toFixed(2)}.png`);
    await shot(t, f);
    console.log('still', f);
  }
  await browser.close();
  server.close();
  process.exit(0);
}

await rm(framesDir, { recursive: true, force: true });
await mkdir(framesDir, { recursive: true });
const n = meta.frames;
const t0 = Date.now();
for (let i = 0; i < n; i++) {
  await shot(i / meta.FPS, join(framesDir, `f_${String(i).padStart(4, '0')}.png`));
  if (i % 20 === 0) console.log(`frame ${i}/${n}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}
// quadro extra em t = DURATION: deve ser idêntico ao quadro 0 (validação do loop)
await shot(meta.DURATION, join(outDir, 'loop_end.png'));
await browser.close();
server.close();

const ff = (a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: 'inherit' });
// GIF final em 720x240 (render em 1800x600): bom equilíbrio entre nitidez e tamanho
const OW = Number(args.width ?? 720);
const OH = Math.round((OW * meta.H) / meta.W);
const scale = `scale=${OW}:${OH}:flags=lanczos`;
const palette = join(outDir, 'palette.png');
ff(['-framerate', String(meta.FPS), '-i', join(framesDir, 'f_%04d.png'), '-vf', `${scale},palettegen=max_colors=${args.colors ?? 128}:stats_mode=full:reserve_transparent=0`, palette]);
const tmpGif = join(outDir, 'anim.gif');
ff([
  '-framerate', String(meta.FPS),
  '-i', join(framesDir, 'f_%04d.png'),
  '-i', palette,
  '-lavfi', `${scale}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=${args.bayer ?? 5}:diff_mode=rectangle`,
  '-loop', '0',
  tmpGif,
]);
// prévia em vídeo para revisão (não vai para o README)
ff(['-framerate', String(meta.FPS), '-i', join(framesDir, 'f_%04d.png'), '-vf', `${scale},format=yuv420p`, '-c:v', 'libx264', '-crf', '18', join(outDir, 'preview.mp4')]);
await copyFile(tmpGif, outGif);
const size = (await stat(outGif)).size;
console.log(`GIF: ${outGif}  ${(size / 1024 / 1024).toFixed(2)} MB  ${n} quadros @ ${meta.FPS} fps`);
