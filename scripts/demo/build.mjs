#!/usr/bin/env node
/**
 * AirAlly demo editor (ffmpeg only — no browser needed).
 *
 *   node build.mjs [--raw <dir>] [--out <dir>]
 *
 * Input : out/raw/recording.webm + out/raw/scenes.json   (from record.ts)
 * Output: out/demo-16x9.mp4 (1920x1080) and out/demo-1x1.mp4 (1080x1080), H.264, 3:00-3:30.
 *
 * - dead time (waiting for the network / AI) is sped up, never cut out of the middle of an action
 * - burned-in captions, Plus Jakarta Sans + the site's lime/ink palette
 * - outro tech stack, URLs and model name are READ FROM THE CODE (package.json, render.yaml, server sources, git remote)
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, renameSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? resolve(process.argv[i + 1]) : d; };
const OUT = arg('out', join(ROOT, 'out'));
const RAW = arg('raw', join(OUT, 'raw'));

// palette + font from client/src/index.css and tailwind.config.js
const C = { ink: '0x111315', base: '0xEBEDF0', lime: '0xA8D654', brand: '0x5C940D', orange: '0xF5A646', white: '0xFFFFFF', grey: '0x4B5058' };
const FPS = 30, MAX_TOTAL = 205, HARD_MAX = 210, FAST = 4; let INTRO = 3, OUTRO = 5; // target 3:00-3:30

// ---------- tooling ----------
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) { console.error(`\n$ ${cmd} ${args.join(' ')}\n${r.stderr?.slice(-3000)}`); process.exit(1); }
  return r.stdout.trim();
};
const ffmpeg = (...a) => run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...a]);
const probe = (f) => parseFloat(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]));
const ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', '-an'];

// ---------- temp assets (no spaces in paths: ffmpeg filter escaping stays trivial) ----------
const TMP = join(tmpdir(), 'airally-demo-build');
rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const font = {};
for (const [k, f] of [['med', '500Medium'], ['bold', '700Bold'], ['xbold', '800ExtraBold']]) {
  const src = join(HERE, 'assets', `PlusJakartaSans_${f}.ttf`);
  if (!existsSync(src)) { console.error('missing font ' + src); process.exit(1); }
  copyFileSync(src, join(TMP, `${k}.ttf`)); font[k] = join(TMP, `${k}.ttf`);
}
let tn = 0;
const textFile = (s) => { const p = join(TMP, `t${tn++}.txt`); writeFileSync(p, s); return p; };

// drawtext helper -> filter string
const dt = (text, o) => {
  const parts = [`fontfile=${font[o.font || 'bold']}`, `textfile=${textFile(text)}`, `fontsize=${o.size}`, `fontcolor=${o.color || C.ink}`, `x=${o.x}`, `y=${o.y}`];
  if (o.box) parts.push('box=1', `boxcolor=${o.box}`, `boxborderw=${o.pad ?? 22}`);
  if (o.enable) parts.push(`enable='${o.enable}'`);
  return 'drawtext=' + parts.join(':');
};
const wrap = (s, n) => { const out = []; let line = ''; for (const w of s.split(' ')) { if ((line + ' ' + w).trim().length > n) { out.push(line); line = w; } else line = (line + ' ' + w).trim(); } if (line) out.push(line); return out; };

// ---------- facts read from the code ----------
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
function stackFromCode() {
  const client = readJson(join(ROOT, 'client', 'package.json'));
  const server = readJson(join(ROOT, 'server', 'package.json'));
  const has = (pk, n) => n in { ...(pk.dependencies || {}), ...(pk.devDependencies || {}) };
  const pick = (pk, list) => list.filter(([n]) => has(pk, n)).map(([, label]) => label);
  const frontend = pick(client, [['react', 'React'], ['vite', 'Vite'], ['typescript', 'TypeScript'], ['tailwindcss', 'Tailwind CSS'], ['framer-motion', 'Framer Motion'], ['recharts', 'Recharts'], ['leaflet', 'Leaflet'], ['zustand', 'Zustand']]);
  const backend = ['Node.js', ...pick(server, [['express', 'Express'], ['zod', 'Zod']])];
  // sources actually referenced in server code
  const srcDir = join(ROOT, 'server', 'src');
  const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const code = walk(srcDir).map(read).join('\n').toLowerCase();
  const data = [['open-meteo', 'Open-Meteo'], ['overpass', 'OSM Overpass'], ['nominatim', 'Nominatim'], ['waqi', 'WAQI']].filter(([k]) => code.includes(k)).map(([, l]) => l);
  // model from render.yaml
  const render = read(join(ROOT, 'render.yaml'));
  const m = render.match(/GROQ_MODEL\s*\n\s*value:\s*([\w.\-\/]+)/);
  const ml = m && m[1].match(/llama-(\d+(?:\.\d+)?)-(\d+b)/i);
  const model = ml ? `Llama ${ml[1]} ${ml[2].toUpperCase()}` : null;
  const ai = has(server, 'groq-sdk') ? (model ? `${model} on Groq` : 'Groq') : null;
  const hosting = [existsSync(join(ROOT, 'client', 'vercel.json')) && 'Vercel', existsSync(join(ROOT, 'render.yaml')) && 'Render'].filter(Boolean);
  return [['Frontend', frontend], ['Backend', backend], ['GenAI', ai ? [ai, code.includes('json_object') && 'JSON mode', code.includes('tool_choice') && 'function calling'].filter(Boolean) : []], ['Live data', data], ['Hosting', hosting]].filter(([, v]) => v.length);
}
function gitHubUrl() {
  const m = read(join(ROOT, '.git', 'config')).match(/url\s*=\s*https:\/\/github\.com\/([^\s]+?)(?:\.git)?\s/);
  return process.env.DEMO_REPO || (m ? `github.com/${m[1]}` : 'github.com/<owner>/airally');
}

const scenesJson = readJson(join(RAW, 'scenes.json'));
const SITE = scenesJson.siteUrl.replace(/^https?:\/\//, '');
const GITHUB = gitHubUrl();
const STACK = stackFromCode();
console.log('stack read from code:', JSON.stringify(STACK));

// ---------- 1. trim dead time ----------
const rawVideo = join(RAW, 'recording.webm');
const dur = probe(rawVideo);
const offset = dur - scenesJson.tEnd; // video_time = recorder_time + offset (calibrated on the end of the recording)
const segs = []; // {a,b,fast,scene}
scenesJson.scenes.forEach((s, si) => {
  const rng = [
    ...(s.cut || []).map(([a, b]) => [Math.max(a, s.start), Math.min(b, s.end), 'cut']),
    ...s.fast.map(([a, b]) => [Math.max(a, s.start), Math.min(b, s.end), 'fast']),
  ].filter(([a, b, k]) => b - a >= (k === 'cut' ? 0.1 : 1.5)).sort((x, y) => x[0] - y[0]);
  let cur = s.start;
  for (const [a, b, k] of rng) {
    if (a < cur) continue; // overlapping range: already covered
    if (a > cur) segs.push({ a: cur, b: a, fast: false, si });
    if (k === 'fast') segs.push({ a, b, fast: true, si });
    cur = b;
  }
  if (s.end > cur) segs.push({ a: cur, b: s.end, fast: false, si });
});
// voiceover lengths drive scene length: each scene holds its last frame until the line is finished
const VDIR = process.env.VOICE_DIR || join(OUT, 'voice');
const vfile = (id) => ['aiff', 'wav', 'mp3', 'm4a'].map((e) => join(VDIR, `${id}.${e}`)).find((f) => existsSync(f));
const vdur = (id) => (vfile(id) ? probe(vfile(id)) : 0);
INTRO = Math.max(INTRO, vdur('intro') + 1.2);
OUTRO = Math.max(OUTRO, vdur('outro') + 1.5);
const fastLen = (s) => Math.max(0.6, (s.b - s.a) / FAST);
const normalTotal = segs.filter((s) => !s.fast).reduce((t, s) => t + (s.b - s.a), 0);
const fastTotal = segs.filter((s) => s.fast).reduce((t, s) => t + fastLen(s), 0);
const budget = MAX_TOTAL - INTRO - OUTRO;
let g = 1;
if (normalTotal + fastTotal > budget) g = Math.min(1.7, normalTotal / Math.max(1, budget - fastTotal));
for (const s of segs) s.out = s.fast ? fastLen(s) : (s.b - s.a) / g;
scenesJson.scenes.forEach((sc, si) => {
  const mine = segs.filter((x) => x.si === si); if (!mine.length) return;
  const len = mine.reduce((t, x) => t + x.out, 0), need = vdur(sc.id) + 0.9;
  if (need > len) { const last = mine[mine.length - 1]; last.hold = need - len; last.out += last.hold; }
});
const mainLen = segs.reduce((t, s) => t + s.out, 0);
scenesJson.scenes.forEach((s, i) => 0);
console.log(`raw ${dur.toFixed(1)}s → main ${mainLen.toFixed(1)}s (normal ${normalTotal.toFixed(1)}s, waiting ${fastTotal.toFixed(1)}s, speed-up ${g.toFixed(2)}x)`);
if (mainLen + INTRO + OUTRO > HARD_MAX) { console.error('✖ cut is over 3:30 — shorten the pauses in record.ts'); process.exit(1); }

// scene windows on the output timeline
const win = scenesJson.scenes.map(() => ({ s: Infinity, e: 0 }));
let acc = 0;
for (const s of segs) { win[s.si].s = Math.min(win[s.si].s, acc); acc += s.out; win[s.si].e = Math.max(win[s.si].e, acc); }

console.log('scene windows:', scenesJson.scenes.map((s, i) => `${s.id}=${(win[i].e - win[i].s).toFixed(1)}s`).join(' '));
const mainRaw = join(TMP, 'main-raw.mp4');
{
  const f = segs.map((s, i) => {
    const sp = s.fast ? FAST : g;
    return `[0:v]trim=start=${(s.a + offset).toFixed(3)}:end=${(s.b + offset).toFixed(3)},setpts=(PTS-STARTPTS)/${sp.toFixed(4)},fps=${FPS},${s.hold ? `tpad=stop_mode=clone:stop_duration=${s.hold.toFixed(2)},` : ''}scale=1920:1080:flags=lanczos,setsar=1[v${i}]`;
  });
  const graph = f.join(';') + ';' + segs.map((_, i) => `[v${i}]`).join('') + `concat=n=${segs.length}:v=1:a=0[out]`;
  ffmpeg('-i', rawVideo, '-filter_complex', graph, '-map', '[out]', ...ENC, mainRaw);
}

// ---------- 2. captions ----------
const caps = scenesJson.scenes.map((s, i) => ({ text: s.caption, a: win[i].s + 0.35, b: win[i].e - 0.15 }));
const en = (c) => `between(t,${c.a.toFixed(2)},${c.b.toFixed(2)})`;

function mainWide(dst) {
  const vf = caps.map((c) => dt(c.text, { size: 46, font: 'bold', x: 56, y: 'h-130', box: C.lime, pad: 24, enable: en(c) })).join(',');
  ffmpeg('-i', mainRaw, '-vf', vf, ...ENC, dst);
}
function mainSquare(dst) {
  const top = [dt('AirAlly', { size: 78, font: 'xbold', x: '(w-text_w)/2', y: 62 }), dt('PromptWars Virtual · Challenge 06', { size: 32, font: 'med', color: C.grey, x: '(w-text_w)/2', y: 160 })];
  const capf = caps.flatMap((c) => wrap(c.text, 31).map((ln, i) => dt(ln, { size: 52, font: 'bold', x: '(w-text_w)/2', y: 900 + i * 84, box: C.lime, pad: 18, enable: en(c) })));
  const g2 = `color=c=${C.base}:s=1080x1080:r=${FPS}:d=${(mainLen + 1).toFixed(2)}[bg];[0:v]scale=1080:608:flags=lanczos,setsar=1[v];[bg][v]overlay=0:236:shortest=1,${[...top, ...capf].join(',')}[out]`;
  ffmpeg('-i', mainRaw, '-filter_complex', g2, '-map', '[out]', ...ENC, dst);
}

// ---------- 3. intro / outro cards ----------
function card(dst, W, H, kind) {
  const sq = W === H, S = sq ? 0.78 : 1;
  const sz = (n) => Math.round(n * S);
  let vf = [], bg, dur_, fade;
  if (kind === 'intro') {
    bg = C.base; dur_ = INTRO;
    vf = [
      `drawbox=x=0:y=0:w=${Math.round(W * 0.018)}:h=${H}:color=${C.lime}:t=fill`,
      dt('AirAlly', { size: sz(190), font: 'xbold', x: '(w-text_w)/2', y: Math.round(H * 0.27) }),
      `drawbox=x=${Math.round(W / 2 - sz(150))}:y=${Math.round(H * 0.27) + sz(215)}:w=${sz(300)}:h=${sz(10)}:color=${C.lime}:t=fill`,
      dt('Urban Air Quality Assistant', { size: sz(50), font: 'med', color: C.grey, x: '(w-text_w)/2', y: Math.round(H * 0.27) + sz(270) }),
      dt('PromptWars Virtual · Challenge 06', { size: sz(46), font: 'bold', x: '(w-text_w)/2', y: Math.round(H * 0.68), box: C.lime, pad: sz(26) }),
    ];
    fade = `fade=t=in:st=0:d=0.4,fade=t=out:st=${INTRO - 0.4}:d=0.4`;
  } else {
    bg = C.ink; dur_ = OUTRO;
    const lx = sq ? 70 : 150, lab = sz(30), val = sz(36), gap = sz(sq ? 62 : 70);
    let y = Math.round(H * (sq ? 0.1 : 0.12));
    vf.push(dt('Built with', { size: sz(60), font: 'xbold', color: C.lime, x: lx, y }));
    y += sz(100);
    for (const [label, items] of STACK) {
      vf.push(dt(label.toUpperCase(), { size: lab, font: 'bold', color: C.orange, x: lx, y }));
      const lines = wrap(items.join(' · '), sq ? 44 : 78);
      lines.forEach((ln, i) => vf.push(dt(ln, { size: val, font: 'med', color: C.white, x: lx, y: y + sz(38) + i * sz(46) })));
      y += sz(38) + lines.length * sz(46) + gap - sz(46) + sz(14);
    }
    vf.push(`drawbox=x=${lx}:y=${Math.round(H * (sq ? 0.815 : 0.8))}:w=${W - 2 * lx}:h=3:color=${C.lime}:t=fill`);
    vf.push(dt(`Live   ${SITE}`, { size: sz(40), font: 'bold', color: C.lime, x: lx, y: Math.round(H * (sq ? 0.845 : 0.83)) }));
    vf.push(dt(`Code   ${GITHUB}`, { size: sz(40), font: 'bold', color: C.white, x: lx, y: Math.round(H * (sq ? 0.845 : 0.83)) + sz(64) }));
    fade = `fade=t=in:st=0:d=0.4,fade=t=out:st=${OUTRO - 0.4}:d=0.4`;
  }
  ffmpeg('-f', 'lavfi', '-i', `color=c=${bg}:s=${W}x${H}:r=${FPS}:d=${dur_}`, '-vf', [...vf, fade].join(','), ...ENC, dst);
}

// ---------- 4. assemble ----------
function assemble(layout) {
  const W = layout === 'wide' ? 1920 : 1080, H = layout === 'wide' ? 1080 : 1080;
  const parts = { intro: join(TMP, `${layout}-intro.mp4`), main: join(TMP, `${layout}-main.mp4`), outro: join(TMP, `${layout}-outro.mp4`) };
  card(parts.intro, W, H, 'intro'); card(parts.outro, W, H, 'outro');
  layout === 'wide' ? mainWide(parts.main) : mainSquare(parts.main);
  const list = join(TMP, `${layout}.txt`);
  writeFileSync(list, [parts.intro, parts.main, parts.outro].map((p) => `file '${p}'`).join('\n'));
  mkdirSync(OUT, { recursive: true });
  const dst = join(OUT, layout === 'wide' ? 'demo-16x9.mp4' : 'demo-1x1.mp4');
  ffmpeg('-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', dst);
  addVoice(dst);
  const d = probe(dst);
  console.log(`✔ ${dst}  ${W}x${H}  ${d.toFixed(1)}s  ${(statSync(dst).size / 1e6).toFixed(1)} MB`);
  if (d > HARD_MAX) { console.error('✖ over 3:30'); process.exit(1); }
}

// ---------- 5. optional voiceover (out/voice/<id>.aiff|wav, made by voice.command) ----------
function addVoice(dst) {
  const find = vfile;
  const items = [{ id: 'intro', t: 0.5, room: INTRO - 0.6 }];
  scenesJson.scenes.forEach((sc, i) => items.push({ id: sc.id, t: INTRO + win[i].s + 0.4, room: win[i].e - win[i].s - 0.6 }));
  items.push({ id: 'outro', t: INTRO + mainLen + 0.4, room: OUTRO - 0.8 });
  const use = items.map((it) => ({ ...it, f: find(it.id) })).filter((it) => it.f);
  if (!use.length) return;
  const ins = use.flatMap((it) => ['-i', it.f]);
  const parts = use.map((it, k) => {
    const dd = probe(it.f), tempo = dd > it.room ? Math.min(1.35, dd / it.room) : 1;
    if (dd / tempo > it.room + 0.3) console.warn(`! voice "${it.id}" is ${dd.toFixed(1)}s but the scene only has ${it.room.toFixed(1)}s — shorten the line in voiceover.json`);
    return `[${k + 1}:a]aresample=44100,aformat=channel_layouts=mono,atempo=${tempo.toFixed(3)},adelay=${Math.round(it.t * 1000)}|${Math.round(it.t * 1000)}[a${k}]`;
  });
  const g = parts.join(';') + ';' + use.map((_, k) => `[a${k}]`).join('') + `amix=inputs=${use.length}:dropout_transition=0,volume=${use.length},apad[aout]`;
  const tmp = dst + '.voice.mp4';
  ffmpeg('-i', dst, ...ins, '-filter_complex', g, '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', tmp);
  renameSync(tmp, dst);
  console.log(`🎙 voiceover added (${use.length} clips)`);
}
assemble('wide');
assemble('square');
