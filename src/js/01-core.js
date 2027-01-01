  'use strict';
  const VERSION = '1.3.1', BUILD = 13;
  /* Адрес сервера авторизации. Меняется ТОЛЬКО здесь. */
  const API_URL = 'https://moderncraft-auth.pages.dev';
  /* Новогоднее событие: с 20.12.2026 по 14.01.2027 включительно (по времени устройства). */
  const EVENT_START = new Date(2026, 11, 20), EVENT_END = new Date(2027, 0, 15);

  const W = 160, H = 64;           // размер мира в блоках
  const SAVE_KEY = 'moderncraft_world_v2';       // формат мира не менялся (старые сохранения подходят)
  const PROFILE_KEY = 'moderncraft_profile_v1';  // монеты, скины, квесты
  const AUTH_KEY = 'moderncraft_auth_v1';        // токен и данные аккаунта
  const OLD_KEY = 'moderncraft_world_save';

  const BLOCKS = [
    null,
    { name: 'Земля',  color: '#6b4f2a' },
    { name: 'Камень', color: '#8a8a8a' },
    { name: 'Дерево', color: '#8b5a2b' },
    { name: 'Доски',  color: '#c8934a' },
    { name: 'Листва', color: '#2e8b3a' }
  ];
  const HOTBAR = [1, 2, 3, 4, 5];

  const $ = id => document.getElementById(id);
  const canvas = $('game'), ctx = canvas.getContext('2d');
  const eventActive = () => { const n = new Date(); return n >= EVENT_START && n < EVENT_END; };

  /* ======================= Звук и музыка (готовые записи) ======================= */
  const SOUND_KEY = 'moderncraft_sound_v2';   // 0 — музыка и эффекты, 1 — только эффекты, 2 — тишина
  let soundMode = 0, audioCtx = null, sfxGain = null, musicGain = null, decoding = false;
  try {
    const v2 = localStorage.getItem(SOUND_KEY);
    if (v2 !== null) soundMode = Math.max(0, Math.min(2, +v2 || 0));
    else if (localStorage.getItem('moderncraft_sound_v1') === '0') soundMode = 2;
  } catch (e) {}
  const sfxOn = () => soundMode < 2, musicOn = () => soundMode === 0;
  const bufs = {};
  const MUSIC_VOL = 0.5;
  const SFX_GAIN = { ui: .8, select: .65, mode: .9, jump: .85, land: 1, step: .8, break: 1, place: 1, coin: 1, gift: 1, reward: 1, newyear: 1 };
  function b64buf(str) { const bin = atob(str), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
  function decodeAll() {
    if (decoding || !audioCtx || !window.MC_SND) return; decoding = true;
    const names = Object.keys(window.MC_SND).sort((a, b) => (a.indexOf('music') === 0) - (b.indexOf('music') === 0));   // сначала короткие эффекты
    names.reduce((p, n) => p.then(() => new Promise(res => {
      try { audioCtx.decodeAudioData(b64buf(window.MC_SND[n]), buf => { bufs[n] = buf; if (n.indexOf('music') === 0) startMusic(); res(); }, () => res()); } catch (e) { res(); }
    })), Promise.resolve());
  }
  function audioReady() {
    if (!sfxOn()) return false;
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
      if (!audioCtx) {
        audioCtx = new AC();
        const comp = audioCtx.createDynamicsCompressor();
        comp.threshold.value = -10; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
        comp.connect(audioCtx.destination);
        sfxGain = audioCtx.createGain(); sfxGain.gain.value = 1; sfxGain.connect(comp);
        musicGain = audioCtx.createGain(); musicGain.gain.value = 1; musicGain.connect(comp);
        decodeAll();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return true;
    } catch (e) { return false; }
  }
  let lastStep = 0;
  function sfx(kind) {
    if (!audioReady()) return;
    let name = kind;
    if (kind === 'step') { const t = performance.now(); if (t - lastStep < 150) return; lastStep = t; name = 'step' + ((Math.random() * 3) | 0); }
    const b = bufs[name]; if (!b) return;
    try {
      const s = audioCtx.createBufferSource(), g = audioCtx.createGain();
      s.buffer = b; s.playbackRate.value = (kind === 'step' || kind === 'break' || kind === 'place' || kind === 'ui') ? 0.94 + Math.random() * 0.12 : 1;
      g.gain.value = SFX_GAIN[kind] == null ? 1 : SFX_GAIN[kind];
      s.connect(g); g.connect(sfxGain); s.start();
    } catch (e) {}
  }
  let musicSrc = null, musicScene = '';
  function stopMusic() {
    if (!musicSrc) return; const m = musicSrc; musicSrc = null; musicScene = '';
    try { const t = audioCtx.currentTime; m.g.gain.cancelScheduledValues(t); m.g.gain.setValueAtTime(m.g.gain.value, t); m.g.gain.linearRampToValueAtTime(0, t + 0.35); m.s.stop(t + 0.4); } catch (e) {}
  }
  function startMusic() {
    if (!musicOn() || !audioReady()) return;
    const scene = eventActive() ? 'music_winter' : 'music_calm';
    if (musicSrc && musicScene === scene) return;
    const b = bufs[scene]; if (!b) return;            // ещё декодируется — запустится сразу после декодирования
    stopMusic();
    try {
      const s = audioCtx.createBufferSource(), g = audioCtx.createGain(), t = audioCtx.currentTime;
      s.buffer = b; s.loop = true;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(MUSIC_VOL, t + 1.6);
      s.connect(g); g.connect(musicGain); s.start();
      musicSrc = { s, g }; musicScene = scene;
    } catch (e) {}
  }
  const SOUND_LABELS = ['Звук: музыка и эффекты', 'Звук: только эффекты', 'Звук выключен'];
  function updateSoundButtons() {
    ['soundBtn', 'soundHud'].forEach(id => { const el = $(id); if (el) { el.textContent = ['🔊', '🔉', '🔇'][soundMode]; el.setAttribute('aria-label', SOUND_LABELS[soundMode]); } });
  }
  function toggleSound() {
    soundMode = (soundMode + 1) % 3; try { localStorage.setItem(SOUND_KEY, String(soundMode)); } catch (e) {}
    if (soundMode === 0) { audioReady(); startMusic(); sfx('ui'); } else if (soundMode === 1) { stopMusic(); audioReady(); sfx('ui'); } else stopMusic();
    updateSoundButtons(); toast(SOUND_LABELS[soundMode]);
  }
  // первое касание «открывает» звук (требование браузера) и запускает музыку
  document.addEventListener('pointerdown', () => { if (sfxOn()) { audioReady(); startMusic(); } }, true);
  document.addEventListener('click', e => { if (e.target.closest('button,#menuBtn,.slot,.btn') && !e.target.closest('#soundBtn,#soundHud')) sfx('ui'); }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopMusic(); else if (musicOn() && audioCtx) startMusic(); });
  $('soundBtn').onclick = toggleSound;
  $('soundHud').addEventListener('pointerdown', e => { e.preventDefault(); toggleSound(); });
  updateSoundButtons();


  /* ======================= Скины и рисование персонажа ======================= */
  const SKINS = {
    default: { name: 'Путешественник', price: 0,   skin: '#f1c27d', hair: '#4a2f1b', shirt: '#2b6cb0', pants: '#3b3f9e', shoes: '#262626', acc: 'none' },
    lumber:  { name: 'Лесоруб',        price: 30,  skin: '#e8b98a', hair: '#5a3a1e', shirt: '#b3262d', pants: '#3d4f7a', shoes: '#4a3020', acc: 'plaid' },
    ninja:   { name: 'Ниндзя',         price: 60,  skin: '#e8b98a', hair: '#161616', shirt: '#1d1d1f', pants: '#1d1d1f', shoes: '#0e0e0e', acc: 'ninja' },
    pirate:  { name: 'Пират',          price: 80,  skin: '#d9a373', hair: '#2a1a10', shirt: '#f2f2f2', pants: '#2a3350', shoes: '#3a2415', acc: 'pirate' },
    knight:  { name: 'Рыцарь',         price: 120, skin: '#f1c27d', hair: '#4a2f1b', shirt: '#aeb7c0', pants: '#6b7480', shoes: '#4a5058', acc: 'knight' },
    astro:   { name: 'Космонавт',      price: 150, skin: '#f1c27d', hair: '#4a2f1b', shirt: '#f4f6f8', pants: '#e3e7ea', shoes: '#9aa3ad', acc: 'astro' },
    santa:   { name: 'Дед Мороз',      price: 0,   skin: '#f1c27d', hair: '#e8e8e8', shirt: '#d32f2f', pants: '#b71c1c', shoes: '#222222', acc: 'santa', hand: '#ffffff', exclusive: 'Награда за все квесты' }
  };
  const SKIN_ORDER = ['default', 'lumber', 'ninja', 'pirate', 'knight', 'astro', 'santa'];

  // Рисует персонажа в сетке 14x32 «пикселей» размером u, левый верхний угол (x,y).
  function drawSkin(c, id, x, y, u, o) {
    o = o || {};
    const s = SKINS[id] || SKINS.default, face = o.face || 1, air = !!o.air;
    const sw = air ? 0.7 : Math.sin(o.walk || 0) * 0.75;
    c.save();
    c.translate(x + 7 * u, 0); c.scale(face < 0 ? -1 : 1, 1); c.translate(-(x + 7 * u), 0);
    const R = (rx, ry, rw, rh, col) => { c.fillStyle = col; c.fillRect(x + rx * u, y + ry * u, rw * u, rh * u); };
    const limb = (px, py, lw, lh, ang, col, tipCol, tipH) => {
      c.save(); c.translate(x + px * u, y + py * u); c.rotate(ang);
      c.fillStyle = col; c.fillRect(-lw / 2 * u, 0, lw * u, lh * u);
      c.fillStyle = tipCol; c.fillRect(-lw / 2 * u, (lh - tipH) * u, lw * u, tipH * u);
      c.restore();
    };
    // ноги
    limb(5, 20, 4, 11, air ? -0.45 : sw, s.pants, s.shoes, 3);
    limb(9, 20, 4, 11, air ? 0.45 : -sw, s.pants, s.shoes, 3);
    // торс
    R(3, 8, 8, 12, s.shirt);
    if (s.acc === 'plaid') { for (let i = 0; i < 4; i++) R(3, 9 + i * 3, 8, 0.7, 'rgba(0,0,0,.3)'); R(5, 8, 0.7, 12, 'rgba(0,0,0,.3)'); R(8.3, 8, 0.7, 12, 'rgba(0,0,0,.3)'); }
    if (s.acc === 'pirate') { for (let i = 0; i < 3; i++) R(3, 9 + i * 4, 8, 1.6, '#2457a6'); }
    if (s.acc === 'knight') { R(3, 8, 8, 1, '#d5dce2'); R(6.4, 8, 1.2, 12, '#7d8791'); R(3, 17, 8, 1, '#7d8791'); }
    if (s.acc === 'astro') { R(4, 10, 2.4, 2.4, '#e53935'); R(8, 10, 2.4, 2.4, '#1e88e5'); R(3, 15.5, 8, 1.2, '#b0bec5'); }
    if (s.acc === 'santa') { R(6.4, 8, 1.2, 12, '#fff'); R(3, 15, 8, 1.7, '#222'); R(6.2, 15, 1.6, 1.7, '#ffd54f'); R(3, 19, 8, 1, '#fff'); }
    if (s.acc === 'ninja') { R(3, 15, 8, 1.2, '#444'); }
    // голова
    R(3, 0, 8, 8, s.skin);
    R(3, 0, 8, 3, s.hair); R(3, 3, 1, 2, s.hair); R(10, 3, 1, 2, s.hair);
    // лицо
    R(4.5, 4, 2, 2, '#fff'); R(7.5, 4, 2, 2, '#fff');
    R(5.4, 4.4, 1.1, 1.6, '#25324a'); R(8.4, 4.4, 1.1, 1.6, '#25324a');
    R(6, 6.8, 2, 0.6, '#9a5b3a');
    // аксессуары на голове
    if (s.acc === 'ninja') { R(3, 0, 8, 8, '#161616'); R(3.5, 3.2, 7, 2.6, s.skin); R(4.5, 4, 2, 1.6, '#fff'); R(7.5, 4, 2, 1.6, '#fff'); R(5.4, 4.2, 1.1, 1.4, '#111'); R(8.4, 4.2, 1.1, 1.4, '#111'); R(3, 1.6, 8, 1.2, '#d32f2f'); R(10.5, 1.8, 2.6, 0.9, '#d32f2f'); R(11.2, 2.4, 2, 0.9, '#d32f2f'); }
    if (s.acc === 'pirate') { R(3, 0, 8, 2.6, '#c62828'); R(10.4, 1.4, 2.2, 2.2, '#c62828'); R(3, 3.4, 8, 0.5, '#111'); R(4.2, 3.9, 2.6, 2.4, '#111'); }
    if (s.acc === 'knight') { R(2.6, -0.8, 8.8, 6.6, '#9aa3ad'); R(2.6, -0.8, 8.8, 1.2, '#c9d0d6'); R(3.6, 3.2, 6.8, 1.1, '#1f2328'); R(6.5, 4.3, 1, 3, '#7d8791'); R(6.4, -3.4, 1.6, 2.8, '#c62828'); }
    if (s.acc === 'santa') { R(4, 5.4, 6, 3.6, '#fff'); R(3.4, 8, 7.2, 0.8, '#fff'); R(3, -1.2, 8, 3.4, '#d32f2f'); R(4.2, -3, 5.6, 2, '#d32f2f'); R(5.6, -4.4, 3.2, 1.6, '#d32f2f'); R(2.6, 1.6, 8.8, 1.6, '#fff'); c.fillStyle = '#fff'; c.beginPath(); c.arc(x + 9.4 * u, y - 4.6 * u, 1.3 * u, 0, 7); c.fill(); }
    if (s.acc === 'astro') {
      c.fillStyle = 'rgba(170,215,255,.35)'; c.beginPath(); c.arc(x + 7 * u, y + 4 * u, 5.9 * u, 0, 7); c.fill();
      c.strokeStyle = '#eaf3ff'; c.lineWidth = Math.max(1, u * 1.1); c.stroke();
      R(11, 6, 1.6, 6, '#cfd8dc');
    }
    // руки
    const hand = s.hand || s.skin, sleeve = s.acc === 'ninja' ? '#1d1d1f' : s.shirt;
    limb(2, 9, 2, 11, air ? 2.4 : -sw * 0.9, sleeve, hand, 3);
    limb(12, 9, 2, 11, air ? -2.4 : sw * 0.9, sleeve, hand, 3);
    c.restore();
  }

  /* ======================= Профиль (монеты, скины, квесты) ======================= */
  const QUESTS = [
    { id: 'gifts',  title: '🎁 Собери 5 подарков',  goal: 5,  reward: 40, key: 'gifts' },
    { id: 'placed', title: '🧱 Поставь 25 блоков',  goal: 25, reward: 25, key: 'placed' },
    { id: 'broken', title: '⛏ Сломай 40 блоков',    goal: 40, reward: 25, key: 'broken' },
    { id: 'coins',  title: '🪙 Собери 20 монет',    goal: 20, reward: 30, key: 'coins' }
  ];
  let profile = { coins: 0, owned: ['default'], skin: 'default', q: { gifts: 0, placed: 0, broken: 0, coins: 0 }, claimed: {} };
  function loadProfile() {
    try {
      const p = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
      if (p && typeof p === 'object') {
        profile.coins = Math.max(0, Math.floor(+p.coins || 0));
        profile.owned = Array.isArray(p.owned) ? p.owned.filter(i => SKINS[i]) : ['default'];
        if (!profile.owned.includes('default')) profile.owned.unshift('default');
        profile.skin = SKINS[p.skin] && profile.owned.includes(p.skin) ? p.skin : 'default';
        profile.q = Object.assign({ gifts: 0, placed: 0, broken: 0, coins: 0 }, p.q || {});
        profile.claimed = p.claimed && typeof p.claimed === 'object' ? p.claimed : {};
      }
    } catch (e) {}
  }
  function saveProfile() { try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch (e) {} }
  function refreshCoins() { $('coinMenu').textContent = $('coinHud').textContent = profile.coins; const s = $('coinShop'); if (s) s.textContent = profile.coins; }
  function addCoins(n) { profile.coins += n; refreshCoins(); saveProfile(); }
  /* ======================= Новый 2027 год: плашка и подарок ======================= */
  const NY_BONUS = 50;
  const nyDue = () => new Date().getFullYear() === 2027 && !(profile.claimed && profile.claimed.ny2027);
  let nyOpen = false, nyRaf = 0, nyParts = [];
  function nyBurst(x, y, n) {
    const hue = Math.random() * 360;
    for (let i = 0; i < (n || 46); i++) {
      const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 190;
      nyParts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, hue: hue + Math.random() * 40, r: 1.5 + Math.random() * 1.8 });
    }
  }
  function nyLoop(ts) {
    if (!nyOpen) return;
    const c = $('nyC'), g = c.getContext('2d'), w = c.width = innerWidth, h = c.height = innerHeight, dt = Math.min(0.05, (ts - (nyLoop.t || ts)) / 1000); nyLoop.t = ts;
    g.clearRect(0, 0, w, h);
    nyLoop.n = (nyLoop.n || 0) - dt; if (nyLoop.n <= 0) { nyBurst(w * (0.12 + Math.random() * 0.76), h * (0.12 + Math.random() * 0.45)); nyLoop.n = 0.45 + Math.random() * 0.5; }
    nyParts = nyParts.filter(p => p.life > 0);
    nyParts.forEach(p => {
      p.vy += 140 * dt; p.vx *= 0.985; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * 0.75;
      g.globalAlpha = Math.max(0, p.life); g.fillStyle = 'hsl(' + p.hue + ',100%,62%)'; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.fill();
    });
    g.globalAlpha = 1; nyRaf = requestAnimationFrame(nyLoop);
  }
  function nyShow() {
    if (nyOpen) return; nyOpen = true; nyParts = []; nyLoop.t = 0; nyLoop.n = 0;
    $('nySub').textContent = 'Спасибо, что играешь в ModernCraft! Пусть новый год принесёт много больших построек, редких находок и хорошего настроения.';
    $('nyGift').innerHTML = '🎁 Подарок от игры: <b>+' + NY_BONUS + ' 🪙</b>';
    $('nyGo').textContent = '🎁 Забрать подарок'; $('nyGo').onclick = nyClaim; $('ny').classList.add('on');
    nyRaf = requestAnimationFrame(nyLoop);
  }
  function nyClaim() {
    profile.claimed.ny2027 = 1; addCoins(NY_BONUS); sfx('newyear');
    for (let i = 0; i < 5; i++) setTimeout(() => nyBurst(innerWidth * (0.15 + Math.random() * 0.7), innerHeight * (0.15 + Math.random() * 0.5), 60), i * 140);
    $('nyGift').innerHTML = '✔ Подарок получен: <b>+' + NY_BONUS + ' 🪙</b>';
    $('nySub').textContent = eventActive() ? 'Новогодние квесты продолжаются до 15 января — загляни в раздел «Квесты».' : 'Приятной игры в новом году!';
    $('nyGo').textContent = 'Играть'; $('nyGo').onclick = nyClose;
  }
  function nyClose() { nyOpen = false; cancelAnimationFrame(nyRaf); $('ny').classList.remove('on'); }
  function maybeNewYear() { if (nyOpen || !nyDue() || (inGame && playing)) return; nyShow(); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) maybeNewYear(); });
  setInterval(maybeNewYear, 20000);
  function bump(key, n) { if (!eventActive()) return; profile.q[key] = (profile.q[key] || 0) + (n || 1); saveProfile(); }

  /* ======================= Мир ======================= */
  let world = new Uint8Array(W * H);
  let bs = 40, dpr = 1;
  let playing = false, inGame = false;
  let selected = 0, mode = 'break';
  let cam = { x: 0, y: 0 };
  let pickups = [], giftsMade = false, floaters = [];
  const player = { x: 0, y: 0, vx: 0, vy: 0, w: 0.7, h: 1.8, onGround: false, face: 1, walk: 0 };
  const input = { left: false, right: false, jump: false };
  const keys = {};

  const get = (x, y) => (x < 0 || x >= W || y < 0 || y >= H) ? 0 : world[y * W + x];
  const set = (x, y, v) => { if (x >= 0 && x < W && y >= 0 && y < H) world[y * W + x] = v; };

  function generate() {
    world = new Uint8Array(W * H);
    const hs = [];
    for (let x = 0; x < W; x++) {
      const h = 28 + Math.round(4 * Math.sin(x * 0.07) + 3 * Math.sin(x * 0.19 + 1) + 1.5 * Math.sin(x * 0.43));
      hs.push(h);
      for (let y = h; y < H; y++) set(x, y, y < h + 4 ? 1 : 2);
    }
    for (let x = 4; x < W - 4; x += 5 + Math.floor(Math.random() * 6)) {
      const top = hs[x] - 1;
      for (let i = 0; i < 4; i++) set(x, top - i, 3);
      for (let dy = -2; dy <= 0; dy++)
        for (let dx = -2; dx <= 2; dx++)
          if (!(Math.abs(dx) === 2 && dy !== 0) && get(x + dx, top - 4 + dy) === 0) set(x + dx, top - 4 + dy, 5);
    }
    spawn();
    makePickups();
  }
  function spawn() {
    const x = Math.floor(W / 2);
    let y = 0; while (y < H && get(x, y) === 0) y++;
    player.x = x + 0.15; player.y = y - player.h - 0.01; player.vx = player.vy = 0;
  }

  /* Монеты и подарки (отдельный слой поверх мира) */
  function groundY(x) { for (let y = 0; y < H; y++) { const t = world[y * W + x]; if (t === 1 || t === 2) return y; } return H - 1; }
  function makePickups() {
    pickups = []; giftsMade = false;
    for (let x = 8; x < W - 8; x += 2 + Math.floor(Math.random() * 3)) {
      const y = groundY(x) - 1 - (1 + Math.floor(Math.random() * 2));
      if (y > 0 && get(x, y) === 0) pickups.push({ x, y, t: 'c', got: 0 });
    }
    addGifts();
  }
  function addGifts() {
    if (!eventActive() || giftsMade) return;
    giftsMade = true;
    for (let x = 14; x < W - 10; x += 14 + Math.floor(Math.random() * 8)) {
      const g = groundY(x), y = g - 1;
      if (get(x, y) === 0 && get(x, g) !== 0) pickups.push({ x, y, t: 'g', got: 0 });
    }
  }
  function collectPickups() {
    for (const p of pickups) {
      if (p.got) continue;
      if (p.x + 0.8 > player.x && p.x + 0.2 < player.x + player.w && p.y + 0.8 > player.y && p.y + 0.2 < player.y + player.h) {
        p.got = 1;
        if (p.t === 'c') { sfx('coin'); addCoins(1); bump('coins'); floaters.push({ x: p.x + 0.5, y: p.y, t: 0, s: '+1 🪙' }); }
        else { sfx('gift'); addCoins(5); bump('gifts'); floaters.push({ x: p.x + 0.5, y: p.y, t: 0, s: '+5 🎁' }); }
      }
    }
  }

  /* ======================= Сохранение мира (формат 1.2.0 + необязательные поля) ======================= */
  function save() {
    try {
      let s = '';
      for (let i = 0; i < world.length; i += 4096) s += String.fromCharCode.apply(null, world.subarray(i, i + 4096));
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        v: 2, b: btoa(s), px: player.x, py: player.y, sel: selected,
        pk: pickups.map(p => [p.x, p.y, p.t, p.got]), ev: giftsMade ? 1 : 0
      }));
    } catch (e) {}
  }
  function load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const d = JSON.parse(raw);
      const s = atob(d.b);
      if (s.length !== W * H) return false;
      for (let i = 0; i < s.length; i++) world[i] = s.charCodeAt(i);
      player.x = d.px; player.y = d.py; player.vx = player.vy = 0;
      selected = d.sel || 0;
      if (Array.isArray(d.pk)) {
        pickups = d.pk.map(a => ({ x: a[0], y: a[1], t: a[2], got: a[3] ? 1 : 0 }));
        giftsMade = !!d.ev;
      } else { makePickups(); }   // сохранение из версии 1.2.0
      addGifts();                 // если событие началось уже после создания мира
      return true;
    } catch (e) { return false; }
  }
  const hasSave = () => { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } };

  /* ======================= Физика ======================= */
  function hits(px, py) {
    const x0 = Math.floor(px), x1 = Math.floor(px + player.w - 1e-6);
    const y0 = Math.floor(py), y1 = Math.floor(py + player.h - 1e-6);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (x < 0 || x >= W || y >= H) return true;
      if (y >= 0 && world[y * W + x]) return true;
    }
    return false;
  }
  function step(dt) {
    const left = input.left || keys.KeyA || keys.ArrowLeft;
    const right = input.right || keys.KeyD || keys.ArrowRight;
    const jump = input.jump || keys.Space || keys.KeyW || keys.ArrowUp;
    player.vx = (right ? 1 : 0) * 4.8 - (left ? 1 : 0) * 4.8;
    if (player.vx) player.face = Math.sign(player.vx);
    if (jump && player.onGround) { player.vy = -9; player.onGround = false; sfx('jump'); }
    player.vy = Math.min(player.vy + 28 * dt, 22);

    let nx = player.x + player.vx * dt;
    if (hits(nx, player.y)) { nx = player.vx > 0 ? Math.floor(nx + player.w) - player.w - 1e-4 : Math.floor(nx) + 1 + 1e-4; }
    player.x = nx;

    let ny = player.y + player.vy * dt;
    player.onGround = false;
    if (hits(player.x, ny)) {
      if (player.vy > 0) { if (player.vy > 3.2) sfx('land'); ny = Math.floor(ny + player.h) - player.h - 1e-4; player.onGround = true; }
      else ny = Math.floor(ny) + 1 + 1e-4;
      player.vy = 0;
    }
    player.y = ny;
    if (player.y > H + 10) { spawn(); toast('Ты упал — возвращаю на поверхность'); }
  }

  /* ======================= Действия с блоками ======================= */
  function act(px, py, kind) {
    const bx = Math.floor((px + cam.x * bs) / bs);
    const by = Math.floor((py + cam.y * bs) / bs);
    const dx = bx + 0.5 - (player.x + player.w / 2), dy = by + 0.5 - (player.y + player.h / 2);
    if (dx * dx + dy * dy > 36) { toast('Слишком далеко'); return; }
    if (bx < 0 || bx >= W || by < 0 || by >= H) return;
    if (kind === 'break') {
      if (get(bx, by)) { set(bx, by, 0); sfx('break'); bump('broken'); save(); }
    } else if (!get(bx, by)) {
      if (bx + 1 > player.x && bx < player.x + player.w && by + 1 > player.y && by < player.y + player.h) return;
      set(bx, by, HOTBAR[selected]); sfx('place'); bump('placed'); save();
    }
  }
  canvas.addEventListener('pointerdown', e => {
    if (!playing) return;
    e.preventDefault();
    let kind = mode;
    if (e.pointerType === 'mouse') kind = e.button === 2 ? 'place' : 'break';
    act(e.clientX * dpr, e.clientY * dpr, kind);
  });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  /* ======================= Ввод ======================= */
  addEventListener('keydown', e => {
    keys[e.code] = true;
    if (e.code === 'Escape') toggleMenu();
    const n = parseInt(e.key, 10);
    if (playing && n >= 1 && n <= HOTBAR.length) selectSlot(n - 1);
  });
  addEventListener('keyup', e => keys[e.code] = false);
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; input.left = input.right = input.jump = false; });

  function hold(id, name) {
    const el = $(id);
    const on = e => { e.preventDefault(); input[name] = true; el.classList.add('down'); try { el.setPointerCapture(e.pointerId); } catch (_) {} };
    const off = e => { e.preventDefault(); input[name] = false; el.classList.remove('down'); };
    el.addEventListener('pointerdown', on);
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => el.addEventListener(t, off));
  }
  hold('bLeft', 'left'); hold('bRight', 'right'); hold('bJump', 'jump');

  $('modeBtn').addEventListener('pointerdown', e => {
    e.preventDefault();
    mode = mode === 'break' ? 'place' : 'break';
    sfx('mode');
    $('modeBtn').textContent = mode === 'break' ? '⛏' : '🧱';
    toast(mode === 'break' ? 'Режим: ломать' : 'Режим: ставить');
  });

  function buildHotbar() {
    const hb = $('hotbar'); hb.innerHTML = '';
    HOTBAR.forEach((id, i) => {
      const s = document.createElement('div'); s.className = 'slot' + (i === selected ? ' sel' : '');
      s.innerHTML = '<i style="background:' + BLOCKS[id].color + '"></i>';
      s.addEventListener('pointerdown', e => { e.preventDefault(); selectSlot(i); });
      hb.appendChild(s);
    });
  }
  function selectSlot(i) { if (selected !== i) sfx('select'); selected = i; buildHotbar(); toast(BLOCKS[HOTBAR[i]].name); }
  let toastT;
  function toast(t) {
    const el = $('toast'); el.textContent = t; el.style.opacity = 1;
    clearTimeout(toastT); toastT = setTimeout(() => el.style.opacity = 0, 1300);
  }

  /* ======================= Снег (событие) ======================= */
  const snow = [];
  for (let i = 0; i < 70; i++) snow.push({ x: Math.random(), y: Math.random(), r: 1 + Math.random() * 2, v: 25 + Math.random() * 35, d: Math.random() * 6 });
  function updateSnow(dt) { for (const f of snow) { f.y += f.v * dt / innerHeight; f.d += dt; if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); } } }

  /* ======================= Аккаунт (вход через Telegram и ВК) ======================= */
  let auth = { token: null, user: null };
  try { const a = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); if (a && a.token && a.user) auth = a; } catch (e) {}
  function saveAuth() { try { if (auth.token) localStorage.setItem(AUTH_KEY, JSON.stringify(auth)); else localStorage.removeItem(AUTH_KEY); } catch (e) {} }
  function refreshAccChip() { $('accChip').textContent = auth.user ? '👤 ' + auth.user.nickname : '👤 Войти'; }

  async function api(path, opts) {
    opts = opts || {};
    const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 10000);
    try {
      const h = {}; if (opts.body) h['Content-Type'] = 'application/json';
      if (auth.token && !opts.noAuth) h.Authorization = 'Bearer ' + auth.token;
      const r = await fetch(API_URL + path, { method: opts.method || 'GET', headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined, signal: ctrl.signal });
      let j = null; try { j = await r.json(); } catch (_) {}
      return { ok: r.ok, status: r.status, data: j };
    } catch (e) { return { ok: false, status: 0, data: null, net: true }; }
    finally { clearTimeout(tm); }
  }
  const errText = r => r.net ? 'Нет связи с сервером. Проверь интернет и попробуй ещё раз.' : ((r.data && r.data.message) || 'Что-то пошло не так. Попробуй позже.');

  async function checkSession() {
    if (!auth.token) return;
    const r = await api('/api/me');
    if (r.ok && r.data && r.data.user) { auth.user = r.data.user; saveAuth(); }
    else if (r.status === 401) { auth = { token: null, user: null }; saveAuth(); }
    refreshAccChip(); if (screen === 'sAcc') renderAccount();
  }

  let accMsg = '', accLink = '', editing = false;
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const profUrl = u => API_URL + '/u/' + u;
  const tick = () => { try { if (typeof sfx === 'function') sfx('select'); } catch (e) {} };

  /* ======== Экранный редактор текста ========
     Своя клавиатура вместо системной: в альбомной ориентации системная закрывает весь экран,
     а при перезаписи текста в поле курсор прыгал в начало (буквы шли «задом наперёд»). */
  const KB = { ru: ['йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбю'], en: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'] };
  let ed = null, edEl = null;
  function edDom() {
    if (edEl) return edEl;
    edEl = document.createElement('div'); edEl.className = 'ed'; edEl.id = 'ed';
    edEl.innerHTML = '<div class="ed-top"><div class="ed-x" id="edX">✕</div><div class="ed-mid"><div class="ed-title"><span id="edT"></span><span id="edC"></span></div>' +
      '<div class="ed-box" id="edB"></div></div><div class="ed-eye" id="edE">👁</div></div><div class="ed-hint" id="edH"></div><div class="ed-kb" id="edK"></div>';
    document.body.appendChild(edEl);
    $('edX').onclick = () => edClose(null);
    $('edE').onclick = () => { if (ed) { ed.reveal = !ed.reveal; edPaint(); } };
    return edEl;
  }
  function editText(cfg) {
    return new Promise(resolve => {
      if (ed) edClose(null);
      cfg = Object.assign({ title: '', value: '', max: 20, min: 0, kind: 'text', lang: 'ru', langs: ['ru', 'en'], sym: '_-. ', lower: false, secret: false, multiline: false,
        capRe: null, allow: null, validate: null, check: null, hint: '' }, cfg);
      ed = { cfg, value: String(cfg.value || ''), lang: cfg.lang, once: false, lock: false, reveal: false, resolve, asyncOk: null, asyncMsg: '', asyncGood: false, seq: 0, tm: null };
      const el = edDom(); el.className = 'ed on' + (cfg.multiline ? ' multi' : '') + (cfg.kind === 'num' ? ' num' : '');
      $('edT').textContent = cfg.title; $('edE').style.display = cfg.secret ? 'flex' : 'none';
      edBuildKeys(); edPaint(); edCheck();
    });
  }
  function edClose(v) {
    if (!ed) return; const r = ed.resolve; clearTimeout(ed.tm); stopRepeat(); ed = null;
    if (edEl) edEl.className = 'ed'; r(v);
  }
  function edUpper() { return ed.lock || ed.once || !!(ed.cfg.capRe && ed.cfg.capRe.test(ed.value)); }
  function edErr() {
    const c = ed.cfg, v = ed.value;
    if (v.length < c.min) return c.min === c.max ? 'Нужно ' + c.min + ' цифр' : 'Минимум ' + c.min + ' символов';
    return c.validate ? c.validate(v) : null;
  }
  function edOk() {
    const c = ed.cfg; if (edErr()) return false;
    if (c.check && ed.value !== String(c.value || '')) return ed.asyncOk === true;
    return true;
  }
  function edCheck() {
    if (!ed || !ed.cfg.check) return;
    clearTimeout(ed.tm); ed.seq++; const my = ed.seq, v = ed.value;
    ed.asyncOk = null; ed.asyncMsg = '';
    if (edErr() || v === String(ed.cfg.value || '')) { edPaint(); return; }
    ed.asyncMsg = 'Проверяю…'; ed.asyncGood = true; edPaint();
    ed.tm = setTimeout(async () => {
      let r; try { r = await ed.cfg.check(v); } catch (e) { r = { ok: false, msg: 'Не удалось проверить' }; }
      if (!ed || my !== ed.seq) return;
      ed.asyncOk = !!r.ok; ed.asyncMsg = r.msg || ''; ed.asyncGood = !!r.ok; edPaint();
    }, 450);
  }
  function edAdd(ch) {
    if (!ed) return; const c = ed.cfg;
    if (c.lower) ch = ch.toLowerCase();
    if (ch.length !== 1 || ed.value.length >= c.max) return;
    if (c.kind === 'num' ? !/\d/.test(ch) : (c.allow && !c.allow(ch))) return;
    const u0 = edUpper(), o0 = ed.once;
    ed.value += ch; ed.once = false; tick();
    if (c.kind !== 'num' && (edUpper() !== u0 || ed.once !== o0)) edBuildKeys();
    edPaint(); edCheck();
  }
  function edDel() {
    if (!ed || !ed.value) return; const u0 = edUpper();
    ed.value = ed.value.slice(0, -1);
    if (ed.cfg.kind !== 'num' && edUpper() !== u0) edBuildKeys();
    edPaint(); edCheck();
  }
  function edDone() { if (ed && edOk()) { const v = ed.value; edClose(v); } }
  function edPaint() {
    if (!ed) return; const c = ed.cfg, b = $('edB');
    const shown = c.secret && !ed.reveal ? '•'.repeat(ed.value.length) : ed.value;
    b.textContent = ''; const s = document.createElement('span'); s.textContent = shown; b.appendChild(s);
    const cr = document.createElement('span'); cr.className = 'caret'; cr.textContent = '▏'; b.appendChild(cr); b.scrollTop = b.scrollHeight;
    $('edC').textContent = ed.value.length + ' / ' + c.max;
    const h = $('edH'), e = ed.value ? edErr() : null;
    if (e) { h.textContent = e; h.style.color = '#ff9a8a'; }
    else if (ed.asyncMsg) { h.textContent = ed.asyncMsg; h.style.color = ed.asyncGood ? '#8bff7a' : '#ff9a8a'; }
    else { h.textContent = c.hint || ''; h.style.color = '#ccd'; }
    const ok = $('edOk'); if (ok) ok.classList.toggle('off', !edOk());
  }
  let repT = null, repI = null;
  function stopRepeat() { clearTimeout(repT); clearInterval(repI); repT = repI = null; }
  function kkey(row, label, cls, onDown, onClick) {
    const k = document.createElement('div'); k.className = 'kk ' + (cls || ''); k.textContent = label;
    if (onDown) k.addEventListener('pointerdown', e => { e.preventDefault(); onDown(e); });
    if (onClick) k.addEventListener('click', e => { e.preventDefault(); onClick(e); });
    row.appendChild(k); return k;
  }
  function edBuildKeys() {
    if (!ed) return; const c = ed.cfg, K = $('edK'); K.textContent = '';
    const mkRow = () => { const r = document.createElement('div'); r.className = 'ed-row'; K.appendChild(r); return r; };
    const delKey = (r, cls) => { kkey(r, '⌫', cls || 'wide', () => { edDel(); stopRepeat(); repT = setTimeout(() => { repI = setInterval(edDel, 70); }, 380); }); };
    const okKey = (r, cls) => { const k = kkey(r, '✔ Готово', 'ok ' + (cls || ''), null, edDone); k.id = 'edOk'; };
    if (c.kind === 'num') {
      [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']].forEach(a => { const r = mkRow(); a.forEach(d => kkey(r, d, 'big', () => edAdd(d))); });
      const r = mkRow(); delKey(r, 'big'); kkey(r, '0', 'big', () => edAdd('0')); okKey(r, 'big'); edPaint(); return;
    }
    const up = edUpper(), lang = c.langs.indexOf(ed.lang) >= 0 ? ed.lang : c.langs[0];
    const cs = ch => up ? ch.toUpperCase() : ch;
    let r = mkRow(); '1234567890'.split('').forEach(d => kkey(r, d, '', () => edAdd(d)));
    const L = KB[lang];
    r = mkRow(); L[0].split('').forEach(ch => kkey(r, cs(ch), '', () => edAdd(cs(ch))));
    r = mkRow(); L[1].split('').forEach(ch => kkey(r, cs(ch), '', () => edAdd(cs(ch))));
    r = mkRow();
    if (!c.lower) kkey(r, ed.lock ? '⇪' : '⇧', 'wide' + (ed.lock ? ' lock' : (ed.once || up ? ' on' : '')), () => {
      if (ed.lock) { ed.lock = false; ed.once = false; } else if (ed.once || up) { ed.lock = true; ed.once = false; } else ed.once = true; tick(); edBuildKeys(); });
    L[2].split('').forEach(ch => kkey(r, cs(ch), '', () => edAdd(cs(ch)))); delKey(r);
    r = mkRow();
    if (c.langs.length > 1) kkey(r, lang === 'ru' ? 'RU' : 'EN', 'wide', () => { ed.lang = lang === 'ru' ? 'en' : 'ru'; tick(); edBuildKeys(); });
    c.sym.split('').forEach(ch => { if (ch !== ' ') kkey(r, ch, '', () => edAdd(ch)); });
    if (c.sym.indexOf(' ') >= 0) kkey(r, '␣', 'space', () => edAdd(' '));
    okKey(r); edPaint();
  }
  ['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, stopRepeat, true));
  document.addEventListener('keydown', e => {
    if (!ed) return; e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); edDone(); }
    else if (e.key === 'Escape') { e.preventDefault(); edClose(null); }
    else if (e.key === 'Backspace') { e.preventDefault(); edDel(); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); edAdd(e.key); }
  }, true);
  // поле-«кнопка»: показывает значение, по нажатию открывает редактор
  function setTap(el, value, ph, secret) {
    el.classList.toggle('ph', !value); el.textContent = value ? (secret ? '•'.repeat(Math.min(value.length, 20)) : value) : ph;
  }

  /* ---- Вход: игра запоминает «попытку входа» и сама узнаёт, когда вход подтверждён в браузере ---- */
  const PEND_KEY = 'moderncraft_login_v1';
  let pend = null, pollTimer = null, pollBusy = false;
  try { const p = JSON.parse(localStorage.getItem(PEND_KEY) || 'null'); if (p && p.lid && Date.now() - p.t < 600000) pend = p; } catch (e) {}
  function savePend() { try { if (pend) localStorage.setItem(PEND_KEY, JSON.stringify(pend)); else localStorage.removeItem(PEND_KEY); } catch (e) {} }
  function newLid() {
    const a = new Uint8Array(24); (window.crypto || window.msCrypto).getRandomValues(a);
    return btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  const newV = () => String(1000 + Math.floor(Math.random() * 9000));
  function stopPoll() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }
  function startPoll() { stopPoll(); if (!pend) return; pollTimer = setInterval(pollOnce, 2500); pollOnce(); }
  function cancelLogin(msg) { pend = null; savePend(); stopPoll(); accLink = ''; accMsg = msg || ''; if (screen === 'sAcc') renderAccount(); }
  async function pollOnce() {
    if (!pend || pollBusy) return;
    if (!pend.link && auth.token) return;
    if (pend.link && !auth.token) { cancelLogin(''); return; }
    if (Date.now() - pend.t > 600000) { cancelLogin('Время вышло. Нажми кнопку ещё раз.'); return; }
    pollBusy = true;
    const r = await api('/auth/poll', { method: 'POST', body: { lid: pend.lid }, noAuth: !pend.link });
    pollBusy = false;
    if (!pend) return;
    const d = r.ok && r.data;
    if (pend.link && d && d.status === 'ok') { cancelLogin('Привязка не удалась: вход не выполнен. Нажми «Привязать» ещё раз.'); return; }   // привязка никогда не подменяет аккаунт
    if (d && d.status === 'ok' && d.token) {
      auth = { token: d.token, user: d.user }; saveAuth();
      pend = null; savePend(); stopPoll(); accLink = ''; accMsg = ''; editing = false;
      refreshAccChip(); toast('Добро пожаловать, ' + auth.user.nickname + '!');
      if (!inGame) show('sAcc'); else if (screen === 'sAcc') renderAccount();
    } else if (d && d.status === 'linked' && d.user) {
      auth.user = d.user; saveAuth(); pend = null; savePend(); stopPoll(); accLink = ''; accMsg = 'Способ входа привязан ✔';
      refreshAccChip(); toast('Способ входа привязан ✔'); if (screen === 'sAcc') renderAccount();
    } else if (d && d.status === 'expired') cancelLogin('Время вышло. Нажми кнопку ещё раз.');
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollOnce(); });
  addEventListener('focus', () => pollOnce());

