import { CALIBRATION, scorePoint, keypadDart } from './board.js';
import { GAMES, CRICKET_TARGETS, defaultConfig, replay, addDart, endVisit, undo, replaceDart, checkout } from './games.js';
import { playerStats } from './stats.js';
import { drawBoard } from './render.js';
import { Camera, drawOverlay } from './camera.js';
import { data, save, onSave } from './store.js';
import { Host, newCode } from './share.js';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
};

const video = $('#video');
const overlay = $('#overlay');
const camera = new Camera(video);
let match = data.matches.find((m) => m.id === data.currentId) || null;
let selected = -1; // dart being corrected
let points = data.calibration ? data.calibration.map((p) => ({ ...p })) : [];
let tracking = false;
let wakeLock = null;
let padOpen = false;   // keypad shown on demand while the camera is scoring
let modifier = 1;      // 2 after DOUBLE, 3 after TRIPLE
let peek = false;      // camera picture enlarged while tracking
let allStats = false;

let view = 'setup';
function show(next) {
  view = next;
  for (const s of document.querySelectorAll('.view')) s.hidden = s.id !== view;
  $('#startCamera').hidden = view !== 'play' || !!camera.stream;
  $('#title').textContent = view === 'setup' ? 'New game' : view === 'stats' ? 'Stats' : 'Dart-Cam';
  if (view === 'play') renderPlay();
  if (view === 'stats') renderStats();
}
$('#menuButton').onclick = () => $('#menu').showModal();
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

// Shows only what matters in the current mode: aiming the camera, automatic scoring, or by hand.
function layout() {
  const on = !!camera.stream;
  document.body.classList.toggle('calibrating', on && !tracking);
  document.body.classList.toggle('tracking', tracking);
  $('#cam').hidden = !on;
  $('#cam').classList.toggle('mini', tracking && !peek);
  $('#calTools').hidden = tracking;
  $('#keypad').hidden = tracking && !padOpen && selected < 0;
  $('#undo').hidden = !$('#keypad').hidden; // the keypad has its own ← key
  $('#recalibrate').hidden = $('#rebase').hidden = !tracking;
  $('#stopCamera').hidden = !on;
  $('#startCamera').hidden = view !== 'play' || on;
}

// ---------- setup ----------
const config = { ...defaultConfig(), ...(data.config || {}) };
const nameList = data.names.length ? [...data.names] : ['', ''];

function renderNames() {
  $('#names').replaceChildren(...nameList.map((name, i) => el('div', { className: 'row' },
    el('input', { value: name, placeholder: `Player ${i + 1}`, maxLength: 20, ariaLabel: `Player ${i + 1} name`, oninput: (e) => { nameList[i] = e.target.value; } }),
    el('button', { textContent: '✕', ariaLabel: 'Remove player', disabled: nameList.length < 2, onclick: () => { nameList.splice(i, 1); renderNames(); } }),
  )));
  $('#addPlayer').disabled = nameList.length >= 8;
}
$('#addPlayer').onclick = () => { nameList.push(''); renderNames(); };

const OPTIONS = [
  ['game', 'Game', Object.entries(GAMES)],
  ['start', 'Start score', [101, 170, 301, 501, 701, 1001].map((v) => [v, v]), 'x01'],
  ['in', 'In', [['straight', 'Straight in'], ['double', 'Double in']], 'x01'],
  ['out', 'Out', [['double', 'Double out'], ['master', 'Master out'], ['straight', 'Straight out']], 'x01'],
  ['cricket', 'Scoring', [['standard', 'Standard'], ['cutthroat', 'Cut-throat']], 'cricket'],
  ['rounds', 'Rounds', [5, 8, 10, 15].map((v) => [v, v]), 'countup'],
  ['legs', 'Legs to win a set', [1, 2, 3, 5, 7].map((v) => [v, v])],
  ['sets', 'Sets to win', [1, 2, 3, 5].map((v) => [v, v])],
];

function renderOptions() {
  $('#options').replaceChildren(...OPTIONS.filter((o) => !o[3] || o[3] === config.game).map(([key, label, choices]) => {
    const select = el('select', {}, ...choices.map(([v, t]) => el('option', { value: v, textContent: t })));
    select.value = config[key];
    select.onchange = () => {
      config[key] = typeof defaultConfig()[key] === 'number' ? Number(select.value) : select.value;
      renderOptions();
    };
    return el('label', {}, label, select);
  }));
}

$('#startMatch').onclick = () => {
  const names = nameList.map((n, i) => n.trim() || `Player ${i + 1}`);
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) {
    $('#setupError').textContent = 'Player names must be different.';
    return;
  }
  $('#setupError').textContent = '';
  match = { id: Date.now().toString(36), date: new Date().toISOString(), config: { ...config }, players: names, log: [] };
  data.matches.push(match);
  data.currentId = match.id;
  data.names = names;
  data.config = { ...config };
  selected = -1;
  save();
  show('play');
  status(tracking ? 'Throw when ready.' : '');
};

// ---------- camera + calibration ----------
const status = (text) => { $('#status').textContent = text; };

function paintOverlay(active) {
  overlay.width = video.videoWidth || 1280;
  overlay.height = video.videoHeight || 720;
  drawOverlay(overlay.getContext('2d'), points, overlay.width, overlay.height, active);
}

function calibrationHint() {
  $('#calHint').textContent = points.length < 4
    ? `Tap point ${points.length + 1}: outer edge of the double ring, ${CALIBRATION[points.length].label}.`
    : 'Drag the points until the blue lines sit on the wires, then start tracking with an EMPTY board.';
  $('#track').disabled = points.length < 4 || !camera.stream;
}

$('#startCamera').onclick = async () => {
  try {
    await camera.start();
    layout();
    paintOverlay();
    calibrationHint();
    status('');
    wakeLock = await navigator.wakeLock?.request('screen').catch(() => null);
  } catch (e) {
    status(`Camera failed: ${e.message}`);
  }
};

const clearPoints = () => {
  points = [];
  paintOverlay();
  calibrationHint();
};
$('#redo').onclick = clearPoints;
$('#recalibrate').onclick = () => { stopTracking(); clearPoints(); status(''); };
function cameraOff() {
  stopTracking();
  camera.stop();
  status('');
  layout();
}
$('#stopCamera').onclick = $('#cancelCamera').onclick = cameraOff;

let drag = -1;
const pointerAt = (e) => {
  const r = overlay.getBoundingClientRect();
  return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
};

function magnify(p) {
  const loupe = $('#loupe');
  loupe.hidden = false;
  const ctx = loupe.getContext('2d');
  const span = video.videoWidth / 12;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, loupe.width, loupe.height);
  ctx.drawImage(video, p.x * video.videoWidth - span / 2, p.y * video.videoHeight - span / 2, span, span, 0, 0, loupe.width, loupe.height);
  ctx.strokeStyle = '#ffd23f';
  ctx.beginPath();
  ctx.moveTo(loupe.width / 2, 0); ctx.lineTo(loupe.width / 2, loupe.height);
  ctx.moveTo(0, loupe.height / 2); ctx.lineTo(loupe.width, loupe.height / 2);
  ctx.stroke();
  loupe.classList.toggle('left', p.x > 0.5);
}

overlay.addEventListener('pointerdown', (e) => {
  if (tracking) { peek = !peek; layout(); return; }
  const p = pointerAt(e);
  if (points.length < 4) {
    points.push(p);
    drag = points.length - 1;
  } else {
    const d = points.map((q) => Math.hypot(q.x - p.x, q.y - p.y));
    drag = d.indexOf(Math.min(...d));
    if (d[drag] > 0.08) drag = -1;
  }
  if (drag >= 0) { overlay.setPointerCapture(e.pointerId); magnify(points[drag]); paintOverlay(drag); }
  calibrationHint();
});
overlay.addEventListener('pointermove', (e) => {
  if (drag < 0) return;
  points[drag] = pointerAt(e);
  magnify(points[drag]);
  paintOverlay(drag);
});
for (const type of ['pointerup', 'pointercancel']) {
  overlay.addEventListener(type, () => {
    drag = -1;
    $('#loupe').hidden = true;
    if (points.length) paintOverlay();
  });
}

function stopTracking() {
  camera.stopDetection();
  tracking = false;
  peek = padOpen = false;
  layout();
}

$('#track').onclick = () => {
  try {
    camera.startDetection(points, onDetection);
  } catch (e) {
    status(e.message);
    return;
  }
  data.calibration = points;
  save();
  tracking = true;
  layout();
  speak('Tracking'); // spoken from a tap, so the phone allows later announcements
  status('Hold still, reading the empty board…');
};

$('#rebase').onclick = () => { camera.detector?.rebase(); status('Re-reading the empty board…'); };

function onDetection(event) {
  if (event.type === 'ready') status('Throw when ready.');
  if (event.type === 'blocked') status('View changed. Clear the board area, or choose ☰ → Board is empty.');
  if (!match) return;
  if (event.type === 'dart') {
    const dart = { ...scorePoint(event.x, event.y), unsure: event.confidence < 0.5 };
    if (dart.x !== null && addDart(match, dart)) {
      afterDart(dart);
      status(dart.unsure ? `${dart.label}? Please check it.` : `Detected ${dart.label}.`);
    }
  }
  if (event.type === 'takeout') {
    // If the turn was already ended with the button, there is nothing to close.
    if (replay(match).visit) { endVisit(match); changed(); announceTurn(); }
    status('Board clear.');
  }
}

// ---------- play ----------
function speak(text) {
  if (!data.speak || !window.speechSynthesis) return;
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}
$('#speak').checked = data.speak;
$('#speak').onchange = (e) => { data.speak = e.target.checked; save(); };

function changed() { selected = -1; padOpen = false; modifier = 1; save(); renderPlay(); }

function afterDart(dart) {
  changed();
  const state = replay(match);
  const v = state.visit;
  if (state.winner !== null) speak(`Game shot and the match, ${match.players[state.winner]}`);
  else if (v?.won) speak(`Game shot, ${v.name}`);
  else if (v?.bust) speak('Bust');
  else if (v?.complete) {
    if (match.config.game === 'x01') speak(`${v.scored}. ${state.players[v.player].remaining} left`);
    else speak(match.config.game === 'cricket' ? `${v.marks} marks` : String(v.scored));
  }
  else speak(dart.label === 'MISS' ? 'Miss' : dart.label.replace(/^T/, 'Treble ').replace(/^D/, 'Double ').replace(/^S/, ''));
}

function announceTurn() {
  const state = replay(match);
  if (state.winner !== null) return;
  const left = match.config.game === 'x01' ? `, ${state.players[state.current].remaining}` : '';
  speak(`${match.players[state.current]} to throw${left}`);
}

function scoreCard(p, i, state) {
  const g = match.config.game;
  const main = g === 'x01' ? p.remaining : g === 'cricket' ? p.points
    : g === 'clock' ? (p.target > 21 ? '✓' : p.target > 20 ? 'Bull' : p.target) : p.total;
  const marks = g === 'cricket'
    ? el('div', { className: 'marks' }, ...CRICKET_TARGETS.map((t) =>
      el('span', { textContent: `${t === 25 ? 'B' : t} ${['·', '/', '✕', 'Ⓧ'][p.marks[t]]}` })))
    : null;
  const mine = state.visits.filter((v) => v.player === i && v !== state.visit);
  const darts = mine.reduce((a, v) => a + v.darts.length, 0);
  const sub = g === 'x01' && darts ? `avg ${((mine.reduce((a, v) => a + v.scored, 0) * 3) / darts).toFixed(1)} · ` : '';
  const current = state.winner === null && state.current === i;
  return el('div', { className: `card${current ? ' active' : ''}${state.winner === i ? ' winner' : ''}` },
    el('div', { className: 'name', textContent: p.name }),
    el('div', { className: 'score', textContent: main }),
    marks,
    el('div', { className: 'sub', textContent: `${sub}${p.legs} ${p.legs === 1 ? 'leg' : 'legs'}${match.config.sets > 1 ? ` · sets ${p.sets}` : ''}` }));
}

function renderPlay() {
  $('#noMatch').hidden = !!match;
  $('#match').hidden = !match;
  layout();
  if (!match) return;
  const state = replay(match);
  const visit = state.visit;
  const darts = visit?.darts || [];
  const g = match.config.game;
  const over = state.winner !== null;

  $('#title').textContent = over ? `${match.players[state.winner]} wins!`
    : `${g === 'x01' ? match.config.start : GAMES[g]}${match.config.legs > 1 || match.config.sets > 1 ? ` · set ${state.set} leg ${state.leg}` : ''}`;
  $('#scores').replaceChildren(...state.players.map((p, i) => scoreCard(p, i, state)));

  $('#darts').replaceChildren(...[0, 1, 2].map((i) => {
    const d = darts[i];
    const addable = i === darts.length && !visit?.complete && !over;
    return el('button', {
      textContent: d ? `${d.label}${d.unsure ? ' ?' : ''}` : '–',
      ariaLabel: d ? `Correct dart ${i + 1}: ${d.label}` : `Add dart ${i + 1}`,
      className: `${i === selected ? 'on' : ''}${d?.unsure ? ' unsure' : ''}`,
      disabled: !d && !addable,
      onclick: () => {
        if (d) { selected = selected === i ? -1 : i; padOpen = false; }
        else { selected = -1; padOpen = !padOpen; }
        renderPlay();
      },
    });
  }), el('output', { textContent: visit ? (g === 'cricket' ? `${visit.marks}m` : visit.scored) : '' }));

  let hint = selected >= 0 ? `Choose the right score for dart ${selected + 1}.` : '';
  if (!hint && over) hint = 'Open ☰ for a new game.';
  else if (!hint && visit?.bust) hint = 'Bust! Remove the darts.';
  else if (!hint && visit?.won) hint = 'Leg won! Remove the darts.';
  else if (!hint && visit?.complete) hint = 'Remove the darts.';
  else if (!hint && g === 'x01') {
    const p = state.players[state.current];
    const way = p.opened && checkout(p.remaining, 3 - darts.length, match.config.out);
    if (way) hint = way.join('  ');
  }
  $('#hint').textContent = hint;
  layout();
  renderKeypad();
}

const takeBack = () => { if (match) { undo(match); changed(); } };

function renderKeypad() {
  const key = (label, onclick, props = {}) => el('button', { textContent: label, onclick, ...props });
  const prefix = { 1: '', 2: 'D', 3: 'T' }[modifier];
  const number = (n) => key(n ? `${prefix}${n}` : n, () => {
    modifier = n ? modifier : 1;
    enter(keypadDart(n, n ? modifier : 0));
  }, { disabled: n === 25 && modifier === 3 });
  const toggle = (label, mult, name) => key(label, () => { modifier = modifier === mult ? 1 : mult; renderKeypad(); },
    { className: `${name}${modifier === mult ? ' armed' : ''}`, ariaPressed: String(modifier === mult) });
  $('#keypad').classList.toggle('armed-mode', modifier > 1);
  $('#keypad').replaceChildren(
    ...Array.from({ length: 20 }, (_, i) => number(i + 1)), number(25), number(0),
    toggle('Double', 2, 'double'), toggle('Triple', 3, 'triple'),
    key('←', takeBack, { className: 'back', ariaLabel: 'Delete last dart' }));
}

function enter(dart) {
  if (!match) return;
  if (selected >= 0) { replaceDart(match, selected, dart); changed(); }
  else if (addDart(match, dart)) afterDart(dart);
}
$('#undo').onclick = takeBack;
$('#next').onclick = () => { if (match && endVisit(match)) { changed(); announceTurn(); } };

// ---------- second screen ----------
let host = null;

function startSharing() {
  if (host) return;
  data.shareCode ||= newCode();
  data.sharing = true;
  host = new Host(data.shareCode, () => ({ match }), (text) => { $('#shareStatus').textContent = text; });
  onSave(() => host?.send());
  host.start();
  save();
}

async function showShare() {
  $('#menu').close();
  startSharing();
  const url = new URL(`watch.html#code=${data.shareCode}`, location.href).href;
  $('#shareCode').textContent = data.shareCode;
  Object.assign($('#shareLink'), { href: url, textContent: url });
  $('#share').showModal();
  await loadQr();
  const qr = window.qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  $('#qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

let qrScript = null;
function loadQr() {
  qrScript ||= new Promise((resolve, reject) => {
    const script = el('script', { src: 'vendor/qrcode.js', onload: resolve });
    script.onerror = () => { qrScript = null; reject(new Error('QR code unavailable')); };
    document.head.append(script);
  });
  return qrScript;
}

$('#shareButton').onclick = () => showShare().catch((e) => { $('#shareStatus').textContent = e.message; });
$('#stopShare').onclick = () => {
  host?.stop();
  host = null;
  data.sharing = false;
  data.shareCode = null; // the next share gets a new code, so old links stop working
  save();
};
if (data.sharing) startSharing();

// ---------- stats ----------
const fmt = (v, digits = 1, suffix = '') => (v === null ? '–' : v.toFixed(digits) + suffix);
let statsPlayer = null;

function renderStats() {
  const scope = $('#scope').value;
  const matches = data.matches.filter((m) => m.log.length && (scope === 'all' || m.id === match?.id));
  const stats = playerStats(matches);
  $('#noStats').hidden = stats.length > 0;
  $('#statsBody').hidden = !stats.length;
  if (!stats.length) return;
  if (!stats.some((s) => s.name === statsPlayer)) statsPlayer = stats[0].name;

  const rows = [
    ['3-dart average', (s) => fmt(s.average)], ['Checkout %', (s) => fmt(s.checkoutPct, 0, '%')], ['Marks per round', (s) => fmt(s.mpr, 2)],
    ['Highest visit', (s) => s.highVisit], ['Legs won', (s) => s.legsWon],
    // Everything below is behind “All statistics”.
    ['Matches won', (s) => `${s.matchesWon}/${s.matches}`], ['Darts thrown', (s) => s.darts],
    ['First-9 average', (s) => fmt(s.first9)],
    ['100+ / 140+ / 180', (s) => `${s.ton} / ${s.ton40} / ${s.max}`],
    ['Highest checkout', (s) => s.highCheckout || '–'], ['Best 501 leg (darts)', (s) => s.bestLeg ?? '–'], ['Busts', (s) => s.busts],
    ['Treble %', (s) => fmt(s.treblePct, 0, '%')], ['Double %', (s) => fmt(s.doublePct, 0, '%')],
    ['Bulls hit', (s) => s.bulls], ['Misses', (s) => s.misses], ['Grouping (mm, lower is tighter)', (s) => fmt(s.grouping?.spread ?? null, 0)],
  ];
  const shown = (allStats ? rows : rows.slice(0, 5)).filter(([, value]) => stats.some((s) => value(s) !== '–'));
  $('#more').textContent = allStats ? 'Fewer statistics' : 'All statistics';
  $('#table').replaceChildren(
    el('tr', {}, el('th'), ...stats.map((s) => el('th', { textContent: s.name }))),
    ...shown.map(([label, value]) => el('tr', {}, el('th', { textContent: label }), ...stats.map((s) => el('td', { textContent: value(s) })))));

  $('#heatPlayers').replaceChildren(...stats.map((s) => el('button', {
    textContent: s.name, className: s.name === statsPlayer ? 'on' : '',
    onclick: () => { statsPlayer = s.name; renderStats(); },
  })));
  const s = stats.find((x) => x.name === statsPlayer);
  drawBoard($('#heatmap'), { heat: s.points, muted: true });
  $('#favourites').textContent = 'Most hit: ' + (Object.entries(s.segments)
    .sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ×${v}`).join(', ') || '–');
}
$('#scope').onchange = renderStats;
$('#more').onclick = () => { allStats = !allStats; renderStats(); };

function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('#exportCsv').onclick = () => {
  const cell = (v) => `"${String(v).replace(/^([=+\-@])(?!\d)/, "'$1").replaceAll('"', '""')}"`;
  const rows = [['match', 'date', 'game', 'visit', 'player', 'dart', 'label', 'value', 'x_mm', 'y_mm']];
  for (const m of data.matches) {
    replay(m).visits.forEach((v, n) => v.darts.forEach((d, i) => rows.push(
      [m.id, m.date, m.config.game, n + 1, v.name, i + 1, d.label, d.value, d.approx ? '' : d.x?.toFixed(1) ?? '', d.approx ? '' : d.y?.toFixed(1) ?? ''])));
  }
  download('dart-cam.csv', 'text/csv', rows.map((r) => r.map(cell).join(',')).join('\n'));
};
$('#clear').onclick = () => {
  if (!confirm('Delete all saved matches and statistics?')) return;
  data.matches = [];
  data.currentId = null;
  match = null;
  save();
  renderStats();
};

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && camera.stream) {
    wakeLock = await navigator.wakeLock?.request('screen').catch(() => null);
  }
});

renderNames();
renderOptions();
show(match && replay(match).winner === null ? 'play' : 'setup');
// Canvas text uses the web font, so redraw once it has loaded.
document.fonts.load('700 15px "Barlow Condensed"').then(() => { if (view === 'play') renderPlay(); if (view === 'stats') renderStats(); });
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => { $('#offline').textContent = 'Offline use is not available here.'; });
  // "ready" means every file has been saved.
  navigator.serviceWorker.ready.then(() => { $('#offline').textContent = 'Ready to use offline ✓'; });
} else $('#offline').textContent = 'Offline use is not available here.';

// Rotating the phone changes the video size and invalidates the calibration.
video.addEventListener('resize', () => {
  if (!tracking) return;
  stopTracking();
  paintOverlay();
  status('The phone was rotated. Check the blue lines, then start tracking again.');
});
