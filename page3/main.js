'use strict';

// 页面三｜终章烟花与交互（独立可运行）
(function () {
  // ----------------------------- 配置 ---------------------------------
  const CONFIG = {
    // 物理
    g: 460,               // 重力 px/s^2（建议范围 380~520）
    drag: 0.035,          // 空气阻尼（速度一阶阻尼系数）建议 0.02~0.06

    // 频率与并发
    baseInterval: [0.8, 1.8], // 基础节奏（s/发）更快
    denseChance: 0.45,        // 偶发密集段概率更高
    denseBurst: [3, 5],       // 密集段内额外插发 3~5 发（间隔 0.12~0.25s）
    interactiveThrottleMs: 320,
    maxConcurrent: 10,        // 同时在场烟花上限（低端会自动降级）

    // 火箭
    rocketSpeedJitter: 0.10,  // 初速度抖动 ±10%
    rocketMinApex: 0.22,      // 自动烟花顶点高度（占屏高）
    rocketMaxApex: 0.45,
    trailLife: [0.18, 0.30],  // 尾迹寿命（s）
    trailSpawnRate: 80,       // 尾迹生成频率（个/秒）
    // 上升观感调节
    rocketGravityScale: 0.8,  // 仅对火箭应用的重力比例（<1 上升更慢）
    rocketDragScale: 0.85,    // 仅对火箭应用的阻尼比例（略降更平滑）
    rocketSpriteScale: 0.6,   // 火箭光斑体积（默认 1 → 0.6 更小）
    rocketTrailAlpha: 0.75,   // 尾迹透明度（默认 0.9 → 0.75 更柔）

    // 绽放
    shapes: ['peony', 'chrys', 'ring', 'willow', 'palm', 'crossette', 'saturn'],
    fragCount: [160, 300],    // 碎片数
    fragSpeed: [260, 460],    // 初速 px/s
    fragLife: [1.4, 2.6],     // 碎片寿命 s
    secondBurstProb: [0.18, 0.30], // 二次爆概率
    secondFragCount: [60, 120],
    // 爆开后粒子默认体积区间（更大更饱满）
    fragSize: [1.8, 3.0],

    // 视觉
    // 备用色（无调色板时使用）
    colors: [0xfff0b1, 0xffc0cb, 0xa6c8ff, 0x9effce, 0xfff9f0, 0xffd6a6, 0xff8247, 0x9ad8ff],
    // 多调色板（每次绽放随机挑一组）
    colorPalettes: [
      [0xfff0b1, 0xffc0cb, 0xa6c8ff, 0x9effce],               // pastel
      [0xff3b3b, 0xff7a00, 0xfffb00, 0x00ff85, 0x00c8ff],      // neon
      [0xffd700, 0xff8c00, 0xdc143c, 0x4169e1, 0x8a2be2],      // royal
      [0xffc0cb, 0xffa6c9, 0xffe0e6, 0xfff7f7, 0xffd6a6],      // sakura
    ],
    blendMode: 'add', // additive | screen

    // 自动降级
    dprCap: 2,
  };

  // --------------------------- 设备/渲染 --------------------------------
  const dpr = Math.min(window.devicePixelRatio || 1, CONFIG.dprCap);
  const deviceMem = (navigator.deviceMemory || 4);
  const perfScale = (deviceMem <= 2 ? 0.6 : deviceMem < 4 ? 0.8 : 1.0) * (dpr >= 3 ? 0.85 : 1.0);

  const resolution = dpr >= 2 ? 2 : (dpr >= 1.5 ? 1.5 : 1);
  const app = new PIXI.Application({
    resizeTo: window,
    backgroundAlpha: 0,
    antialias: true,
    resolution,
    powerPreference: 'high-performance',
    autoDensity: true,
  });
  document.getElementById('app').appendChild(app.view);

  // 噪点层（降低渐变条带感）
  const noiseCanvas = createNoiseLayer();
  document.body.appendChild(noiseCanvas);

  // 舞台层级
  const rocketLayer = new PIXI.Container();
  const trailLayer = new PIXI.ParticleContainer(4000, { position: true, scale: true, rotation: true, uvs: false, alpha: true, tint: true });
  const fragLayer = new PIXI.ParticleContainer(24000, { position: true, scale: true, rotation: false, uvs: false, alpha: true, tint: true });
  app.stage.addChild(trailLayer, fragLayer, rocketLayer);
  const BLEND = (CONFIG.blendMode === 'screen') ? PIXI.BLEND_MODES.SCREEN : PIXI.BLEND_MODES.ADD;
  trailLayer.blendMode = BLEND; fragLayer.blendMode = BLEND; rocketLayer.blendMode = BLEND;

  // ----------------------------- 状态 -----------------------------------
  const state = {
    width: app.screen.width,
    height: app.screen.height,
    time: 0,
    rockets: [],
    frags: [],
    trails: [],
    activeRockets: 0,
    activeFrags: 0,
    lastPointerTime: 0,
  };

  // 贴图
  const glowTexture = createGlowTexture();

  // 预分配池
  const MAX_CONCURRENT = deviceMem <= 2 ? Math.min(6, CONFIG.maxConcurrent) : CONFIG.maxConcurrent;
  const MAX_FRAGS_PER_BLOOM = Math.round(lerp(CONFIG.fragCount[0], CONFIG.fragCount[1], perfScale));
  const FRAG_POOL_SIZE = Math.max(2400, Math.round(MAX_FRAGS_PER_BLOOM * (MAX_CONCURRENT + 2)));
  const TRAIL_POOL_SIZE = Math.round(3200 * perfScale + 800);
  const ROCKET_POOL_SIZE = MAX_CONCURRENT + 4;

  // 粒子池结构
  const fragPool = new Array(FRAG_POOL_SIZE);
  const trailPool = new Array(TRAIL_POOL_SIZE);
  const rocketPool = new Array(ROCKET_POOL_SIZE);
  let fragFree = [], trailFree = [], rocketFree = [];

  // 初始化池
  (function initPools() {
    // 碎片
    for (let i = 0; i < FRAG_POOL_SIZE; i++) {
      const s = new PIXI.Sprite(glowTexture);
      s.anchor.set(0.5);
      s.visible = false; s.alpha = 0; s.scale.set(1);
      s.tint = 0xffffff;
      s.vx = 0; s.vy = 0; s.life = 0; s.maxLife = 0; s.size = 1; s.fadePow = 2; s.gravity = CONFIG.g; s.drag = CONFIG.drag;
      fragLayer.addChild(s);
      fragPool[i] = s; fragFree.push(s);
    }
    // 尾迹
    for (let i = 0; i < TRAIL_POOL_SIZE; i++) {
      const s = new PIXI.Sprite(glowTexture);
      s.anchor.set(0.5);
      s.visible = false; s.alpha = 0; s.scale.set(1);
      s.tint = 0xffffff;
      s.life = 0; s.maxLife = 0; s.size = 1; s.rotation = 0;
      trailLayer.addChild(s);
      trailPool[i] = s; trailFree.push(s);
    }
    // 火箭
    for (let i = 0; i < ROCKET_POOL_SIZE; i++) {
      const s = new PIXI.Sprite(glowTexture);
      s.anchor.set(0.5);
      s.visible = false; s.alpha = 0; s.scale.set(1);
      s.tint = 0xffffff;
      // 运动学
      s.x = 0; s.y = 0; s.vx = 0; s.vy = 0; s.life = 0; s.maxLife = 0; s.targetY = 0; s.trailAcc = 0; s.trailRate = CONFIG.trailSpawnRate; s.trailLifeMin = CONFIG.trailLife[0]; s.trailLifeMax = CONFIG.trailLife[1];
      rocketLayer.addChild(s);
      rocketPool[i] = s; rocketFree.push(s);
    }
  })();

  // 事件：页面可见性
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { try { app.ticker.stop(); } catch (_) {} }
    else { try { app.ticker.start(); } catch (_) {} }
  });

  // 窗口调整
  window.addEventListener('resize', () => {
    state.width = app.screen.width;
    state.height = app.screen.height;
    resizeNoise(noiseCanvas);
  });

  // --------------------------- 主循环 -----------------------------------
  app.ticker.add(() => {
    const dt = app.ticker.deltaMS / 1000;
    state.time += dt;

    updateRockets(dt);
    updateFragments(dt);
    updateTrails(dt);
  });

  // --------------------------- 交互 -------------------------------------
  window.addEventListener('pointerdown', (e) => {
    const now = performance.now();
    if (now - state.lastPointerTime < CONFIG.interactiveThrottleMs) return;
    state.lastPointerTime = now;

    const x = e.clientX;
    const y = clamp(e.clientY + randRange(-window.innerHeight * 0.06, window.innerHeight * 0.06), window.innerHeight * 0.18, window.innerHeight * 0.6);
    spawnInteractiveRocket(x, y);
  }, { passive: true });

  // 可选：接入页面二事件（若存在同页集成）
  document.addEventListener('toFireworks', () => {
    // 可在收到事件时插入一次密集段
    denseBurstNow();
  });

  // --------------------------- 调度 -------------------------------------
  scheduleNextAutoRocket();

  // 若从页面二携带参数进入，立即触发一段密集烟花以增强关联感
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get('fireworks') === '1') {
      gsap.delayedCall(0.05, denseBurstNow);
    }
  } catch (_) { /* 忽略 URL 解析错误 */ }

  function scheduleNextAutoRocket() {
    const delay = randRange(CONFIG.baseInterval[0], CONFIG.baseInterval[1]);
    gsap.delayedCall(delay, () => {
      if (countActiveRockets() < MAX_CONCURRENT) spawnAutoRocket();
      if (Math.random() < CONFIG.denseChance) scheduleDenseBurst();
      scheduleNextAutoRocket();
    });
  }

  function scheduleDenseBurst() {
    const n = Math.floor(randRange(CONFIG.denseBurst[0], CONFIG.denseBurst[1] + 1));
    for (let i = 0; i < n; i++) {
      const off = randRange(0.12, 0.25) * i;
      gsap.delayedCall(off, () => { if (countActiveRockets() < MAX_CONCURRENT) spawnAutoRocket(); });
    }
  }

  function denseBurstNow() {
    const n = Math.floor(randRange(2, 4));
    for (let i = 0; i < n; i++) {
      const off = randRange(0.05, 0.18) * i;
      gsap.delayedCall(off, () => { if (countActiveRockets() < MAX_CONCURRENT) spawnAutoRocket(); });
    }
  }

  // --------------------------- 火箭 -------------------------------------
  function spawnAutoRocket() {
    const x = randRange(state.width * 0.18, state.width * 0.82);
    const targetY = state.height * randRange(CONFIG.rocketMinApex, CONFIG.rocketMaxApex);
    spawnRocket(x, targetY, /*fixedX=*/true, /*opts=*/{});
  }

  function spawnInteractiveRocket(x, targetY) {
    // 交互火箭：更快上升 + 横向蜿蜒 + 更浓的拖尾
    const pal = pickPalette();
    const col = pickColorFrom(pal);
    spawnRocket(x, targetY, /*fixedX=*/true, {
      isInteractive: true,
      speedBoost: 1.25,
      wiggleAmp: randRange(28, 52),
      wiggleFreq: randRange(6.0, 9.5),
      wiggleDecay: randRange(0.35, 0.55),
      wigglePhase: randRange(0, Math.PI * 2),
      trailRateMul: 1.8,
      trailColor: col,
      trailSizeMin: 0.9,
      trailSizeMax: 1.6,
    });
  }

  function spawnRocket(xTarget, yTarget, fixedX, opts) {
    opts = opts || {};
    const r = rocketFree.pop(); if (!r) return;
    // 起点：底部
    const startX = fixedX ? xTarget : clamp(randRange(xTarget - 60, xTarget + 60), 20, state.width - 20);
    r.x = startX; r.y = state.height + 4; // 稍微超出
    r.alpha = 1; r.visible = true;
    r.tint = 0xffffff;
    // 缩小火箭光斑体积
    try { r.scale.set(CONFIG.rocketSpriteScale || 1.0); } catch(_) {}

    // 计算初速度（近似无阻情况下到达顶点），再按阻尼略提高
    const up = Math.max(16, (r.y - yTarget)); // 需上升的像素高度
    const gR = CONFIG.g * (CONFIG.rocketGravityScale || 1.0);
    const kR = CONFIG.drag * (CONFIG.rocketDragScale || 1.0);
    let vy0 = -Math.sqrt(Math.max(0, 2 * gR * up));
    vy0 *= (1 + randRange(-CONFIG.rocketSpeedJitter, CONFIG.rocketSpeedJitter));
    vy0 *= (1 + kR * 1.8); // 抵消阻尼的修正
    if (opts.speedBoost && opts.speedBoost > 0) vy0 *= opts.speedBoost;

    // 顶点时间（无阻近似）
    const tApex = Math.max(0.1, -vy0 / gR);
    const dx = (xTarget - startX);
    const vx0 = dx / tApex;

    r.vx = vx0; r.vy = vy0;
    r.targetY = yTarget;
    r.maxLife = Math.max(0.3, tApex * 1.1);
    r.life = r.maxLife;
    r.trailAcc = 0;
    // 交互参数
    r.isInteractive = !!opts.isInteractive;
    r.time = 0; r.wiggleLast = 0;
    r.wiggleAmp = opts.wiggleAmp || 0;
    r.wiggleFreq = opts.wiggleFreq || 0;
    r.wigglePhase = opts.wigglePhase || 0;
    r.wiggleDecay = opts.wiggleDecay || 0;
    r.trailColor = opts.trailColor || 0xffffff;
    r.trailRate = (opts.trailRateMul ? (CONFIG.trailSpawnRate * opts.trailRateMul) : CONFIG.trailSpawnRate);
    r.trailSizeMin = opts.trailSizeMin || 0.7;
    r.trailSizeMax = opts.trailSizeMax || 1.2;

    state.rockets.push(r);
    return r;
  }

  function updateRockets(dt) {
    const gR = CONFIG.g * (CONFIG.rocketGravityScale || 1.0);
    const kR = CONFIG.drag * (CONFIG.rocketDragScale || 1.0);
    for (let i = state.rockets.length - 1; i >= 0; i--) {
      const r = state.rockets[i];
      r.time = (r.time || 0) + dt;
      // 速度阻尼（简单线性）
      r.vx *= (1 - kR * dt);
      r.vy += gR * dt; // 重力向下（y 正）
      r.vy *= (1 - kR * dt);
      r.x += r.vx * dt;
      r.y += r.vy * dt;

      // 蜿蜒：仅交互火箭，横向正弦扰动（带指数衰减）
      if (r.isInteractive && r.wiggleAmp > 0 && r.wiggleFreq > 0) {
        const amp = r.wiggleAmp * Math.exp(-r.wiggleDecay * r.time);
        const w = amp * Math.sin(r.wiggleFreq * r.time + r.wigglePhase);
        const delta = w - (r.wiggleLast || 0);
        r.x += delta;
        r.wiggleLast = w;
      }

      // 尾迹生成
      r.trailAcc += r.trailRate * dt;
      while (r.trailAcc >= 1) {
        r.trailAcc -= 1;
        spawnRocketTrail(r);
      }

      // 到达顶点（vy>0 即开始下落）或达到目标高度即触发绽放
      const reached = (r.vy > 0) || (r.y <= r.targetY + 2);
      r.life -= dt;
      if (reached || r.life <= 0) {
        boom(r.x, r.y);
        // 回收
        r.visible = false; r.alpha = 0; rocketFree.push(r);
        state.rockets.splice(i, 1);
      }
    }
  }

  // --------------------------- 绽放 ------------------------------------
  function boom(x, y) {
    const shape = CONFIG.shapes[Math.floor(Math.random() * CONFIG.shapes.length)];
    const palette = pickPalette();
    const baseCount = Math.round(randRange(CONFIG.fragCount[0], CONFIG.fragCount[1]) * perfScale);
    const count = clamp(Math.floor(baseCount), 60, 320);
    const life = randRange(CONFIG.fragLife[0], CONFIG.fragLife[1]);

    if (shape === 'ring') {
      spawnRing(x, y, count, life, palette);
    } else if (shape === 'chrys') {
      spawnChrysanthemum(x, y, count, life, palette);
    } else if (shape === 'willow') {
      spawnWillow(x, y, count, life * 1.15, palette);
    } else if (shape === 'palm') {
      spawnPalm(x, y, Math.floor(count * 0.7), life * 1.05, palette);
    } else if (shape === 'crossette') {
      spawnCrossette(x, y, Math.floor(count * 0.55), life, palette);
    } else if (shape === 'saturn') {
      spawnSaturn(x, y, Math.floor(count * 0.7), life, palette);
    } else {
      spawnPeony(x, y, count, life, palette);
    }

    // 二次爆（概率）
    const p = randRange(CONFIG.secondBurstProb[0], CONFIG.secondBurstProb[1]);
    if (Math.random() < p) {
      const delay = randRange(0.28, 0.6);
      gsap.delayedCall(delay, () => {
        const subCount = Math.round(randRange(CONFIG.secondFragCount[0], CONFIG.secondFragCount[1]) * perfScale);
        spawnPeony(x + randRange(-8, 8), y + randRange(-8, 8), subCount, life * 0.8, palette);
      });
    }
  }

  function spawnPeony(x, y, count, life, palette) {
    for (let i = 0; i < count; i++) {
      const s = takeFrag(); if (!s) break;
      const ang = Math.random() * Math.PI * 2;
      const spd = randRange(CONFIG.fragSpeed[0], CONFIG.fragSpeed[1]);
      const vx = Math.cos(ang) * spd;
      const vy = Math.sin(ang) * spd;
      armFrag(s, x, y, vx, vy, life, pickColorFrom(palette));
    }
  }

  function spawnChrysanthemum(x, y, count, life, palette) {
    for (let i = 0; i < count; i++) {
      const s = takeFrag(); if (!s) break;
      // 刺状：角度分段集中 + 轻微噪声
      const petals = 20;
      const seg = (i % petals) / petals * Math.PI * 2;
      const jitter = randRange(-0.10, 0.10);
      const ang = seg + jitter;
      const spd = randRange(CONFIG.fragSpeed[0] * 0.95, CONFIG.fragSpeed[1] * 1.05);
      const vx = Math.cos(ang) * spd;
      const vy = Math.sin(ang) * spd;
      armFrag(s, x, y, vx, vy, life, pickColorFrom(palette), { fadePow: 1.8, sparkRate: 14 });
      // 少量在起点加一个短寿命拖尾片，增强刺感
      if (Math.random() < 0.12) armTrail(x, y, randRange(0.10, 0.20), 0.9, pickColorFrom(palette));
    }
  }

  function spawnRing(x, y, count, life, palette) {
    // 空心环：将角度均匀分布，速度半径较集中
    for (let i = 0; i < count; i++) {
      const s = takeFrag(); if (!s) break;
      const t = i / count;
      const ang = t * Math.PI * 2 + randRange(-0.015, 0.015);
      const spd = randRange(CONFIG.fragSpeed[0] * 0.8, CONFIG.fragSpeed[1] * 0.9);
      const vx = Math.cos(ang) * spd;
      const vy = Math.sin(ang) * spd;
      armFrag(s, x, y, vx, vy, life, pickColorFrom(palette), { fadePow: 2.2 });
    }
  }

  // 柳式烟花：更长寿、速度略低、持续闪烁与拖尾
  function spawnWillow(x, y, count, life, palette) {
    for (let i = 0; i < count; i++) {
      const s = takeFrag(); if (!s) break;
      const ang = Math.random() * Math.PI * 2;
      const spd = randRange(CONFIG.fragSpeed[0] * 0.6, CONFIG.fragSpeed[1] * 0.85);
      const vx = Math.cos(ang) * spd;
      const vy = Math.sin(ang) * spd;
      armFrag(s, x, y, vx, vy, life * randRange(1.0, 1.2), pickColorFrom(palette), { fadePow: 1.6, sparkRate: 18 });
    }
  }

  // 棕榈式：少量粗壮花瓣，亮度高，彗尾更强
  function spawnPalm(x, y, count, life, palette) {
    const petals = Math.max(8, Math.round(count / 10));
    for (let i = 0; i < petals; i++) {
      const s = takeFrag(); if (!s) break;
      const ang = (i / petals) * Math.PI * 2 + randRange(-0.04, 0.04);
      const spd = randRange(CONFIG.fragSpeed[1] * 0.95, CONFIG.fragSpeed[1] * 1.15);
      const vx = Math.cos(ang) * spd;
      const vy = Math.sin(ang) * spd;
      armFrag(s, x, y, vx, vy, life * randRange(0.95, 1.1), pickColorFrom(palette), { size: randRange(2.2, 3.2), sparkRate: 26, fadePow: 1.9 });
      if (Math.random() < 0.8) armTrail(x, y, randRange(0.12, 0.22), 0.95, pickColorFrom(palette), randRange(1.2, 1.8));
    }
  }

  // 十字分裂（Crossette）：中途四向分裂
  function spawnCrossette(x, y, count, life, palette) {
    for (let i = 0; i < count; i++) {
      const s = takeFrag(); if (!s) break;
      const ang = Math.random() * Math.PI * 2;
      const spd = randRange(CONFIG.fragSpeed[0] * 0.9, CONFIG.fragSpeed[1] * 1.0);
      const vx = Math.cos(ang) * spd;
      const vy = Math.sin(ang) * spd;
      armFrag(s, x, y, vx, vy, life, pickColorFrom(palette), { splitAt: 0.55, splitCount: 4, splitSpeed: randRange(200, 260), fadePow: 2.0 });
    }
  }

  // 土星：主环 + 核心
  function spawnSaturn(x, y, count, life, palette) {
    // 主环
    spawnRing(x, y, Math.floor(count * 0.7), life, palette);
    // 内核
    const core = Math.max(16, Math.floor(count * 0.18));
    for (let i = 0; i < core; i++) {
      const s = takeFrag(); if (!s) break;
      const ang = Math.random() * Math.PI * 2;
      const spd = randRange(CONFIG.fragSpeed[0] * 0.25, CONFIG.fragSpeed[0] * 0.45);
      const vx = Math.cos(ang) * spd;
      const vy = Math.sin(ang) * spd;
      armFrag(s, x, y, vx, vy, life * 0.85, pickColorFrom(palette), { fadePow: 1.6, size: randRange(1.6, 2.2) });
    }
  }

  function armFrag(s, x, y, vx, vy, life, color, opts) {
    s.x = x; s.y = y;
    s.vx = vx; s.vy = vy;
    s.maxLife = life; s.life = life;
    {
      const range = (CONFIG.fragSize && CONFIG.fragSize.length === 2) ? CONFIG.fragSize : [1.2, 2.4];
      s.size = (opts && opts.size) ? opts.size : randRange(range[0], range[1]);
    }
    s.alpha = 1; s.visible = true; s.tint = color;
    s.scale.set(s.size / (glowTexture.width || 32));
    // 可选效果
    s.fadePow = (opts && opts.fadePow) ? opts.fadePow : 2;
    s.gravity = (opts && opts.gravity) ? opts.gravity : CONFIG.g;
    s.drag = (opts && opts.drag) ? opts.drag : CONFIG.drag;
    s.sparkRate = (opts && opts.sparkRate) ? opts.sparkRate : 0; // 次生小拖尾（个/秒）
    s.sparkAcc = 0;
    s.strobe = (opts && opts.strobe) ? opts.strobe : 0; // 频闪强度（0 关闭）
    s.splitAt = (opts && opts.splitAt) || 0; s.didSplit = false;
    s.splitCount = (opts && opts.splitCount) || 0; s.splitSpeed = (opts && opts.splitSpeed) || 0;
  }

  function updateFragments(dt) {
    const g = CONFIG.g, k = CONFIG.drag;
    for (let i = 0; i < fragPool.length; i++) {
      const s = fragPool[i];
      if (!s.visible || s.life <= 0) continue;

      // 运动
      const drag = (s.drag != null ? s.drag : k);
      const grav = (s.gravity != null ? s.gravity : g);
      s.vx *= (1 - drag * dt);
      s.vy += grav * dt; // 向下
      s.vy *= (1 - drag * dt);
      s.x += s.vx * dt;
      s.y += s.vy * dt;

      // 衰减（指数/二次近似）
      s.life -= dt;
      const kf = clamp01(s.life / s.maxLife);
      const pow = (s.fadePow != null ? s.fadePow : 2);
      let fade = Math.pow(kf, pow);
      // 频闪（可选）
      if (s.strobe && s.strobe > 0) {
        const t = (s.maxLife - s.life);
        const pulse = (Math.sin(t * (6 + s.strobe * 8)) > 0) ? 1.0 : 0.4;
        fade *= pulse;
      }
      s.alpha = fade;

      // 轻微拖尾：在寿命初段生成短尾
      if (kf > 0.6 && Math.random() < 0.06) {
        armTrail(s.x, s.y, randRange(0.08, 0.16), 0.8, s.tint, s.size * 0.9);
      }
      // 额外闪烁/流星砂（按速率）
      if (s.sparkRate && s.sparkRate > 0) {
        s.sparkAcc += s.sparkRate * dt;
        while (s.sparkAcc >= 1) {
          s.sparkAcc -= 1;
          armTrail(s.x, s.y, randRange(0.06, 0.12), 0.9, s.tint, Math.max(0.8, s.size * 0.7));
        }
      }

      // 分裂
      if (!s.didSplit && s.splitAt > 0 && s.life <= s.maxLife * s.splitAt) {
        s.didSplit = true;
        const baseAng = Math.atan2(s.vy, s.vx);
        const childLife = Math.max(0.4, s.maxLife * 0.5);
        for (let k2 = 0; k2 < s.splitCount; k2++) {
          const child = takeFrag(); if (!child) break;
          const ang = baseAng + (Math.PI / 2) * k2;
          const sp = s.splitSpeed || 220;
          const vx = Math.cos(ang) * sp;
          const vy = Math.sin(ang) * sp;
          armFrag(child, s.x, s.y, vx, vy, childLife, s.tint, { fadePow: 2.0, sparkRate: 10 });
        }
      }

      if (s.life <= 0) { s.visible = false; s.alpha = 0; fragFree.push(s); }
    }
  }

  // --------------------------- 尾迹 -------------------------------------
  function spawnTrail(x, y, life) { armTrail(x, y, life, (CONFIG.rocketTrailAlpha || 0.85), 0xffffff, randRange(0.7, 1.2), 0, 1.6, 0.9); }
  function spawnRocketTrail(r) {
    const life = randRange(r.trailLifeMin, r.trailLifeMax) * (r.isInteractive ? 1.1 : 1.0);
    const alpha = (CONFIG.rocketTrailAlpha || 0.85) * (r.isInteractive ? 0.95 : 1.0);
    const size = randRange(r.trailSizeMin || 0.7, r.trailSizeMax || 1.2);
    const ang = Math.atan2(r.vy, r.vx);
    const speed = Math.hypot(r.vx, r.vy);
    const elong = 1.4 + 0.9 * clamp01(speed / 600);
    const thin = 0.8;
    const baseCol = r.trailColor || 0xffffff;
    const mainCol = r.isInteractive ? lightenColor(baseCol, 0.12) : baseCol;
    // 主脊
    armTrail(r.x, r.y, life, alpha, mainCol, size, ang, elong, thin);
    if (r.isInteractive) {
      // 侧向砂光（两侧稍短、略亮）
      const sideLife = life * randRange(0.6, 0.85);
      const sideAlpha = alpha * 0.8;
      const jitter = randRange(-0.18, 0.18);
      const leftAng = ang + Math.PI * 0.5 + jitter;
      const rightAng = ang - Math.PI * 0.5 + jitter;
      const sideSize = size * 0.85;
      const sideCol = lightenColor(baseCol, 0.22);
      armTrail(r.x, r.y, sideLife, sideAlpha, sideCol, sideSize, leftAng, 1.2, 0.7);
      armTrail(r.x, r.y, sideLife, sideAlpha, sideCol, sideSize, rightAng, 1.2, 0.7);
    }
  }
  function armTrail(x, y, life, alpha, color = 0xffffff, size = 1.2, rotation = 0, stretchX = 1.6, stretchY = 0.9) {
    const t = trailFree.pop(); if (!t) return;
    t.x = x; t.y = y; t.visible = true; t.alpha = alpha; t.maxLife = life; t.life = life; t.tint = color;
    const scale = size / (glowTexture.width || 32);
    t.scale.set(scale * stretchX, scale * stretchY); // 按速度方向拉长
    t.rotation = rotation || 0;
  }

  function updateTrails(dt) {
    for (let i = 0; i < trailPool.length; i++) {
      const t = trailPool[i];
      if (!t.visible || t.life <= 0) continue;
      t.life -= dt;
      const kf = clamp01(t.life / t.maxLife);
      t.alpha = kf * kf;
      if (t.life <= 0) { t.visible = false; t.alpha = 0; trailFree.push(t); }
    }
  }

  // --------------------------- 工具 -------------------------------------
  function takeFrag() { const s = fragFree.pop(); return s || null; }
  function countActiveRockets() { return state.rockets.length; }

  function createGlowTexture() {
    const size = 32;
    const c = document.createElement('canvas'); c.width = size; c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size/2, size/2, 0, size/2, size/2, size/2);
    g.addColorStop(0.00, 'rgba(255,255,255,1)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.40)');
    g.addColorStop(1.00, 'rgba(255,255,255,0.00)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
    const tex = PIXI.Texture.from(c);
    if (tex.baseTexture) tex.baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR;
    return tex;
  }

  function createNoiseLayer() {
    const c = document.createElement('canvas');
    c.id = 'noiseLayer';
    resizeNoise(c);
    return c;
  }

  function resizeNoise(c) {
    const w = Math.max(1, Math.floor(window.innerWidth / 2));
    const h = Math.max(1, Math.floor(window.innerHeight / 2));
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = v; img.data[i+1] = v; img.data[i+2] = v; img.data[i+3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function randRange(a, b) { return a + Math.random() * (b - a); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function lightenColor(col, amt) {
    const r = (col >> 16) & 0xff, g = (col >> 8) & 0xff, b = col & 0xff;
    const f = (c) => clamp(Math.round(c + (255 - c) * amt), 0, 255);
    return (f(r) << 16) | (f(g) << 8) | f(b);
  }
  function pickPalette() {
    const pals = (CONFIG.colorPalettes && CONFIG.colorPalettes.length) ? CONFIG.colorPalettes : [CONFIG.colors];
    return pals[Math.floor(Math.random() * pals.length)];
  }
  function pickColorFrom(pal) { return pal[Math.floor(Math.random() * pal.length)]; }
  function pickColor() { return pickColorFrom(CONFIG.colors); }
})();
