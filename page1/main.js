'use strict';

  // 页面一｜星空建立与旋转（仅页面一，不开启页面二）
  (function () {
    // ----------------------------- 配置 ---------------------------------
    const CONFIG = {
      totalMax: 4800, // 粒子总量上限（按设备降级）——更疏
      layerRatio: { far: 0.55, mid: 0.30, near: 0.15 },

      size: { far: [1.0, 1.6], mid: [1.5, 2.4], near: [2.2, 3.2] }, // px（逻辑像素）——更亮（更大）
      alpha: { far: [0.35, 0.60], mid: [0.45, 0.70], near: [0.60, 0.95] }, // 更亮（更高透明度）

      // 旋转角速度（rad/s）
      omega: { far: 0.012, mid: 0.018, near: 0.026 },

      rampDuration: 3.0, // 渐入时长（数量/亮度/半径）
      rotateEaseDuration: 1.2, // 旋转缓入时长

      breatheAmplitude: 0.05, // 亮度呼吸振幅 ±5%
      breathePeriod: 7.0, // s

      jitterPickRatio: 0.01, // 每帧挑选 1% 粒子做亚像素抖动
      jitterMax: 0.3, // px
      jitterLife: 0.12, // s

      radiusStart: 0.55, // 半径因子：55% -> 110%
      radiusEnd: 1.10,

      // 转场外抛
      throwDurationMin: 0.28, // s
      throwDurationMax: 0.42, // s
      throwDistanceBase: 110, // px 基础外抛距离

      // 交互
      swipeThreshold: 32, // 上划阈值（物理像素）
      tapDebounceMs: 200,
    };

  // --------------------------- 设备/渲染 --------------------------------
  const dpr = window.devicePixelRatio || 1;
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

  // 静态 2% 噪点覆盖层，降低渐变条带感
  const noiseCanvas = createNoiseLayer();
  document.body.appendChild(noiseCanvas);

  // 舞台容器
  const starField = new PIXI.Container();
  app.stage.addChild(starField);

  // 三层容器（高效批量渲染）
  const farLayer = new PIXI.ParticleContainer(10000, { scale: true, position: true, rotation: false, uvs: false, alpha: true, tint: true });
  const midLayer = new PIXI.ParticleContainer(10000, { scale: true, position: true, rotation: false, uvs: false, alpha: true, tint: true });
  const nearLayer = new PIXI.ParticleContainer(10000, { scale: true, position: true, rotation: false, uvs: false, alpha: true, tint: true });
  starField.addChild(farLayer, midLayer, nearLayer);
  // 更亮：启用叠加混合
  farLayer.blendMode = PIXI.BLEND_MODES.ADD;
  midLayer.blendMode = PIXI.BLEND_MODES.ADD;
  nearLayer.blendMode = PIXI.BLEND_MODES.ADD;

  // ----------------------------- 状态 -----------------------------------
  const state = {
    width: app.screen.width,
    height: app.screen.height,
    cx: app.screen.width / 2,
    cy: app.screen.height / 2,
    // 使用屏幕半对角线，确保覆盖到四角
    sceneRadius: Math.hypot(app.screen.width, app.screen.height) * 0.5,

    activeRatio: 0.08, // 已激活粒子比例（从 8% 起步）
    brightnessBase: 0.30, // 全局亮度 0.3 -> 1.0
    radiusFactor: CONFIG.radiusStart, // 半径因子 0.4 -> 0.8

    breatheTime: 0,
    jitterTime: 0,

    // 分层角速度（缓入）
    wFar: 0,
    wMid: 0,
    wNear: 0,

    // 转场
    transitioning: false,
    throwStart: 0,
    throwDuration: 0,
    throwT: 0,
  };

  // 统计目标数量
  const totalTarget = Math.round(CONFIG.totalMax * perfScale);
  const farTarget = Math.round(totalTarget * CONFIG.layerRatio.far);
  const midTarget = Math.round(totalTarget * CONFIG.layerRatio.mid);
  const nearTarget = Math.round(totalTarget * CONFIG.layerRatio.near);

  // 贴图与调色
  const starTexture = createStarTexture();
  const COLORS = [0xFFFFFF, 0xA6C8FF, 0xFFD6A6];
  const COLOR_WEIGHTS = [0.92, 0.06, 0.02]; // 更偏白，更亮

  // 构建星粒
  const starsFar = buildLayerStars('far', farLayer, farTarget, CONFIG.size.far, CONFIG.alpha.far);
  const starsMid = buildLayerStars('mid', midLayer, midTarget, CONFIG.size.mid, CONFIG.alpha.mid);
  const starsNear = buildLayerStars('near', nearLayer, nearTarget, CONFIG.size.near, CONFIG.alpha.near);

  // 激活顺序（随机）与计数缓存
  const activationOrderFar = shuffledIndices(starsFar.length);
  const activationOrderMid = shuffledIndices(starsMid.length);
  const activationOrderNear = shuffledIndices(starsNear.length);
  const activationState = { far: -1, mid: -1, near: -1 };

  // 旋转缓入：到达稳定后 0.6s 显示引导 UI
  gsap.to(state, {
    duration: CONFIG.rotateEaseDuration,
    ease: 'power2.inOut',
    wFar: CONFIG.omega.far,
    wMid: CONFIG.omega.mid,
    wNear: CONFIG.omega.near,
    onComplete: () => gsap.delayedCall(0.6, showGuide),
  });

  // 渐入：数量、亮度、半径
  gsap.to(state, { duration: CONFIG.rampDuration, ease: 'power2.out', activeRatio: 1.0 });
  gsap.to(state, { duration: CONFIG.rampDuration, ease: 'power2.out', brightnessBase: 1.0 });
  gsap.to(state, { duration: CONFIG.rampDuration, ease: 'power2.out', radiusFactor: CONFIG.radiusEnd });

  // 初始中心与 pivot
  function updateCenter() {
    state.width = app.screen.width;
    state.height = app.screen.height;
    state.cx = state.width / 2;
    state.cy = state.height / 2;
    state.sceneRadius = Math.hypot(state.width, state.height) * 0.5;

    starField.position.set(state.cx, state.cy);
    starField.pivot.set(0, 0);
  }
  updateCenter();

  // 主循环
  app.ticker.add(() => {
    const dt = app.ticker.deltaMS / 1000;

    // 时基
    state.breatheTime += dt;
    state.jitterTime += dt;

    // 中心 <1px jitter，增强生动性
    const jitterAmp = 0.6; // px
    const jx = Math.sin(state.jitterTime * 1.3) * jitterAmp;
    const jy = Math.cos(state.jitterTime * 1.7) * jitterAmp;
    starField.position.set(state.cx + jx, state.cy + jy);

    // 渐入可见星粒数量（仅当数量变化时更新）
    applyActivation('far', starsFar, activationOrderFar, activationState, state.activeRatio);
    applyActivation('mid', starsMid, activationOrderMid, activationState, state.activeRatio);
    applyActivation('near', starsNear, activationOrderNear, activationState, state.activeRatio);

    // 呼吸亮度（全局）
    const breathe = 1 + CONFIG.breatheAmplitude * Math.sin((Math.PI * 2 * state.breatheTime) / CONFIG.breathePeriod);
    const alphaMul = clamp01(state.brightnessBase * breathe);
    starField.alpha = alphaMul;

    // 旋转（非转场）
    if (!state.transitioning) {
      farLayer.rotation += state.wFar * dt;
      midLayer.rotation += state.wMid * dt;
      nearLayer.rotation += state.wNear * dt;
    }

    // 位置更新（半径因子 & 亚像素抖动）
    updateStars(starsFar, dt, state.sceneRadius, state.radiusFactor);
    updateStars(starsMid, dt, state.sceneRadius, state.radiusFactor);
    updateStars(starsNear, dt, state.sceneRadius, state.radiusFactor);

    // 转场外抛
    if (state.transitioning) {
      const t = clamp01((performance.now() - state.throwStart) / (state.throwDuration * 1000));
      state.throwT = t;
      applyThrow(starsFar, t);
      applyThrow(starsMid, t);
      applyThrow(starsNear, t);
      starField.alpha = 1 - t;
      if (t >= 1) {
        app.ticker.stop();
        document.dispatchEvent(new CustomEvent('page1:transitionend'));
      }
    }
  });

  // 窗口缩放
  window.addEventListener('resize', () => {
    updateCenter();
    // 重绘噪点层
    resizeNoise(noiseCanvas);
  });

  // --------------------------- 引导 UI ----------------------------------
  function showGuide() {
    const guide = document.getElementById('guide');
    if (!guide) return;
    gsap.to(guide, { duration: 0.6, ease: 'power2.out', opacity: 1 });
    gsap.to(guide, { duration: 1.6, y: -6, yoyo: true, repeat: -1, ease: 'sine.inOut' });
    gsap.to(guide, { duration: 1.4, opacity: 0.75, yoyo: true, repeat: -1, ease: 'sine.inOut' });
  }

  // --------------------------- 手势交互 ----------------------------------
  let downY = 0, downTime = 0, pointerId = null, armed = true;
  window.addEventListener('pointerdown', (e) => {
    if (!armed || state.transitioning) return;
    pointerId = e.pointerId;
    downY = e.clientY;
    downTime = performance.now();
  }, { passive: true });

  function tryTriggerTransition(e) {
    if (!armed || state.transitioning) return false;

    // 收集粒子数据供下一页复用（仅分发事件，不做页面二）
    const payload = collectParticlesPayload();
    document.dispatchEvent(new CustomEvent('page1:transition', { detail: payload }));

    // 进入外抛转场
    beginThrow();

    // 防抖
    armed = false;
    setTimeout(() => { armed = true; }, CONFIG.tapDebounceMs);
    // 隐藏引导
    const guide = document.getElementById('guide');
    if (guide) gsap.to(guide, { duration: 0.2, opacity: 0 });

    return true;
  }

  window.addEventListener('pointerup', (e) => {
    if (!armed || state.transitioning || e.pointerId !== pointerId) return;
    const dy = e.clientY - downY; // 上划：负值
    const dt = performance.now() - downTime;
    const isSwipeUp = dy < -CONFIG.swipeThreshold;
    const isTap = Math.abs(dy) < 10 && dt < 240;
    if (isSwipeUp || isTap) {
      tryTriggerTransition(e);
    }
  }, { passive: true });

  window.addEventListener('pointercancel', () => { pointerId = null; }, { passive: true });

  // ------------------------- 页面间串联 ----------------------------------
  document.addEventListener('page1:transition', (e) => {
    // 将粒子屏幕坐标快照存入 sessionStorage，供页面二读取
    try {
      const payload = e && e.detail ? e.detail : null;
      sessionStorage.setItem('p1_to_p2_particles', JSON.stringify(payload));
    } catch (_) { /* 忽略存储失败 */ }
  });

  document.addEventListener('page1:transitionend', () => {
    // 外抛结束后再跳转，确保视觉衔接
    try {
      if (window.parent && window.parent !== window) {
        const search = window.location.search || '';
        window.parent.postMessage({ type: 'arrebol:navigate', to: 'page2', search }, '*');
        return;
      }
    } catch (_) {}
    try {
      const next = new URL('../page2/index.html', window.location.href);
      // 继承当前查询参数（如 name 等）
      next.search = window.location.search;
      window.location.href = next.toString();
    } catch (_) {
      // 兜底
      window.location.href = "../page2/index.html";
    }
  });

  // --------------------------- 构建函数 ----------------------------------
  function buildLayerStars(layerKey, layer, count, sizeRange, alphaRange) {
    const arr = new Array(count);
    for (let i = 0; i < count; i++) {
      const s = new PIXI.Sprite(starTexture);
      s.anchor.set(0.5);

      // 大小（通过 scale 相对贴图像素尺寸）
      const sizePx = randRange(sizeRange[0], sizeRange[1]);
      const texW = starTexture.width || 32; // 兜底
      const scale = sizePx / texW;
      s.scale.set(scale);

      // 颜色与透明度
      s.tint = pickWeighted(COLORS, COLOR_WEIGHTS);
      s.baseAlpha = randRange(alphaRange[0], alphaRange[1]);
      s.alpha = s.baseAlpha;

      // 极坐标（半径使用均匀面积分布）
      const rNorm = Math.sqrt(Math.random()); // 0~1，越靠外概率越高
      const theta = Math.random() * Math.PI * 2;
      const ux = Math.cos(theta);
      const uy = Math.sin(theta);

      // 保存用于后续半径因子缩放
      s.unitX = ux;
      s.unitY = uy;
      s.rNorm = rNorm;

      // 初始位置（按照当前半径因子放置）
      const rPx = rNorm * state.sceneRadius * state.radiusFactor;
      s.x = ux * rPx;
      s.y = uy * rPx;

      // 抖动数据
      s.jx = 0; s.jy = 0; s.jitterT = 0;

      // 转场数据
      s.tx0 = 0; s.ty0 = 0; s.tdx = 0; s.tdy = 0;

      layer.addChild(s);
      arr[i] = s;
    }
    return arr;
  }

  function applyActivation(key, stars, order, cacheState, ratio) {
    const visibleCount = Math.floor(stars.length * clamp01(ratio));
    if (cacheState[key] === visibleCount) return;
    cacheState[key] = visibleCount;
    for (let i = 0; i < stars.length; i++) {
      const idx = order[i];
      const star = stars[idx];
      star.visible = (i < visibleCount);
    }
  }

  function updateStars(stars, dt, sceneRadius, radiusFactor) {
    const rf = radiusFactor;
    const jitterPick = CONFIG.jitterPickRatio;
    const jitterLife = CONFIG.jitterLife;

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      if (!s.visible) continue;

      // 半径因子缩放后的基础位置
      const rPx = s.rNorm * sceneRadius * rf;
      let x = s.unitX * rPx;
      let y = s.unitY * rPx;

      // 抖动触发（若不在抖动中）
      if (s.jitterT <= 0 && Math.random() < jitterPick) {
        s.jx = randRange(-CONFIG.jitterMax, CONFIG.jitterMax);
        s.jy = randRange(-CONFIG.jitterMax, CONFIG.jitterMax);
        s.jitterT = jitterLife;
      }

      // 抖动衰减（easeOutQuad）
      if (s.jitterT > 0) {
        const k = s.jitterT / jitterLife; // 1 -> 0
        const ease = k * (2 - k); // easeOutQuad 近似（更省）
        x += s.jx * ease;
        y += s.jy * ease;
        s.jitterT -= dt;
        if (s.jitterT < 0) s.jitterT = 0;
      }

      s.x = x; s.y = y;
      s.alpha = s.baseAlpha; // 局部透明度（全局亮度通过 starField.alpha）
    }
  }

  function beginThrow() {
    if (state.transitioning) return;
    state.transitioning = true;
    state.throwStart = performance.now();
    state.throwDuration = randRange(CONFIG.throwDurationMin, CONFIG.throwDurationMax);

    // 记录转场起点与方向
    prepThrow(starsFar);
    prepThrow(starsMid);
    prepThrow(starsNear);
  }

  function prepThrow(stars) {
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      if (!s.visible) continue;
      s.tx0 = s.x; s.ty0 = s.y;
      const len = Math.hypot(s.x, s.y) || 1;
      const nx = s.x / len, ny = s.y / len; // 从中心向外
      const dist = CONFIG.throwDistanceBase * (0.8 + Math.random() * 0.6); // 0.8~1.4 倍
      s.tdx = nx * dist;
      s.tdy = ny * dist;
    }
  }

  function applyThrow(stars, t) {
    const e = easeOutCubic(t);
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      if (!s.visible) continue;
      s.x = s.tx0 + s.tdx * e;
      s.y = s.ty0 + s.tdy * e;
    }
  }

  function collectParticlesPayload() {
    // 将当前可见粒子导出：屏幕坐标、速度（px/s）、颜色与不透明度
    const packs = [];

    // 工具：收集一层
    function collectLayer(layer, stars, omega) {
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        if (!s.visible) continue;
        // 屏幕坐标
        const p = layer.toGlobal(s.position);
        // 由层旋转角速度推导的切向速度（局部 -> 屏幕同向）
        const vxLocal = -omega * s.y; // -w*y
        const vyLocal =  omega * s.x; //  w*x
        // 近似转为屏幕坐标（层的旋转等已包含在 s.position 与 layer.rotation 中，方向一致）
        const v = new PIXI.Point(vxLocal, vyLocal);
        const vWorld = layer.toGlobal(new PIXI.Point(s.x + v.x, s.y + v.y));
        const vx = vWorld.x - p.x;
        const vy = vWorld.y - p.y;

        packs.push({ x: p.x, y: p.y, vx, vy, color: s.tint, alpha: s.alpha });
      }
    }

    collectLayer(farLayer, starsFar, state.wFar);
    collectLayer(midLayer, starsMid, state.wMid);
    collectLayer(nearLayer, starsNear, state.wNear);

    return { particles: packs, dpr: dpr, timestamp: Date.now() };
  }

  // --------------------------- 工具函数 ----------------------------------
  function createStarTexture() {
    const size = 32; // 基础贴图尺寸
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(size/2, size/2, 0, size/2, size/2, size/2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return PIXI.Texture.from(canvas);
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
    // 拉伸到全屏的 CSS 由样式表负责（#noiseLayer）
  }

  function randRange(a, b) { return a + Math.random() * (b - a); }
  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function shuffledIndices(n) {
    const arr = new Array(n);
    for (let i = 0; i < n; i++) arr[i] = i;
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function pickWeighted(items, weights) {
    const sum = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * sum;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
})();
