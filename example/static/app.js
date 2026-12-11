(() => {
  const canvas = document.getElementById('sky');
  const ctx = canvas.getContext('2d');
  const starCountBadge = document.getElementById('starCountBadge');
  const hint = document.getElementById('hint');
  const titleEl = document.getElementById('appTitle');
  const titleInput = document.getElementById('titleInput');
  const colorInput = document.getElementById('colorInput');
  const colorValue = document.getElementById('colorValue');
  const maxStarsInput = document.getElementById('maxStarsInput');
  const maxStarsValue = document.getElementById('maxStarsValue');
  const linkInput = document.getElementById('linkInput');
  const linkValue = document.getElementById('linkValue');
  const statusEl = document.getElementById('status');
  const bgmToggle = document.getElementById('bgmToggle');
  const sfxToggle = document.getElementById('sfxToggle');
  const volumeInput = document.getElementById('volumeInput');
  const volumeValue = document.getElementById('volumeValue');

  const btnRandom = document.getElementById('btnRandom');
  const btnBurst = document.getElementById('btnBurst');
  const btnSaveImage = document.getElementById('btnSaveImage');
  const btnClear = document.getElementById('btnClear');
  const btnSaveConfig = document.getElementById('btnSaveConfig');
  const constellationSelect = document.getElementById('constellationSelect');
  const constellationName = document.getElementById('constellationName');
  const constellationMeta = document.getElementById('constellationMeta');
  const constellationDesc = document.getElementById('constellationDesc');
  const constellationMeaning = document.getElementById('constellationMeaning');
  const btnShowConstellation = document.getElementById('btnShowConstellation');
  const btnRandomConstellation = document.getElementById('btnRandomConstellation');

  const state = {
    config: {
      app_title: 'Constellation Canvas',
      default_star_color: '#ffd86b',
      max_stars: 120,
      host: '127.0.0.1',
      port: 5000,
      bgm_enabled: false,
      sfx_enabled: true,
      volume: 0.6,
    },
    stars: [],
    bgStars: [],
    linkDistance: 140,
    pointerDown: false,
    lastDrop: 0,
    lastSfxAt: 0,
    activeConstellation: null,
    constellationLines: [],
    hoverStar: null,
  };

  // Audio assets (stored locally in static/audio/)
  // SFX: free game-style assets from Mixkit (downloaded into this folder).
  const audio = {
    pop: new Audio('/static/audio/star_twinkle.mp3'),      // place star
    burst: new Audio('/static/audio/constellation_burst.mp3'), // burst
    reveal: new Audio('/static/audio/magic_reveal.mp3'),   // scatter/random
  };
  audio.pop.preload = 'auto';
  audio.burst.preload = 'auto';
  audio.reveal.preload = 'auto';

  // BGM: synthesized "cosmic drone" (Web Audio) for an astrology/space mood.
  // No external file needed; the synth code lives in this folder.
  let bgmCtx = null;
  let bgmNodes = null;

  function ensureBgmContext() {
    if (bgmCtx) return bgmCtx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    bgmCtx = new AC();
    return bgmCtx;
  }

  function startBgm() {
    const ctx = ensureBgmContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (bgmNodes) return;

    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);

    // gentle cosmic pad: a few detuned oscillators + slow filter
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.6;
    filter.connect(master);

    const freqs = [110, 164.81, 220, 277.18]; // Am9-ish / spacey
    const oscs = freqs.map((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = i % 2 === 0 ? 'sine' : 'triangle';
      o.frequency.value = f;
      o.detune.value = (i - 1.5) * 7;
      g.gain.value = i === 0 ? 0.10 : 0.05;
      o.connect(g);
      g.connect(filter);
      o.start();
      return { o, g };
    });

    // slow LFO for shimmer
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 0.08;
    lfoGain.gain.value = 120;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    bgmNodes = { master, filter, oscs, lfo, lfoGain };
    applyVolume();
    // fade in
    const v = Math.max(0, Math.min(1, Number(state.config.volume))) * 0.35;
    master.gain.setTargetAtTime(v, ctx.currentTime, 0.6);
  }

  function stopBgm() {
    if (!bgmCtx || !bgmNodes) return;
    const { master, oscs, lfo } = bgmNodes;
    try {
      master.gain.setTargetAtTime(0.0001, bgmCtx.currentTime, 0.2);
    } catch (_) {}
    const nodes = bgmNodes;
    bgmNodes = null;
    // stop after fade
    setTimeout(() => {
      try { nodes.oscs.forEach(n => n.o.stop()); } catch (_) {}
      try { nodes.lfo.stop(); } catch (_) {}
      try { nodes.master.disconnect(); } catch (_) {}
    }, 900);
  }

  function applyVolume() {
    const v = Math.max(0, Math.min(1, Number(state.config.volume)));
    audio.pop.volume = Math.min(1, v * 0.8);
    audio.burst.volume = Math.min(1, v * 0.85);
    audio.reveal.volume = Math.min(1, v * 0.75);
    if (bgmNodes && bgmCtx) {
      bgmNodes.master.gain.setTargetAtTime(v * 0.35, bgmCtx.currentTime, 0.15);
    }
  }

  function syncBgm() {
    applyVolume();
    if (state.config.bgm_enabled) startBgm();
    else stopBgm();
  }

  function playSfx(name) {
    if (!state.config.sfx_enabled) return;
    const base = audio[name];
    if (!base) return;
    const now = performance.now();
    // throttle pop sounds when dragging
    if (name === 'pop' && now - state.lastSfxAt < 70) return;
    state.lastSfxAt = now;
    try {
      const s = base.cloneNode();
      s.volume = base.volume;
      s.play().catch(() => {});
    } catch (_) {
      // ignore audio errors
    }
  }

  const CONSTELLATIONS = [
    {
      id: 'orion',
      nameVi: 'Lạp Hộ (Orion)',
      nameEn: 'Orion',
      season: 'Mùa đông',
      meta: 'Thợ săn • Đai lưng 3 sao + 2 vai + 2 chân sáng',
      desc: 'Một trong những chòm sao nổi tiếng nhất bầu trời đêm. Ba sao thẳng hàng tạo thành đai lưng Orion, hai vai và hai chân sáng đối xứng rõ.',
      meaning: 'Trong thần thoại Hy Lạp, Orion là thợ săn vĩ đại. Chòm sao tượng trưng cho sức mạnh, lòng dũng cảm và khát vọng chinh phục. Đai lưng Orion (Alnitak–Alnilam–Mintaka) rất dễ nhận ra; Betelgeuse (vai) và Rigel (chân) là hai sao sáng nổi bật.',
      stars: [
        {name:'Meissa', x:0.50, y:0.12},
        {name:'Betelgeuse', x:0.38, y:0.24},
        {name:'Bellatrix', x:0.62, y:0.24},
        {name:'Alnitak', x:0.44, y:0.48},
        {name:'Alnilam', x:0.50, y:0.50},
        {name:'Mintaka', x:0.56, y:0.52},
        {name:'Saiph', x:0.42, y:0.76},
        {name:'Rigel', x:0.64, y:0.74}
      ],
      lines: [[0,1],[0,2],[1,2],[1,3],[2,5],[3,4],[4,5],[3,6],[5,7],[6,7]]
    },
    {
      id: 'ursa_major',
      nameVi: 'Đại Hùng (Ursa Major)',
      nameEn: 'Ursa Major / Big Dipper',
      season: 'Quanh năm (Bắc bán cầu)',
      meta: 'Gấu Lớn • Nhóm sao Bắc Đẩu',
      desc: 'Chòm sao lớn và quen thuộc. Phần Bắc Đẩu (Big Dipper) giống cái gầu, dùng để tìm sao Bắc Cực.',
      meaning: 'Đại Hùng gắn với nhiều truyền thuyết về con gấu lớn. Bắc Đẩu tượng trưng cho sự dẫn đường và bảo hộ. Hai sao Dubhe và Merak chỉ về phía sao Bắc Cực (Polaris).',
      stars: [
        {name:'Dubhe', x:0.28, y:0.35}, {name:'Merak', x:0.38, y:0.45},
        {name:'Phecda', x:0.52, y:0.48}, {name:'Megrez', x:0.56, y:0.36},
        {name:'Alioth', x:0.66, y:0.28}, {name:'Mizar', x:0.76, y:0.24},
        {name:'Alkaid', x:0.86, y:0.18}
      ],
      lines: [[0,1],[1,2],[2,3],[3,0],[3,4],[4,5],[5,6]]
    },
    {
      id: 'cassiopeia',
      nameVi: 'Tiên Hậu (Cassiopeia)',
      nameEn: 'Cassiopeia',
      season: 'Mùa thu',
      meta: 'Nữ hoàng • Hình chữ W',
      desc: 'Chòm sao có hình chữ W (hoặc M) rất dễ nhận biết, nằm đối diện Đại Hùng qua sao Bắc Cực.',
      meaning: 'Cassiopeia là nữ hoàng trong thần thoại Hy Lạp. Hình chữ W đặc trưng tượng trưng cho ngai vàng và rất dễ nhận biết trên bầu trời phương bắc.',
      stars: [
        {name:'Caph', x:0.20, y:0.30}, {name:'Schedar', x:0.35, y:0.55},
        {name:'Gamma Cas', x:0.50, y:0.35}, {name:'Ruchbah', x:0.65, y:0.58},
        {name:'Segin', x:0.80, y:0.32}
      ],
      lines: [[0,1],[1,2],[2,3],[3,4]]
    },
    {
      id: 'scorpius',
      nameVi: 'Thiên Yết (Scorpius)',
      nameEn: 'Scorpius',
      season: 'Mùa hè',
      meta: 'Bọ cạp • Sao Antares đỏ rực',
      desc: 'Chòm sao hoàng đạo nổi bật với hình dáng như con bọ cạp, tâm là sao Antares màu đỏ cam đặc trưng.',
      meaning: 'Thiên Yết gắn với truyền thuyết bọ cạp và thợ săn Orion. Trong chiêm tinh, Bọ Cạp tượng trưng cho sự biến đổi, chiều sâu cảm xúc và sức mạnh nội tâm. Antares là "trái tim bọ cạp".',
      stars: [
        {name:'Graffias', x:0.30, y:0.22}, {name:'Dschubba', x:0.38, y:0.28},
        {name:'Antares', x:0.45, y:0.42}, {name:'Tau Sco', x:0.52, y:0.55},
        {name:'Epsilon Sco', x:0.58, y:0.64}, {name:'Mu Sco', x:0.66, y:0.72},
        {name:'Zeta Sco', x:0.74, y:0.68}, {name:'Shaula', x:0.80, y:0.58}
      ],
      lines: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,7],[7,4]]
    },
    {
      id: 'leo',
      nameVi: 'Sư Tử (Leo)',
      nameEn: 'Leo',
      season: 'Mùa xuân',
      meta: 'Sư tử • Chòm sao hoàng đạo',
      desc: 'Chòm sao hoàng đạo mang hình ảnh con sư tử. Phần đầu giống dấu hỏi ngược, với Regulus là ngôi sao sáng nhất.',
      meaning: 'Leo liên hệ với Sư tử Nemean trong thần thoại Hy Lạp. Trong chiêm tinh, Sư Tử tượng trưng cho tự tin, sáng tạo và bản lĩnh lãnh đạo. Regulus là sao sáng nhất của chòm.',
      stars: [
        {name:'Regulus', x:0.55, y:0.72}, {name:'Algieba', x:0.38, y:0.42},
        {name:'Denebola', x:0.78, y:0.40}, {name:'Zosma', x:0.60, y:0.45},
        {name:'Eta Leo', x:0.42, y:0.58}, {name:'Adhafera', x:0.32, y:0.30}
      ],
      lines: [[0,4],[4,1],[1,5],[1,3],[3,2],[2,0],[3,4]]
    },
    {
      id: 'cygnus',
      nameVi: 'Thiên Nga (Cygnus)',
      nameEn: 'Cygnus',
      season: 'Mùa hè',
      meta: 'Thiên nga • Còn gọi là Bắc Thập',
      desc: 'Chòm sao hình cây thánh giá lớn (Bắc Thập), tượng trưng cho thiên nga đang bay dọc dải Ngân Hà.',
      meaning: 'Cygnus tượng trưng cho thiên nga trong thần thoại Hy Lạp, gắn với vẻ đẹp và sự thanh khiết. Deneb là một đỉnh của Tam Giác Mùa Hè.',
      stars: [
        {name:'Deneb', x:0.50, y:0.16}, {name:'Sadr', x:0.50, y:0.42},
        {name:'Gienah', x:0.32, y:0.48}, {name:'Delta Cyg', x:0.68, y:0.46},
        {name:'Albireo', x:0.50, y:0.78}
      ],
      lines: [[0,1],[1,4],[1,2],[1,3]]
    },
    {
      id: 'gemini',
      nameVi: 'Song Tử (Gemini)',
      nameEn: 'Gemini',
      season: 'Mùa đông',
      meta: 'Cặp song sinh • Castor & Pollux',
      desc: 'Chòm sao hoàng đạo biểu tượng cho cặp song sinh, nổi bật với hai sao sáng Castor và Pollux.',
      meaning: 'Gemini đại diện cho cặp song sinh Castor và Pollux, biểu tượng của tình anh em và sự gắn kết. Trong chiêm tinh, Song Tử gắn với sự tò mò và giao tiếp.',
      stars: [
        {name:'Castor', x:0.42, y:0.20}, {name:'Pollux', x:0.58, y:0.24},
        {name:'Alhena', x:0.62, y:0.58}, {name:'Wasat', x:0.52, y:0.52},
        {name:'Mebsuta', x:0.40, y:0.46}, {name:'Tejat', x:0.34, y:0.62}
      ],
      lines: [[0,4],[4,5],[5,3],[3,2],[1,3],[4,3]]
    },
    {
      id: 'taurus',
      nameVi: 'Kim Ngưu (Taurus)',
      nameEn: 'Taurus',
      season: 'Mùa đông',
      meta: 'Bò đực • Aldebaran & Hyades',
      desc: 'Chòm sao hoàng đạo với sao Aldebaran đỏ cam. Vùng gần đó có cụm Pleiades (Thất Nữ) rất nổi tiếng.',
      meaning: 'Taurus tượng trưng cho bò đực, gắn với sức bền và sự ổn định. Trong chiêm tinh, Kim Ngưu đại diện cho sự kiên nhẫn và giá trị bền vững. Aldebaran là "con mắt" bò đực.',
      stars: [
        {name:'Aldebaran', x:0.48, y:0.52}, {name:'Elnath', x:0.72, y:0.28},
        {name:'Zeta Tau', x:0.66, y:0.40}, {name:'Hyadum I', x:0.42, y:0.58},
        {name:'Hyadum II', x:0.44, y:0.46}, {name:'Ain', x:0.52, y:0.44}
      ],
      lines: [[3,0],[0,4],[4,5],[5,2],[2,1],[0,5]]
    }
  ];

  function setStatus(msg, isError = false) {
    statusEl.textContent = msg;
    statusEl.className = 'status' + (isError ? ' error' : '');
    if (!isError && msg) {
      setTimeout(() => {
        if (statusEl.textContent === msg) statusEl.textContent = '';
      }, 2600);
    }
  }

  function rand(min, max) { return Math.random() * (max - min) + min; }

  function hexToRgb(hex) {
    const h = hex.replace('#', '').trim();
    const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
    const num = parseInt(full, 16);
    if (Number.isNaN(num) || (full.length !== 6)) return { r: 255, g: 216, b: 107 };
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function makeBgStars() {
    const count = 180;
    state.bgStars = Array.from({ length: count }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: rand(0.3, 1.8),
      a: rand(0.2, 0.9),
      tw: rand(0.002, 0.02),
      phase: rand(0, Math.PI * 2),
    }));
  }

  function addStar(x, y, color = colorInput.value, big = false, silent = false) {
    const max = Number(state.config.max_stars) || 120;
    if (state.stars.length >= max) {
      // remove oldest to keep interaction alive
      state.stars.shift();
    }
    state.stars.push({
      x, y,
      r: big ? rand(2.4, 4.2) : rand(1.4, 3.0),
      color,
      tw: rand(0.008, 0.025),
      phase: rand(0, Math.PI * 2),
      born: performance.now(),
    });
    updateBadge();
    hint.classList.add('hidden');
    if (!silent) playSfx('pop');
  }

  function updateBadge() {
    const n = state.stars.length;
    starCountBadge.textContent = n + ' sao';
  }

  function getCanvasPos(evt) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (evt.clientX - rect.left) * scaleX,
      y: (evt.clientY - rect.top) * scaleY,
    };
  }

  function findStarNear(x, y, radius = 14) {
    let best = null;
    let bestD = radius;
    for (const s of state.stars) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bestD) { best = s; bestD = d; }
    }
    return best;
  }

  function scatterStars(n = 28, silent = false) {
    for (let i = 0; i < n; i++) {
      addStar(rand(40, canvas.width - 40), rand(40, canvas.height - 40), colorInput.value, Math.random() > 0.75, true);
    }
    if (!silent) playSfx('reveal');
  }

  function burst() {
    const cx = rand(canvas.width * 0.25, canvas.width * 0.75);
    const cy = rand(canvas.height * 0.25, canvas.height * 0.75);
    const n = 26;
    const base = colorInput.value;
    for (let i = 0; i < n; i++) {
      const angle = (Math.PI * 2 * i) / n + rand(-0.12, 0.12);
      const dist = rand(30, 220);
      addStar(cx + Math.cos(angle) * dist, cy + Math.sin(angle) * dist, base, Math.random() > 0.6, true);
    }
    // center star
    addStar(cx, cy, '#ffffff', true, true);
    playSfx('burst');
  }

  function clearSky() {
    if (state.activeConstellation) {
      // keep constellation stars, remove only user-added ones
      state.stars = state.stars.filter(s => s.preset);
      updateBadge();
      setStatus('Đã xóa sao bạn thêm (giữ lại chòm sao).');
    } else {
      state.stars = [];
      state.constellationLines = [];
      updateBadge();
      hint.classList.remove('hidden');
    }
  }

  function getConstellation(id) {
    return CONSTELLATIONS.find(c => c.id === id) || null;
  }

  function setConstellationInfo(c) {
    if (!c) {
      constellationName.textContent = 'Chế độ tự do';
      constellationMeta.textContent = 'Tự tạo chòm sao của riêng bạn';
      constellationDesc.textContent = 'Click lên bầu trời để thả sao. Chọn một chòm sao nổi tiếng ở trên để xem hình dạng và thông tin.';
      constellationMeaning.textContent = 'Chế độ tự do: bạn có thể tự nối sao và tạo câu chuyện riêng cho chòm sao của mình.';
      return;
    }
    constellationName.textContent = c.nameVi;
    constellationMeta.textContent = `${c.nameEn} • ${c.season} • ${c.meta}`;
    constellationDesc.textContent = c.desc;
    constellationMeaning.textContent = c.meaning || '';
  }

  function loadConstellation(id, opts = {}) {
    const c = getConstellation(id);
    state.activeConstellation = c ? c.id : null;
    state.constellationLines = [];
    state.hoverStar = null;

    // remove previous preset stars, keep user stars? simpler: reset to preset + no user stars
    state.stars = [];

    if (!c) {
      setConstellationInfo(null);
      updateBadge();
      hint.classList.remove('hidden');
      if (!opts.silent) setStatus('Đã chuyển về chế độ tự do.');
      return;
    }

    const padX = canvas.width * 0.12;
    const padY = canvas.height * 0.14;
    const w = canvas.width - padX * 2;
    const h = canvas.height - padY * 2;
    const points = c.stars.map(s => ({
      x: padX + s.x * w,
      y: padY + s.y * h,
      r: 3.2,
      color: '#ffe8a3',
      tw: rand(0.008, 0.02),
      phase: rand(0, Math.PI * 2),
      born: performance.now(),
      preset: true,
      name: s.name,
      constellationId: c.id,
    }));
    state.stars = points;
    state.constellationLines = c.lines.map(pair => ({ a: pair[0], b: pair[1] }));
    setConstellationInfo(c);
    updateBadge();
    hint.classList.add('hidden');
    if (!opts.silent) {
      playSfx('reveal');
      setStatus(`Đã hiển thị chòm sao ${c.nameVi}.`);
    }
  }

  function initConstellationUI() {
    CONSTELLATIONS.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.nameVi} (${c.nameEn})`;
      constellationSelect.appendChild(opt);
    });

    constellationSelect.addEventListener('change', () => {
      loadConstellation(constellationSelect.value);
    });
    btnShowConstellation.addEventListener('click', () => {
      loadConstellation(constellationSelect.value);
    });
    btnRandomConstellation.addEventListener('click', () => {
      const pick = CONSTELLATIONS[Math.floor(Math.random() * CONSTELLATIONS.length)];
      constellationSelect.value = pick.id;
      loadConstellation(pick.id);
    });
  }

  function drawBackground(t) {
    // deep sky gradient
    const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
    g.addColorStop(0, '#0a1024');
    g.addColorStop(0.5, '#0b1530');
    g.addColorStop(1, '#070b18');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // subtle nebula blobs
    const blob = (x, y, r, color, alpha) => {
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, color.replace('ALPHA', String(alpha)));
      rg.addColorStop(1, color.replace('ALPHA', '0'));
      ctx.fillStyle = rg;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    blob(canvas.width * 0.2, canvas.height * 0.3, 220, 'rgba(120, 90, 255, ALPHA)', 0.12);
    blob(canvas.width * 0.78, canvas.height * 0.25, 260, 'rgba(255, 120, 180, ALPHA)', 0.08);
    blob(canvas.width * 0.6, canvas.height * 0.75, 260, 'rgba(80, 180, 255, ALPHA)', 0.08);

    // background stars
    for (const s of state.bgStars) {
      const tw = 0.65 + 0.35 * Math.sin(t * s.tw + s.phase);
      ctx.beginPath();
      ctx.fillStyle = `rgba(220, 235, 255, ${s.a * tw})`;
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawConnections() {
    const maxD = Number(state.linkDistance) || 140;

    // Preset constellation lines (strong, golden)
    if (state.constellationLines && state.constellationLines.length) {
      for (const line of state.constellationLines) {
        const a = state.stars[line.a];
        const b = state.stars[line.b];
        if (!a || !b) continue;
        ctx.strokeStyle = 'rgba(255, 220, 120, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        // soft glow line
        ctx.strokeStyle = 'rgba(120, 180, 255, 0.12)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }

    // Dynamic proximity lines for all stars (keeps creative mode fun)
    for (let i = 0; i < state.stars.length; i++) {
      for (let j = i + 1; j < state.stars.length; j++) {
        const a = state.stars[i];
        const b = state.stars[j];
        // skip if this exact pair is already a preset line
        const isPresetPair = a.preset && b.preset && state.constellationLines.some(
          l => (l.a === i && l.b === j) || (l.a === j && l.b === i)
        );
        if (isPresetPair) continue;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d = Math.hypot(dx, dy);
        if (d < maxD) {
          const alpha = (1 - d / maxD) * 0.35;
          const rgb = hexToRgb(a.color);
          ctx.strokeStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
  }

  function drawStars(t) {
    for (const s of state.stars) {
      const tw = 0.7 + 0.3 * Math.sin(t * s.tw + s.phase);
      const rgb = hexToRgb(s.color);
      const isHover = state.hoverStar === s;

      // glow
      const glowR = s.r * (isHover ? 8 : 6);
      const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, glowR);
      g.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${0.55 * tw})`);
      g.addColorStop(0.4, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${0.18 * tw})`);
      g.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.x, s.y, glowR, 0, Math.PI * 2);
      ctx.fill();

      // core
      ctx.beginPath();
      ctx.fillStyle = `rgba(255, 255, 245, ${0.95 * tw})`;
      ctx.arc(s.x, s.y, s.r * (isHover ? 0.9 : 0.7), 0, Math.PI * 2);
      ctx.fill();

      // colored ring
      ctx.beginPath();
      ctx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${0.9 * tw})`;
      ctx.arc(s.x, s.y, s.r * (isHover ? 1.35 : 1), 0, Math.PI * 2);
      ctx.fill();
    }

    // labels for preset constellation stars
    for (const s of state.stars) {
      if (!s.preset || !s.name) continue;
      const isHover = state.hoverStar === s;
      ctx.font = `${isHover ? 'bold 13px' : '12px'} sans-serif`;
      ctx.fillStyle = isHover ? 'rgba(255, 246, 200, 0.98)' : 'rgba(210, 225, 255, 0.72)';
      ctx.fillText(s.name, s.x + 8, s.y - 8);
    }

    // hover tooltip
    if (state.hoverStar && state.hoverStar.name) {
      const s = state.hoverStar;
      const label = s.name;
      ctx.font = 'bold 13px sans-serif';
      const w = ctx.measureText(label).width + 16;
      const bx = Math.min(s.x + 12, canvas.width - w - 8);
      const by = Math.max(s.y - 34, 8);
      ctx.fillStyle = 'rgba(10, 16, 32, 0.85)';
      ctx.strokeStyle = 'rgba(255, 216, 107, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx, by, w, 24, 8);
      else ctx.rect(bx, by, w, 24);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff4c2';
      ctx.fillText(label, bx + 8, by + 16);
    }

    // Constellation label overlay
    if (state.activeConstellation) {
      const c = getConstellation(state.activeConstellation);
      if (c) {
        ctx.save();
        ctx.font = 'bold 28px sans-serif';
        ctx.fillStyle = 'rgba(255, 244, 210, 0.92)';
        ctx.fillText(c.nameVi, 24, 42);
        ctx.font = '14px sans-serif';
        ctx.fillStyle = 'rgba(170, 200, 255, 0.75)';
        ctx.fillText(`${c.nameEn} • ${c.season}`, 24, 64);
        ctx.restore();
      }
    }
  }

  function frame(t) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawBackground(t);
    drawConnections();
    drawStars(t);
    requestAnimationFrame(frame);
  }

  async function loadConfig() {
    try {
      const res = await fetch('/api/config');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const cfg = await res.json();
      state.config = { ...state.config, ...cfg };
      applyConfigToUI();
    } catch (err) {
      console.warn('Could not load config, using defaults', err);
      applyConfigToUI();
    }
  }

  function applyConfigToUI() {
    document.title = state.config.app_title || 'Constellation Canvas';
    titleEl.textContent = state.config.app_title || 'Constellation Canvas';
    titleInput.value = state.config.app_title || '';
    colorInput.value = state.config.default_star_color || '#ffd86b';
    colorValue.textContent = colorInput.value;
    maxStarsInput.value = String(state.config.max_stars || 120);
    maxStarsValue.textContent = String(state.config.max_stars || 120);
    bgmToggle.checked = Boolean(state.config.bgm_enabled);
    sfxToggle.checked = Boolean(state.config.sfx_enabled);
    const vol = Math.round((Number(state.config.volume) || 0) * 100);
    volumeInput.value = String(vol);
    volumeValue.textContent = String(vol);
    applyVolume();
  }

  async function saveConfig() {
    const payload = {
      app_title: titleInput.value.trim() || 'Constellation Canvas',
      default_star_color: colorInput.value,
      max_stars: Number(maxStarsInput.value),
      host: state.config.host,
      port: state.config.port,
      bgm_enabled: bgmToggle.checked,
      sfx_enabled: sfxToggle.checked,
      volume: Number(volumeInput.value) / 100,
    };
    setStatus('Đang lưu cài đặt...');
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Save failed');
      state.config = { ...state.config, ...data.config };
      applyConfigToUI();
      setStatus('Đã lưu vào config.json trong thư mục dự án.');
    } catch (err) {
      console.error(err);
      setStatus('Không lưu được cài đặt: ' + err.message, true);
    }
  }

  function saveImage() {
    // render one clean frame onto a temp canvas for export
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    const ectx = exportCanvas.getContext('2d');
    // draw current canvas as-is
    ectx.drawImage(canvas, 0, 0);
    // add small title watermark
    ectx.font = '20px sans-serif';
    ectx.fillStyle = 'rgba(255,255,255,0.55)';
    ectx.fillText(state.config.app_title || 'Constellation Canvas', 20, exportCanvas.height - 20);

    const a = document.createElement('a');
    a.download = 'constellation.png';
    a.href = exportCanvas.toDataURL('image/png');
    a.click();
  }

  // Events
  canvas.addEventListener('pointerdown', (e) => {
    const p = getCanvasPos(e);
    const hit = findStarNear(p.x, p.y, 16);
    state.hoverStar = hit;
    if (hit && hit.preset) {
      // Selecting a constellation star: show info, don't create a new star
      setStatus(`⭐ ${hit.name} (${getConstellation(state.activeConstellation)?.nameVi || 'Chòm sao'})`);
      playSfx('pop');
      return;
    }
    state.pointerDown = true;
    canvas.setPointerCapture(e.pointerId);
    addStar(p.x, p.y);
    state.lastDrop = performance.now();
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = getCanvasPos(e);
    state.hoverStar = findStarNear(p.x, p.y, 16);
    if (!state.pointerDown) return;
    // If dragging over an existing preset star, don't spam new stars
    if (state.hoverStar && state.hoverStar.preset) return;
    const now = performance.now();
    if (now - state.lastDrop < 35) return; // throttle
    addStar(p.x, p.y);
    state.lastDrop = now;
  });
  canvas.addEventListener('mouseleave', () => { state.hoverStar = null; });
  window.addEventListener('pointerup', () => { state.pointerDown = false; });
  window.addEventListener('pointercancel', () => { state.pointerDown = false; });

  btnRandom.addEventListener('click', () => scatterStars(28));
  btnBurst.addEventListener('click', burst);
  btnClear.addEventListener('click', clearSky);
  btnSaveImage.addEventListener('click', saveImage);
  btnSaveConfig.addEventListener('click', saveConfig);

  colorInput.addEventListener('input', () => { colorValue.textContent = colorInput.value; });
  maxStarsInput.addEventListener('input', () => { maxStarsValue.textContent = maxStarsInput.value; });
  linkInput.addEventListener('input', () => {
    linkValue.textContent = linkInput.value;
    state.linkDistance = Number(linkInput.value);
  });
  titleInput.addEventListener('input', () => {
    titleEl.textContent = titleInput.value.trim() || 'Constellation Canvas';
    document.title = titleEl.textContent;
  });

  bgmToggle.addEventListener('change', () => {
    state.config.bgm_enabled = bgmToggle.checked;
    syncBgm();
  });
  sfxToggle.addEventListener('change', () => {
    state.config.sfx_enabled = sfxToggle.checked;
  });
  volumeInput.addEventListener('input', () => {
    volumeValue.textContent = volumeInput.value;
    state.config.volume = Number(volumeInput.value) / 100;
    applyVolume();
  });

  // Init
  makeBgStars();
  state.linkDistance = Number(linkInput.value);
  initConstellationUI();
  loadConfig().then(() => {
    // Default: show a famous constellation (astrology theme)
    const defaultConstellation = 'orion';
    constellationSelect.value = defaultConstellation;
    loadConstellation(defaultConstellation, { silent: true });
    syncBgm();
  });
  requestAnimationFrame(frame);
})();
