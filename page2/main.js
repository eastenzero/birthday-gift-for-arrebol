'use strict';

// 页面二｜粒子字样与流星（独立可运行，不触发页面三，只在结束时派发事件）
(function () {
  // ----------------------------- 配置 ---------------------------------
  const CONFIG = {
    // 文字粒子
    sampleStepPx: 3, // 采样步长（物理像素），将按机型自动调整
    alphaThreshold: 200, // 取样阈值（0~255）——略提高以减薄边缘
    targetPerWordMin: 1200,
    targetPerWordMax: 2000,

    // 粒子外观
    particleSize: [1.8, 2.8], // px（逻辑像素）
    particleAlpha: [0.85, 1.0],
    particleColors: [0xFFFFFF], // 文字以白为主，必要时可轻微偏蓝/金

    // 阶段时长（秒）
    enterDur: [0.8, 1.4], // 入场（每粒子个体随机）
    holdDur: [0.8, 1.2], // 稳态停留
    holdDurLast: [1.6, 2.2], // 最后一个词组停留更久
    scatterDur: 0.42, // 散场衰减时长

    // 停留时长按字数调整（更符合阅读节奏）
    holdTuning: {
      normal: { base: 0.9, perChar: 0.07, min: 0.9, max: 2.2 },
      last:   { base: 1.6, perChar: 0.07, min: 1.6, max: 3.0 },
    },

    // 入场过冲与回弹（back.out）
    enterOvershoot: [1.6, 2.2], // back.out 的 s 系数（1.7 附近）；越大过冲越明显

    // 稳态微动
    breatheAmplitude: 0.02, // 容器呼吸缩放 ±2%
    breathePeriod: 2.8, // s
    driftPickRatio: 0.005, // 每帧挑选极小比例粒子做 1~2px 慢速滑动
    driftMax: 2.0, // px
    driftLife: 0.9, // s

    // 散场：速度与角度扰动
    scatterSpeed: [240, 360], // px/s
    scatterAngleJitterDeg: [15, 25], // 度

    // 流星
    meteorInterval: [2.0, 4.0], // s/颗，更密集
    meteorTail: [120, 220], // px（中景基准，分层会调整）
    meteorSpeed: [640, 980], // px/s（中景基准）
    meteorAlpha: [0.85, 1.0], // 兜底，不分层时使用
    // 分层（景深）——移除滤镜，靠速度/尾迹/厚薄和亮度体现层次
    meteorLayers: {
      far: { speed: 0.85, alpha: [0.55, 0.80], tail: [90, 160],  scaleY: 0.8,  weight: 0.25 },
      mid: { speed: 1.00, alpha: [0.80, 0.95], tail: [120, 220], scaleY: 1.0,  weight: 0.50 },
      near:{ speed: 1.20, alpha: [0.90, 1.00], tail: [160, 300], scaleY: 1.2,  weight: 0.25 },
    },
    meteorDimText: 0.92, // 流星期间文字亮度降低到 92%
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

  // 贴图缓存（需在 buildBackground 之前声明，避免 TDZ）
  let starTexture = null;

  // --------------------------- 功能开关（回退用） -------------------------
  // 将以下开关设为 false 以回退到“仅背景+流星+前景文字”的原始效果
  const FEATURES = {
    MARQUEE: true,
    // 关闭软遮罩与 DOF，去除主体文字的“阴影/暗压”观感
    OCCLUDER: false,
    DOF: false,
    HALO: false,
  };
  
  // 调试：显示动态避让孔洞（矩形），提交前保持 false
  const DEBUG_HOLE = false;

  // --------------------------- 背景构建与更新 ----------------------------
  function buildBackground() {
    // 清空
    try {
      while (bgNebula.children.length) { const c = bgNebula.removeChildAt(0); c.destroy && c.destroy({ texture: false, baseTexture: false }); }
      while (bgStars.children.length)  { const c = bgStars.removeChildAt(0);  c.destroy && c.destroy({ texture: false, baseTexture: false }); }
    } catch (_) {}
    state.bgNebulaArr = []; state.bgStarsArr = [];

    // 纹理准备
    starTexture = starTexture || createStarTexture();
    const nebulaTex = createNebulaTexture();

    // 星云（2~3 片）
    const nebulaCount = Math.round(randRange(2, 3));
    const NEBULA_COLORS = [0x5aa0ff, 0x7cc8ff, 0x9ee7ff, 0xbad4ff];
    for (let i = 0; i < nebulaCount; i++) {
      const s = new PIXI.Sprite(nebulaTex);
      s.anchor.set(0.5);
      s.blendMode = PIXI.BLEND_MODES.ADD;
      s.tint = NEBULA_COLORS[Math.floor(Math.random() * NEBULA_COLORS.length)];
      const targetW = randRange(state.width * 0.5, state.width * 1.2);
      const scaleX = targetW / (nebulaTex.width || 256);
      const scaleY = scaleX * randRange(0.6, 1.1);
      s.scale.set(scaleX, scaleY);
      const px = randRange(state.width * 0.15, state.width * 0.85);
      const py = randRange(state.height * 0.15, state.height * 0.65);
      s.position.set(px, py);
      s.alpha = randRange(0.05, 0.12);
      bgNebula.addChild(s);

      state.bgNebulaArr.push({
        spr: s,
        baseX: px, baseY: py,
        driftX: randRange(10, 26), driftY: randRange(8, 18),
        baseAlpha: s.alpha, alphaAmp: randRange(0.02, 0.05),
        speed: randRange(0.05, 0.18), phase: Math.random() * Math.PI * 2,
      });
    }

    // 背景星点（随性能 300~900）
    const starMin = 300, starMax = 900;
    const starCount = Math.round(Math.max(starMin, Math.min(starMax, 600 * perfScale)));
    const STAR_COLORS = [0xffffff, 0xa6c8ff, 0xffd6a6];
    const STAR_WEIGHTS = [0.86, 0.10, 0.04];
    for (let i = 0; i < starCount; i++) {
      const sp = new PIXI.Sprite(starTexture);
      sp.anchor.set(0.5);
      sp.blendMode = PIXI.BLEND_MODES.ADD;
      const px = Math.random() * state.width;
      const py = Math.random() * state.height;
      sp.position.set(px, py);
      const sizePx = randRange(0.8, 1.8);
      const sc = sizePx / (starTexture.width || 32);
      sp.scale.set(sc);
      sp.tint = pickWeighted(STAR_COLORS, STAR_WEIGHTS);
      const baseAlpha = randRange(0.15, 0.6);
      sp.alpha = baseAlpha;
      bgStars.addChild(sp);

      state.bgStarsArr.push({
        spr: sp,
        baseX: px, baseY: py,
        baseAlpha,
        amp: randRange(0.08, 0.28) * baseAlpha,
        speed: randRange(0.6, 2.0),
        phase: Math.random() * Math.PI * 2,
        drift: randRange(0.4, 1.0),
      });
    }
  }

  function updateBackground(dt) {
    const t = state.time;
    // 星云
    for (let i = 0; i < state.bgNebulaArr.length; i++) {
      const n = state.bgNebulaArr[i];
      const a = n.baseAlpha * (1 + n.alphaAmp * Math.sin(n.phase + t * n.speed));
      n.spr.alpha = Math.max(0, Math.min(1, a));
      n.spr.position.set(
        n.baseX + Math.sin(n.phase + t * 0.12) * n.driftX,
        n.baseY + Math.cos(n.phase * 0.7 + t * 0.1) * n.driftY,
      );
    }
    // 星点闪烁
    for (let i = 0; i < state.bgStarsArr.length; i++) {
      const s = state.bgStarsArr[i];
      s.spr.alpha = Math.max(0, Math.min(1, s.baseAlpha + s.amp * Math.sin(s.phase + t * s.speed)));
      // 轻微漂移
      s.spr.position.set(
        s.baseX + Math.sin(s.phase + t * 0.2) * s.drift,
        s.baseY + Math.cos(s.phase * 1.3 + t * 0.18) * s.drift,
      );
    }
  }

  // ---------------------- 毛玻璃竖排短语｜实现 -----------------------
  const PHRASES = [
    '且喜且乐，且以永日。',
    '一岁一礼，一寸欢喜。',
    '遥叩芳辰，生辰吉乐。',
    '山色既无尽，公寿亦如山。',
    '岁岁春无事，相逢总玉颜。',
    '年年约，常相见。但无事，身强健。',
    '朱颜长似，头上花枝，岁岁年年。',
    '阖部奏笙箫，祝寿处、愿与山齐。',
    '如花似叶，岁岁年年，共占春风。',
  ];

  function marqueeInit() {
    const M = state.marquee;
    // 清理旧有
    marqueeClear();

    // 资源
    if (!M.whiteTex) M.whiteTex = createWhiteTexture();
    // 自适应性能：低端设备降低快照更新频率与滤镜质量
    const lowEnd = (deviceMem <= 2) || (perfScale < 0.75);
    M.updateInterval = lowEnd ? 1 / 10 : 1 / 15;
    M.holeRefreshAcc = 0;
    M.holeRefreshInterval = 0.2;
    // RenderTextures
    const w = Math.max(1, Math.floor(state.width));
    const h = Math.max(1, Math.floor(state.height));
    // 释放旧 RT
    try { M.rtBlurNear && M.rtBlurNear.destroy(true); } catch(_){}
    try { M.rtBlurMid && M.rtBlurMid.destroy(true); } catch(_){}
    try { M.rtBlurFar && M.rtBlurFar.destroy(true); } catch(_){}
    // 释放旧滤镜，避免泄漏
    try { M.blurNear && M.blurNear.destroy(); } catch(_){}
    try { M.blurMid && M.blurMid.destroy(); } catch(_){}
    try { M.blurFar && M.blurFar.destroy(); } catch(_){}
    // 新建 RT（近/中/远）
    M.rtBlurNear = PIXI.RenderTexture.create({ width: w, height: h, resolution: 1 });
    M.rtBlurMid  = PIXI.RenderTexture.create({ width: w, height: h, resolution: 1 });
    M.rtBlurFar  = PIXI.RenderTexture.create({ width: w, height: h, resolution: 1 });

    // 滤镜（可调）——近景更清晰，远景更糊
    M.blurNear = new PIXI.filters.BlurFilter();
    M.blurNear.blur = 10; M.blurNear.quality = (lowEnd ? 1 : 2); M.blurNear.repeatEdgePixels = true;
    M.blurMid  = new PIXI.filters.BlurFilter();
    M.blurMid.blur  = 16; M.blurMid.quality = (lowEnd ? 1 : 2); M.blurMid.repeatEdgePixels = true;
    M.blurFar  = new PIXI.filters.BlurFilter();
    M.blurFar.blur  = 22; M.blurFar.quality = (lowEnd ? 1 : 2); M.blurFar.repeatEdgePixels = true;

    // 初次快照
    marqueeRebuildSnapshot();

    // 车道与条目
    marqueeBuildLanes();
  }

  function marqueeClear() {
    const M = state.marquee;
    if (M.lanes && M.lanes.length) {
      for (let i = 0; i < M.lanes.length; i++) {
        const lane = M.lanes[i];
        if (!lane || !lane.items) continue;
        for (let j = 0; j < lane.items.length; j++) {
          const it = lane.items[j];
          try {
            if (it && it.maskSpr && it.maskSpr.texture && it.__ownsMaskTex) {
              it.maskSpr.texture.destroy(true);
            }
          } catch (_) {}
          try { it && it.blurSpr && it.blurSpr.destroy({ children: true, texture: false, baseTexture: false }); } catch (_) {}
          try { it && it.fogSpr && it.fogSpr.destroy({ children: true, texture: false, baseTexture: false }); } catch (_) {}
          try { it && it.maskSpr && it.maskSpr.destroy({ children: true, texture: false, baseTexture: false }); } catch (_) {}
        }
      }
    }
    state.marquee.lanes = [];
    try {
      // 清空显示层
      while (marqueeLayer.children.length) {
        const c = marqueeLayer.removeChildAt(0);
        c && c.destroy && c.destroy({ children: true, texture: false, baseTexture: false });
      }
    } catch (_) {}
    try { if (M.holeMaskSpr) { if (M.holeMaskSpr.parent) M.holeMaskSpr.parent.removeChild(M.holeMaskSpr); M.holeMaskSpr.destroy({ children: true, texture: false, baseTexture: false }); } } catch(_) {}
    try { marqueeLayer.mask = null; } catch(_) {}
    M.holeMaskSpr = null;
    M.hole = null;
    M.holeBoxDisp = null;
    M.holeBoxStart = null;
    M.holeBoxTarget = null;
    M.holeAnimT = 0;
    try { if (M.maskCurrSpr) { if (M.maskCurrSpr.parent) M.maskCurrSpr.parent.removeChild(M.maskCurrSpr); M.maskCurrSpr.destroy({ children: true, texture: true, baseTexture: true }); } } catch(_) {}
    try { if (M.maskPrevSpr) { if (M.maskPrevSpr.parent) M.maskPrevSpr.parent.removeChild(M.maskPrevSpr); M.maskPrevSpr.destroy({ children: true, texture: true, baseTexture: true }); } } catch(_) {}
    M.maskCurrSpr = null; M.maskPrevSpr = null; M.maskWord = null; M.maskFadeT = 1;
  }

  function marqueeRebuildSnapshot() {
    const M = state.marquee;
    // 背景快照
    try {
      const bgTex = app.renderer.generateTexture(bgLayer, { resolution: 1, scaleMode: PIXI.SCALE_MODES.LINEAR });
      const spr = new PIXI.Sprite(bgTex);
      // 近
      spr.filters = [M.blurNear];
      app.renderer.render(spr, M.rtBlurNear, true);
      // 中
      spr.filters = [M.blurMid];
      app.renderer.render(spr, M.rtBlurMid, true);
      // 远
      spr.filters = [M.blurFar];
      app.renderer.render(spr, M.rtBlurFar, true);
      spr.destroy({ children: true, texture: true, baseTexture: true }); // 同时销毁 bgTex
    } catch (_) {
      /* 忽略 */
    }
  }

  function marqueeBuildLanes() {
    const M = state.marquee;
    const lowEnd = (deviceMem <= 2) || (perfScale < 0.75);
    let lanesCfg = lowEnd ? [
      { key: 'far',  count: 1, scale: [0.85, 0.95], alpha: [0.04, 0.06], speed: [6, 10],  rt: 'rtBlurFar'  },
      { key: 'mid',  count: 2, scale: [0.95, 1.10], alpha: [0.06, 0.08], speed: [10, 18], rt: 'rtBlurMid'  },
      { key: 'near', count: 1, scale: [1.18, 1.34], alpha: [0.08, 0.12], speed: [16, 26], rt: 'rtBlurNear' },
    ] : [
      { key: 'far',  count: 2, scale: [0.85, 0.95], alpha: [0.04, 0.07], speed: [6, 12],  rt: 'rtBlurFar'  },
      { key: 'mid',  count: 3, scale: [0.95, 1.12], alpha: [0.06, 0.09], speed: [10, 20], rt: 'rtBlurMid'  },
      { key: 'near', count: 2, scale: [1.18, 1.38], alpha: [0.08, 0.12], speed: [16, 30], rt: 'rtBlurNear' },
    ];
    const totalLanes = lanesCfg.reduce((a, b) => a + b.count, 0);
    const spacing = state.width / (totalLanes + 1);
    // 中央走廊（避免初始就穿插中心文本域）
    // 自适应：根据当前（或首个）词组宽度动态调整中央走廊比例
    let corridorRatio = 0.50; // 基准 50%
    try {
      const idx = (state.wordIndex != null && state.wordIndex >= 0) ? state.wordIndex : 0;
      const a = (state.anchors && state.anchors[idx]) || [];
      if (a.length) {
        let minX =  1e9, maxX = -1e9;
        for (let i = 0; i < a.length; i++) { const p = a[i]; if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; }
        const frac = clamp((maxX - minX) / Math.max(1, state.width), 0, 0.9); // 文本宽度占屏比例
        corridorRatio = clamp(Math.max(corridorRatio, frac + 0.12), 0.50, 0.60);
      }
    } catch (_) { /* 使用默认 0.50 */ }
    const cx = state.width * 0.5;
    const half = state.width * corridorRatio * 0.5;
    M.corridor = { xMin: cx - half, xMax: cx + half };
    let laneIndex = 0;
    M.lanes = [];

    for (let li = 0; li < lanesCfg.length; li++) {
      const L = lanesCfg[li];
      for (let k = 0; k < L.count; k++) {
        let x = Math.round(spacing * (laneIndex + 1) + randRange(-state.width * 0.02, state.width * 0.02));
        // 若落入中央走廊，则推向两侧
        if (x > M.corridor.xMin && x < M.corridor.xMax) {
          x = clamp(x, 24, state.width - 24);
        }
        const dirDown = Math.random() < 0.6; // 大约 60% 向下
        const lane = { x, dir: dirDown ? 1 : -1, items: [], layerKey: L.key, baseSpeed: randRange(L.speed[0], L.speed[1]) };

        // 每条 2~3 个短语同时滚动
        const itemN = Math.floor(randRange(2, 4));
        for (let i = 0; i < itemN; i++) {
          const phrase = pickPhrase();
          const sc = randRange(L.scale[0], L.scale[1]);
          const fontSize = clamp(Math.round(Math.min(state.width, state.height) * 0.05 * sc), 14, 42);
          const lineGap = Math.round(fontSize * 0.22);
          const tex = createVerticalTextMaskTexture(phrase, fontSize, lineGap);
          const maskSpr = new PIXI.Sprite(tex);
          maskSpr.anchor.set(0.5, 0.0);
          // 作为 Mask 使用，保持 alpha=1 以避免不同平台下的遮罩强度问题
          maskSpr.alpha = 1.0;
          // 初始 y 在可视区上下均匀分布，避免堆叠
          maskSpr.position.set(x, 0);

          // 选择对应景深的模糊 RT
          const rtTex = (L.rt === 'rtBlurFar') ? M.rtBlurFar : (L.rt === 'rtBlurMid' ? M.rtBlurMid : M.rtBlurNear);
          const blurSpr = new PIXI.Sprite(rtTex);
          blurSpr.position.set(0, 0);
          blurSpr.width = state.width; blurSpr.height = state.height;
          const blurAlpha = (L.key === 'near' ? 0.85 : (L.key === 'mid' ? 0.75 : 0.65));
          blurSpr.alpha = blurAlpha;
          blurSpr.mask = maskSpr;

          const fogSpr = new PIXI.Sprite(M.whiteTex);
          fogSpr.position.set(0, 0);
          fogSpr.width = state.width; fogSpr.height = state.height;
          fogSpr.alpha = randRange(L.alpha[0], L.alpha[1]);
          fogSpr.blendMode = PIXI.BLEND_MODES.NORMAL; // 更克制的朦胧
          fogSpr.mask = maskSpr;

          marqueeLayer.addChild(blurSpr, fogSpr, maskSpr);

          lane.items.push({
            maskSpr,
            blurSpr,
            fogSpr,
            speed: lane.baseSpeed * (0.96 + Math.random() * 0.08),
            dir: lane.dir,
            height: tex.height,
            baseBlurAlpha: blurSpr.alpha,
            baseFogAlpha: fogSpr.alpha,
            __ownsMaskTex: true,
          });
        }

        M.lanes.push(lane);
        laneIndex++;
        // 初始均匀布局，避免同车道首屏重叠
        layoutLaneItems(lane);
      }
    }

    // 侧向均匀分布，避免车道在同侧挤压堆叠
    const leftBound = 24, rightBound = state.width - 24;
    const leftEnd = Math.max(leftBound + 8, M.corridor.xMin - 16);
    const rightStart = Math.min(rightBound - 8, M.corridor.xMax + 16);
    let leftLanes = M.lanes.filter(l => l.x <= M.corridor.xMin);
    let rightLanes = M.lanes.filter(l => l.x >= M.corridor.xMax);
    // 再平衡：若一侧为空且另一侧≥2，则迁移一半到另一侧
    if (leftLanes.length === 0 && rightLanes.length >= 2) {
      const moveN = Math.floor(rightLanes.length / 2);
      const moved = rightLanes.splice(-moveN, moveN);
      for (let i = 0; i < moved.length; i++) moved[i].x = leftBound + 16 + i * 24;
      leftLanes = M.lanes.filter(l => l.x <= M.corridor.xMin);
      rightLanes = M.lanes.filter(l => l.x >= M.corridor.xMax);
    } else if (rightLanes.length === 0 && leftLanes.length >= 2) {
      const moveN = Math.floor(leftLanes.length / 2);
      const moved = leftLanes.splice(-moveN, moveN);
      for (let i = 0; i < moved.length; i++) moved[i].x = rightBound - 16 - i * 24;
      leftLanes = M.lanes.filter(l => l.x <= M.corridor.xMin);
      rightLanes = M.lanes.filter(l => l.x >= M.corridor.xMax);
    }
    // 估算最小水平间距：使用所有条目中最大的遮罩宽度
    let maxW = 0;
    for (let i = 0; i < M.lanes.length; i++) {
      const lane = M.lanes[i];
      for (let j = 0; j < lane.items.length; j++) {
        const it = lane.items[j];
        const tw = (it && it.maskSpr && it.maskSpr.texture && it.maskSpr.texture.width) ? it.maskSpr.texture.width : 0;
        if (tw > maxW) maxW = tw;
      }
    }
    const minXGap = Math.max(64, Math.min(state.width * 0.12, maxW * 1.1 || 0));
    function spreadHoriz(lanes, x0, x1) {
      const n = lanes.length; if (n <= 0) return;
      const span = Math.max(1, x1 - x0);
      const step = span / (n + 1);
      const localMinGap = Math.min(minXGap, step * 0.9);
      for (let i = 0; i < n; i++) {
        let x = x0 + step * (i + 1) + randRange(-step * 0.15, step * 0.15);
        x = clamp(x, x0 + 8, x1 - 8);
        // 与前一条保持最小水平间距
        if (i > 0) {
          const prev = lanes[i - 1];
          if (x - prev.x < localMinGap) x = prev.x + localMinGap;
        }
        x = clamp(x, x0 + 8, x1 - 8);
        lanes[i].x = Math.round(x);
      }
    }
    if (leftLanes.length > 0 && leftEnd > leftBound + 16) spreadHoriz(leftLanes, leftBound, leftEnd);
    if (rightLanes.length > 0 && rightBound > rightStart + 16) spreadHoriz(rightLanes, rightStart, rightBound);
    // 全局水平防重叠：按 x 排序，确保相邻间距≥minXGap；允许穿越中央
    const all = M.lanes.slice().sort((a, b) => a.x - b.x);
    for (let i = 1; i < all.length; i++) {
      const prev = all[i - 1];
      const curr = all[i];
      if (curr.x - prev.x < minXGap) {
        let nx = prev.x + minXGap;
        curr.x = clamp(nx, leftBound + 8, rightBound - 8);
      }
    }
    // 同步 lane.x 到其条目遮罩位置
    for (let i = 0; i < M.lanes.length; i++) {
      const ln = M.lanes[i];
      for (let j = 0; j < ln.items.length; j++) {
        ln.items[j].maskSpr.x = ln.x;
      }
    }
  }

  function layoutLaneItems(lane) {
    const n = lane.items.length;
    if (!n) return;
    // 覆盖范围（含上下缓冲），按方向自上到下或反向均匀分布
    const pad = 200;
    const total = state.height + pad * 2;
    let maxH = 0;
    for (let i = 0; i < n; i++) maxH = Math.max(maxH, lane.items[i].height || 0);
    const minGap = Math.max(60, maxH * 1.2);
    const gap = Math.max(total / n, minGap);
    lane.gap = gap;
    const start = -pad + randRange(-gap * 0.4, gap * 0.4); // 轻微抖动
    for (let i = 0; i < n; i++) {
      const it = lane.items[i];
      const idx = lane.dir > 0 ? i : (n - 1 - i);
      it.maskSpr.y = start + idx * gap;
    }
    // 冲突修正：确保相邻条目的间距至少为 gap
    const arr = lane.items.slice().sort((a, b) => a.maskSpr.y - b.maskSpr.y);
    for (let i = 1; i < arr.length; i++) {
      const prev = arr[i - 1];
      const curr = arr[i];
      const need = (prev.maskSpr.y + gap) - curr.maskSpr.y;
      if (need > 0) {
        for (let j = i; j < arr.length; j++) {
          arr[j].maskSpr.y += need;
        }
      }
    }
  }

  function marqueeUpdate(dt) {
    const M = state.marquee;
    if (!M || !M.lanes) return;
    M.timeAcc += dt;
    if (M.timeAcc >= M.updateInterval) {
      M.timeAcc = 0;
      marqueeRebuildSnapshot();
    }
    // 低频刷新孔洞，随前景呼吸/轻微抖动而更新（稳定阶段）
    if (state.phase === 'stable') {
      M.holeRefreshAcc = (M.holeRefreshAcc || 0) + dt;
      const interval = M.holeRefreshInterval || 0.2;
      if (M.holeRefreshAcc >= interval) {
        M.holeRefreshAcc = 0;
        syncMarqueeHole();
      }
    }
    if (M.holeBoxTarget && M.holeBoxDisp && M.holeBoxStart) {
      let t = M.holeAnimT + dt / (M.holeAnimDur || 0.28);
      if (t > 1) t = 1;
      M.holeAnimT = t;
      const k = t * t * (3 - 2 * t);
      const s = M.holeBoxStart;
      const b = M.holeBoxTarget;
      M.holeBoxDisp = {
        xMin: s.xMin + (b.xMin - s.xMin) * k,
        xMax: s.xMax + (b.xMax - s.xMax) * k,
        yMin: s.yMin + (b.yMin - s.yMin) * k,
        yMax: s.yMax + (b.yMax - s.yMax) * k,
      };
      updateMarqueeClipMask();
      if (M.holeAnimT >= 1) {
        ensureMarqueeGlyphMaskForCurrentWord();
        if (M.maskCurrSpr) {
          try { marqueeLayer.mask = M.maskCurrSpr; } catch(_) {}
          try { if (M.holeMaskSpr) { if (M.holeMaskSpr.parent) M.holeMaskSpr.parent.removeChild(M.holeMaskSpr); M.holeMaskSpr.destroy({ children: true, texture: false, baseTexture: false }); } } catch(_) {}
          M.holeMaskSpr = null;
        }
        M.holeBoxStart = null; M.holeBoxTarget = null; // 结束动画
      }
    }
    const top = -200, bottom = state.height + 200; // 出屏缓冲（maskSpr.anchor.y = 0）
    const hole = M.hole || null; // 动态避让区域（由 updateOccluderForAnchors 设置）
    for (let li = 0; li < M.lanes.length; li++) {
      const lane = M.lanes[li];
      const dir = lane.dir;
      for (let i = 0; i < lane.items.length; i++) {
        const it = lane.items[i];
        it.maskSpr.y += it.speed * dir * dt;
        // 循环
        if (dir > 0 && (it.maskSpr.y - 0) > bottom + (it.height || 0)) {
          // 放到当前车道最上方，保持与其他条目等距
          let minY = Infinity;
          for (let j = 0; j < lane.items.length; j++) { const y = lane.items[j].maskSpr.y; if (y < minY) minY = y; }
          it.maskSpr.y = (isFinite(minY) ? minY : top) - (lane.gap || 240) - randRange(10, 40);
        } else if (dir < 0 && (it.maskSpr.y + (it.height || 0)) < top - 20) {
          // 放到当前车道最下方，保持与其他条目等距
          let maxY = -Infinity;
          for (let j = 0; j < lane.items.length; j++) { const y = lane.items[j].maskSpr.y + (lane.items[j].height || 0); if (y > maxY) maxY = y; }
          it.maskSpr.y = (isFinite(maxY) ? maxY : bottom) + (lane.gap || 240) + randRange(10, 40) - (it.height || 0);
        }
        if (hole) {
          if (!it.blurSpr.visible) it.blurSpr.visible = true;
          if (!it.fogSpr.visible)  it.fogSpr.visible  = true;
          it.blurSpr.alpha += (it.baseBlurAlpha - it.blurSpr.alpha) * 0.18;
          it.fogSpr.alpha  += (it.baseFogAlpha  - it.fogSpr.alpha)  * 0.18;
        }
      }
    }
    // DEBUG：绘制孔洞
    if (DEBUG_HOLE) {
      if (!M.debugHoleG) { M.debugHoleG = new PIXI.Graphics(); app.stage.addChild(M.debugHoleG); }
      M.debugHoleG.clear();
      if (hole) {
        M.debugHoleG.lineStyle(2, 0xff4081, 0.8);
        M.debugHoleG.beginFill(0xff4081, 0.15);
        M.debugHoleG.drawRect(hole.xMin, hole.yMin, (hole.xMax - hole.xMin), (hole.yMax - hole.yMin));
        M.debugHoleG.endFill();
        M.debugHoleG.visible = true;
      } else {
        M.debugHoleG.visible = false;
      }
    } else if (M.debugHoleG) {
      M.debugHoleG.clear();
      M.debugHoleG.visible = false;
    }
  }

  // 动态“避让孔洞”计算（屏幕坐标）
  function updateMarqueeHoleForAnchors(anchors, padX = 40, padY = 40, animate = false) {
    const M = state.marquee; if (!M) return;
    if (!anchors || !anchors.length) { M.hole = null; return; }
    let minX =  1e9, maxX = -1e9, minY =  1e9, maxY = -1e9;
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      if (a.x < minX) minX = a.x; if (a.x > maxX) maxX = a.x;
      if (a.y < minY) minY = a.y; if (a.y > maxY) maxY = a.y;
    }
    const cx = state.cx + (minX + maxX) * 0.5;
    const cy = state.cy + (minY + maxY) * 0.5;
    let w = Math.max(40, (maxX - minX) + padX);
    let h = Math.max(40, (maxY - minY) + padY);
    w = Math.min(w, state.width);
    h = Math.min(h, state.height * 0.70);
    M.hole = { xMin: cx - w / 2, xMax: cx + w / 2, yMin: cy - h / 2, yMax: cy + h / 2 };
    if (animate) {
      setMarqueeHoleTarget(M.hole);
    } else {
      if (!M.holeBoxDisp) M.holeBoxDisp = { xMin: M.hole.xMin, xMax: M.hole.xMax, yMin: M.hole.yMin, yMax: M.hole.yMax };
      else M.holeBoxDisp = { xMin: M.hole.xMin, xMax: M.hole.xMax, yMin: M.hole.yMin, yMax: M.hole.yMax };
      M.holeBoxStart = null; M.holeBoxTarget = null; M.holeAnimT = 1;
      updateMarqueeClipMask();
    }
  }

  function setMarqueeHoleTarget(rect) {
    const M = state.marquee; if (!M) return;
    if (!rect) { M.holeBoxTarget = null; return; }
    if (!M.holeBoxDisp) {
      M.holeBoxDisp = { xMin: rect.xMin, xMax: rect.xMax, yMin: rect.yMin, yMax: rect.yMax };
    }
    M.holeBoxStart = { xMin: M.holeBoxDisp.xMin, xMax: M.holeBoxDisp.xMax, yMin: M.holeBoxDisp.yMin, yMax: M.holeBoxDisp.yMax };
    M.holeBoxTarget = { xMin: rect.xMin, xMax: rect.xMax, yMin: rect.yMin, yMax: rect.yMax };
    M.holeAnimT = 0;
    updateMarqueeClipMask();
  }

  function updateMarqueeClipMask() {
    const M = state.marquee; if (!M) return;
    // 若已具备字形级遮罩且动画已结束，直接使用字形遮罩
    if (M.maskCurrSpr && (!M.holeBoxTarget && !M.holeBoxStart)) {
      try { marqueeLayer.mask = M.maskCurrSpr; } catch(_) {}
      try { if (M.holeMaskSpr) { if (M.holeMaskSpr.parent) M.holeMaskSpr.parent.removeChild(M.holeMaskSpr); M.holeMaskSpr.destroy({ children: true, texture: false, baseTexture: false }); } } catch(_) {}
      M.holeMaskSpr = null;
      return;
    }
    const box = M.holeBoxDisp || M.hole;
    if (!box) {
      try { marqueeLayer.mask = null; } catch(_) {}
      try { if (M.holeMaskSpr) { if (M.holeMaskSpr.parent) M.holeMaskSpr.parent.removeChild(M.holeMaskSpr); M.holeMaskSpr.destroy({ children: true, texture: false, baseTexture: false }); } } catch(_) {}
      M.holeMaskSpr = null;
      return;
    }
    let g = M.holeMaskSpr;
    if (!g) { g = new PIXI.Graphics(); try { app.stage.addChild(g); } catch(_) {}; M.holeMaskSpr = g; }
    const xMin = clamp(box.xMin, 0, state.width);
    const xMax = clamp(box.xMax, 0, state.width);
    const yMin = clamp(box.yMin, 0, state.height);
    const yMax = clamp(box.yMax, 0, state.height);
    g.clear();
    g.beginFill(0xffffff, 1);
    g.drawRect(0, 0, state.width, yMin);
    g.drawRect(0, yMax, state.width, Math.max(0, state.height - yMax));
    g.drawRect(0, yMin, xMin, Math.max(0, yMax - yMin));
    g.drawRect(xMax, yMin, Math.max(0, state.width - xMax), Math.max(0, yMax - yMin));
    g.endFill();
    marqueeLayer.mask = g;
  }

  function ensureMarqueeGlyphMaskForCurrentWord() {
    const M = state.marquee; if (!M) return;
    const idx = state.wordIndex;
    const word = (idx != null && idx >= 0) ? (state.words[idx] || '') : '';
    if (!word || M.maskWord === word) return;
    try {
      const tex = createInverseWordMaskTexture(word, 6, 4);
      if (!M.maskCurrSpr) {
        M.maskCurrSpr = new PIXI.Sprite(tex);
      } else {
        try { if (M.maskCurrSpr.texture && M.maskCurrSpr.texture !== tex) M.maskCurrSpr.texture.destroy(true); } catch(_) {}
        M.maskCurrSpr.texture = tex;
      }
      M.maskCurrSpr.position.set(0, 0);
      M.maskCurrSpr.width = state.width; M.maskCurrSpr.height = state.height;
      M.maskWord = word;
    } catch(_) { /* 忽略生成失败，继续使用矩形遮罩 */ }
  }

  function createInverseWordMaskTexture(text, feather = 6, expand = 4) {
    const w = Math.max(1, Math.floor(state.width));
    const h = Math.max(1, Math.floor(state.height));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    // 底层全白，后续以 destination-out 切出字形孔洞
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const fontStack = '"SF Pro Rounded", "MiSans", "HarmonyOS Sans SC", "Alibaba PuHuiTi", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    const measure = (fs) => { ctx.font = `500 ${fs}px ${fontStack}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; return ctx.measureText(text).width; };
    let lo = 16, hi = Math.floor(Math.min(state.width, state.height) * 0.36), best = Math.floor(Math.min(state.width, state.height) * 0.24);
    for (let k = 0; k < 18; k++) { const mid = Math.floor((lo + hi) / 2); const w0 = measure(mid); if (w0 > state.width * 0.72) { hi = mid - 1; } else { best = mid; lo = mid + 1; } }
    ctx.font = `500 ${best}px ${fontStack}`;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';

    // 切出字形：加羽化与适度外扩
    ctx.globalCompositeOperation = 'destination-out';
    if (feather > 0) ctx.filter = `blur(${feather}px)`; else ctx.filter = 'none';
    ctx.fillStyle = '#000000';
    ctx.fillText(text, w / 2, h * 0.44);
    ctx.filter = 'none';
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(1, Math.floor(best * 0.03) + expand);
    ctx.strokeText(text, w / 2, h * 0.44);
    ctx.globalCompositeOperation = 'source-over';

    const tex = PIXI.Texture.from(c);
    if (tex.baseTexture) tex.baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR;
    return tex;
  }

  function syncMarqueeHole(padX = 40, padY = 40, animate = false) {
    const idx = state.wordIndex;
    const anchors = (idx != null && idx >= 0) ? (state.anchors[idx] || []) : [];
    updateMarqueeHoleForAnchors(anchors, padX, padY, animate);
  }

  // --------------------------- Halo 背光 ---------------------------------
  function ensureHalo() {
    const H = state.halo; if (!H) return;
    if (!H.spr) {
      const tex = createHaloTexture(H.baseSize);
      const spr = new PIXI.Sprite(tex);
      spr.anchor.set(0.5);
      spr.alpha = 0.0;
      spr.blendMode = PIXI.BLEND_MODES.SCREEN; // 柔和提亮
      haloLayer.addChild(spr);
      H.spr = spr;
    }
  }

  function resizeHalo() {
    const H = state.halo; if (!H || !H.spr) return;
    // 尺寸通过 scale 设置，无需处理
  }

  function createHaloTexture(size) {
    const s = Math.max(16, size|0);
    const c = document.createElement('canvas'); c.width = s; c.height = s;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(s/2, s/2, 0, s/2, s/2, s/2);
    g.addColorStop(0.00, 'rgba(255,255,255,0.35)');
    g.addColorStop(0.50, 'rgba(255,255,255,0.12)');
    g.addColorStop(1.00, 'rgba(255,255,255,0.00)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    const tex = PIXI.Texture.from(c);
    if (tex.baseTexture) tex.baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR;
    return tex;
  }

  function updateHaloForAnchors(anchors) {
    const H = state.halo; if (!H) return;
    ensureHalo();
    if (!H.spr || !anchors || !anchors.length) return;
    let minX =  1e9, maxX = -1e9, minY =  1e9, maxY = -1e9;
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      if (a.x < minX) minX = a.x; if (a.x > maxX) maxX = a.x;
      if (a.y < minY) minY = a.y; if (a.y > maxY) maxY = a.y;
    }
    const cx = state.cx + (minX + maxX) * 0.5;
    const cy = state.cy + (minY + maxY) * 0.5;
    const w = Math.max(220, (maxX - minX) * 1.6 + 120);
    const h = Math.max(220, (maxY - minY) * 1.6 + 120);
    H.spr.position.set(cx, cy);
    const base = H.baseSize || 512;
    H.spr.scale.set(w / base, h / base);
  }

  function showHalo(show) {
    ensureHalo();
    const H = state.halo; if (!H || !H.spr) return;
    const target = show ? (H.alpha || 0.12) : 0.0;
    gsap.to(H.spr, { duration: 0.28, alpha: target, ease: 'power2.out' });
  }

  function sanitizePhrase(text) {
    const t = (text == null ? '' : String(text));
    // 用空格替换中英文标点
    return t.replace(/[，。、“”‘’？！：；,\.!?;:·…—]/g, ' ');
  }

  function pickPhrase() {
    if (!PHRASES || !PHRASES.length) return '';
    const i = Math.floor(Math.random() * PHRASES.length);
    return PHRASES[i];
  }

  function createVerticalTextMaskTexture(text, fontSize, lineGap) {
    const str = sanitizePhrase(text);
    const chars = Array.from(str).filter(ch => ch.trim().length > 0);
    const lines = (chars.length === 0) ? [' '] : chars;
    const pad = Math.round(fontSize * 0.28);
    const colW = Math.round(fontSize * 1.05);
    const colH = lines.length * (fontSize + lineGap) + pad * 2;
    const w = colW + pad * 2;
    const h = colH;
    const c = document.createElement('canvas');
    c.width = Math.max(1, w);
    c.height = Math.max(1, h);
    const ctx = c.getContext('2d');
    const fontStack = '500 ' + fontSize + 'px "SF Pro Rounded", "MiSans", "HarmonyOS Sans SC", "Alibaba PuHuiTi", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.font = fontStack;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const x = Math.floor(w / 2);
    let y = pad;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], x, y);
      y += fontSize + lineGap;
    }
    return PIXI.Texture.from(c);
  }

  function createWhiteTexture() {
    const c = document.createElement('canvas');
    c.width = 1; c.height = 1;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 1, 1);
    return PIXI.Texture.from(c);
  }

  function createNebulaTexture() {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const ctx = c.getContext('2d');
    const rg = ctx.createRadialGradient(size/2, size/2, 0, size/2, size/2, size/2);
    rg.addColorStop(0.0, 'rgba(255,255,255,0.28)');
    rg.addColorStop(0.35, 'rgba(255,255,255,0.16)');
    rg.addColorStop(0.70, 'rgba(255,255,255,0.06)');
    rg.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, size, size);
    return PIXI.Texture.from(c);
  }

  // 页面可见性：隐藏时暂停渲染，恢复时继续
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      try { app.ticker.stop(); } catch (_) {}
    } else {
      try { app.ticker.start(); } catch (_) {}
    }
  });
  document.getElementById('app').appendChild(app.view);

  // 舞台容器（背景在最底，毛玻璃短语层居中，流星在上，文字最上）
  const bgLayer = new PIXI.Container();
  const bgNebula = new PIXI.Container();
  const bgStars = new PIXI.ParticleContainer(1600, { position: true, scale: true, rotation: false, uvs: false, alpha: true, tint: true });
  bgLayer.addChild(bgNebula, bgStars);

  const marqueeLayer = new PIXI.Container(); // 毛玻璃竖排短语层（使用模糊背景 + 掩膜）
  // 软遮罩层（仅压低背景亮度，不影响流星与前景粒子）
  const occluderLayer = new PIXI.Container();
  // 光晕层（在文字下方提供轻微淡色背景光，提亮可读性）
  const haloLayer = new PIXI.Container();

  const meteorLayer = new PIXI.Container();
  const meteorFar = new PIXI.Container();
  const meteorMid = new PIXI.Container();
  const meteorNear = new PIXI.Container();
  meteorLayer.addChild(meteorFar, meteorMid, meteorNear);
  const textLayer = new PIXI.ParticleContainer(24000, { position: true, scale: true, rotation: false, uvs: false, alpha: true, tint: true });
  // 层级：bg → marquee → occluder → halo → meteor → text
  app.stage.addChild(bgLayer, marqueeLayer, occluderLayer, haloLayer, meteorLayer, textLayer);
  textLayer.blendMode = PIXI.BLEND_MODES.ADD; // 轻微发光感

  // 静态噪点层，降低渐变条带感
  const noiseCanvas = createNoiseLayer();
  document.body.appendChild(noiseCanvas);

  // ----------------------------- 状态 -----------------------------------
  const state = {
    width: app.screen.width,
    height: app.screen.height,
    cx: app.screen.width / 2,
    cy: app.screen.height / 2,

    // 时间与阶段
    phase: 'idle', // idle | entering | stable | scattering
    time: 0,

    // 呼吸
    breatheTime: 0,

    // 词组
    words: [],
    anchors: [], // 与 words 对齐的锚点数组
    wordIndex: -1,
    toFireworksSent: false,
    incoming: null, // 来自 Page1 的屏幕坐标粒子（转换后）
    incomingUsed: false,

    // 粒子池
    pool: [],
    activeCount: 0,
    poolMax: 0,

    // 散场计时
    scatterT: 0,
    // 背景
    bgStarsArr: [],
    bgNebulaArr: [],

    // 毛玻璃跑马灯
    marquee: {
      // 多级模糊 RT（增强景深差异）
      rtBlurNear: null,
      rtBlurMid: null,
      rtBlurFar: null,
      // 滤镜（对应 near/mid/far）
      blurNear: null,
      blurMid: null,
      blurFar: null,
      updateInterval: 1 / 15, // 模糊贴图更新频率（秒）
      timeAcc: 0,
      lanes: [], // 车道集合
      whiteTex: null, // 1x1 白贴图
      holeMaskSpr: null,
      holeBoxDisp: null,
      holeBoxStart: null,
      holeBoxTarget: null,
      holeAnimT: 0,
      holeAnimDur: 0.28,
      maskWord: null,
      maskContainer: null,
      maskCurrSpr: null,
      maskPrevSpr: null,
      maskFadeT: 1,
      maskFadeDur: 0.28,
    },
    // 软遮罩（提升前景文字与背景分离）
    occluder: {
      fog: null,        // 全屏黑色乘法层（受 mask 裁切）
      mask: null,       // 椭圆径向渐变贴图
      alphaTarget: 0.0,
      baseSize: 512,
      currentWord: null,
      maskMode: 'ellipse', // ellipse | text（默认使用椭圆以避免中心变暗）
    },
    // 景深 DOF 叠加（更高阶：对 bg+marquee 合成后重度模糊并仅在关注区覆盖）
    dof: {
      rtBlur: null,
      blurFilter: null,
      sprite: null,
      updateInterval: 1 / 12, // 约 12fps 的快照更新
      timeAcc: 0,
      resolution: 0.5, // 半分辨率缓解性能
      // 高阶：折射位移与色彩微调
      dispMap: null,
      dispSprite: null,
      dispFilter: null,
      colorFilter: null,
    },
    // 光晕（背光）
    halo: {
      spr: null,
      baseSize: 512,
      alpha: 0.28,
    },
  };

  // 本页内部的延时器句柄（仅管理词组阶段相关的定时，不影响流星）
  const timers = { waitStable: null, hold: null, next: null };

  function clearTimer(key) {
    const t = timers[key];
    if (t && t.kill) t.kill();
    timers[key] = null;
  }
  function clearAllTimers() {
    clearTimer('waitStable');
    clearTimer('hold');
    clearTimer('next');
  }

  // 居中定位（textLayer 以屏幕中心为原点）
  function updateCenter() {
    state.width = app.screen.width;
    state.height = app.screen.height;
    state.cx = state.width / 2;
    state.cy = state.height / 2;

    // textLayer 的原点设为屏幕中心，方便以 (0,0) 为锚点生成字样
    textLayer.position.set(state.cx, state.cy);
    meteorLayer.position.set(0, 0); // 流星使用屏幕坐标
    bgLayer.position.set(0, 0);
    marqueeLayer.position.set(0, 0);
    occluderLayer.position.set(0, 0);
    haloLayer.position.set(0, 0);
  }
  updateCenter();

  // 噪点层自适应
  window.addEventListener('resize', () => {
    updateCenter();
    resizeNoise(noiseCanvas);
    // 重新生成锚点并回到当前词组（尽量保持连贯）
    if (state.words.length && state.anchors.length) {
      regenerateAnchors().then(() => {
        if (state.wordIndex >= 0) {
          assembleToWord(state.wordIndex, /*restart=*/true);
          // 同步跑马灯避让区域
          if (FEATURES.MARQUEE) syncMarqueeHole();
        }
      });
    }
    // 重建背景布局
    buildBackground();
    // 重建毛玻璃贴图与布局
    if (FEATURES.MARQUEE) marqueeResize();
    // 遮罩尺寸同步
    if (FEATURES.OCCLUDER) resizeOccluder();
    // DOF 资源重建
    if (FEATURES.DOF) dofResize();
    // Halo 尺寸同步
    if (FEATURES.HALO) resizeHalo();
  });

  function marqueeResize() {
    marqueeInit();
  }

  // ---------------------- 页面一→页面二 串联 -----------------------
  function loadIncomingFromSession() {
    try {
      const raw = sessionStorage.getItem('p1_to_p2_particles');
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.particles) || !data.particles.length) return;
      const mapped = new Array(data.particles.length);
      for (let i = 0; i < data.particles.length; i++) {
        const p = data.particles[i];
        const lp = textLayer.toLocal(new PIXI.Point(p.x, p.y));
        mapped[i] = { x: lp.x, y: lp.y };
      }
      state.incoming = mapped;
      state.incomingUsed = false;
      // 只用一次
      sessionStorage.removeItem('p1_to_p2_particles');
    } catch (_) { /* 忽略解析/存储错误 */ }
  }

  // ----------------------------- 入口 -----------------------------------
  ;(async function init() {
    const name = getQueryParam('name') || (window.PAGE2_NAME || '小沈同学');
    state.words = [
      '衷心祝愿',
      name,
      '在往后的日子里',
      '无事绊心弦 所念皆如愿',
      '祝你',
      '烟火向星辰 所愿皆成真',
      '希望你',
      '以后每天都会比今天更快乐',
    ];

    // 恢复来自页面一的粒子初始坐标（若有）
    loadIncomingFromSession();

    // 等待字体就绪（若不支持，则短暂延时兜底）
    try { await (document.fonts && document.fonts.ready ? document.fonts.ready : wait(200)); } catch (_) {}

    // 预生成每个词组的锚点
    await regenerateAnchors();

    // 背景（星点与星云）
    buildBackground();

    // 毛玻璃竖排短语层（按开关）
    if (FEATURES.MARQUEE) { marqueeInit(); } else { try { marqueeLayer.visible = false; } catch(_){} }

    // 软遮罩（按开关）
    if (FEATURES.OCCLUDER) { ensureOccluder(); } else { try { occluderLayer.visible = false; } catch(_){} }

    // 高阶 DOF（按开关）
    if (FEATURES.DOF) { dofInit(); }

    // 背光光晕（按开关）
    if (FEATURES.HALO) { ensureHalo(); } else { try { haloLayer.visible = false; } catch(_){} }

    // 粒子池按最大锚点规模创建
    const maxAnchors = Math.max(...state.anchors.map(a => a.length));
    const poolSize = Math.ceil(maxAnchors * (1.08 + (1 - perfScale) * 0.2)); // 留一些富余
    buildParticlePool(poolSize);

    // 开始序列
    playSequence();

    // 启动流星系统
    scheduleNextMeteor();
  })();

  // 可选：接收 Page1 传递的粒子，作为首轮入场的起点
  document.addEventListener('page1:transition', (e) => {
    try {
      const arr = e && e.detail && Array.isArray(e.detail.particles) ? e.detail.particles : null;
      if (!arr || !arr.length) return;
      const mapped = new Array(arr.length);
      for (let i = 0; i < arr.length; i++) {
        const p = arr[i];
        const lp = textLayer.toLocal(new PIXI.Point(p.x, p.y));
        mapped[i] = { x: lp.x, y: lp.y };
      }
      state.incoming = mapped;
      state.incomingUsed = false;
    } catch (_) { /* 忽略 */ }
  });

  // --------------------------- 锚点生成 ---------------------------------
  async function regenerateAnchors() {
    const anchors = [];
    for (let i = 0; i < state.words.length; i++) {
      anchors[i] = await generateAnchorsForText(state.words[i]);
    }
    state.anchors = anchors;
  }

  async function generateAnchorsForText(text) {
    // 按屏宽自适应字号，中文建议紧凑字间
    const targetWidth = Math.floor(state.width * 0.72);
    const canvas = document.createElement('canvas');
    const scale = resolution; // 以渲染分辨率作采样缩放
    canvas.width = Math.max(1, Math.floor(state.width * scale));
    canvas.height = Math.max(1, Math.floor(state.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 动态求字号以适配目标宽度
    const fontStack = '"SF Pro Rounded", "MiSans", "HarmonyOS Sans SC", "Alibaba PuHuiTi", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    let fontSize = Math.floor(Math.min(state.width, state.height) * 0.24); // 初猜
    const minSize = 16 * scale, maxSize = Math.floor(Math.min(state.width, state.height) * 0.36);
    const measure = (fs) => {
      ctx.font = `500 ${fs}px ${fontStack}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      const m = ctx.measureText(text);
      return m.width;
    };
    // 二分搜索适配宽度
    let lo = minSize, hi = maxSize, best = fontSize;
    for (let k = 0; k < 18; k++) {
      const mid = Math.floor((lo + hi) / 2);
      const w = measure(mid);
      if (w > targetWidth * scale) { hi = mid - 1; } else { best = mid; lo = mid + 1; }
    }
    fontSize = Math.max(minSize, Math.min(maxSize, best));

    // 绘制白字到离屏（加圆角描边提升圆润感）
    ctx.font = `500 ${fontSize}px ${fontStack}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    const x = canvas.width / 2;
    const y = canvas.height * 0.44; // 近中线略偏上
    ctx.fillText(text, x, y);
    // 圆润描边（不改变颜色，仅为采样提供更圆角的轮廓）
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, Math.floor(fontSize * 0.03));
    ctx.strokeText(text, x, y);

    // 采样
    // 目标数量区间 1200~2000：根据初次数量自适应步长
    let step = Math.max(2, Math.round(CONFIG.sampleStepPx * (1 / perfScale)));
    let pts = sampleAlphaPoints(ctx, canvas.width, canvas.height, step, CONFIG.alphaThreshold);
    if (pts.length > CONFIG.targetPerWordMax) {
      step += 1;
      pts = sampleAlphaPoints(ctx, canvas.width, canvas.height, step, CONFIG.alphaThreshold);
    } else if (pts.length < CONFIG.targetPerWordMin && step > 2) {
      step = Math.max(2, step - 1);
      pts = sampleAlphaPoints(ctx, canvas.width, canvas.height, step, CONFIG.alphaThreshold);
    }

    // 坐标从画布中心转为屏幕中心坐标（逻辑像素）
    const cx = canvas.width / 2, cy = canvas.height / 2;
    const anchors = new Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      anchors[i] = {
        x: (p.x - cx) / scale,
        y: (p.y - cy) / scale,
      };
    }
    return anchors;
  }

  function sampleAlphaPoints(ctx, w, h, step, thr) {
    const data = ctx.getImageData(0, 0, w, h).data;
    const pts = [];
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const idx = (y * w + x) * 4 + 3; // alpha 通道
        if (data[idx] >= thr) pts.push({ x, y });
      }
    }
    return pts;
  }

  // --------------------------- 粒子系统 ---------------------------------
  function buildParticlePool(n) {
    starTexture = starTexture || createStarTexture();
    state.pool = new Array(n);
    state.poolMax = n;
    state.activeCount = 0;
    for (let i = 0; i < n; i++) {
      const s = new PIXI.Sprite(starTexture);
      s.anchor.set(0.5);
      const sizePx = randRange(CONFIG.particleSize[0], CONFIG.particleSize[1]);
      const texW = starTexture.width || 32;
      const sc = sizePx / texW;
      s.scale.set(sc);
      s.alpha = 0;
      s.tint = CONFIG.particleColors[0];
      s.visible = false;

      // 运动属性
      s.vx = 0; s.vy = 0;
      s.ax = 0; s.ay = 0;

      // 入场属性
      s.sx = 0; s.sy = 0; // 起点
      s.tx = 0; s.ty = 0; // 目标
      s.t = 0; s.tDur = 1; s.backS = 1.7; // back.out 参数

      // 漂移
      s.dx = 0; s.dy = 0; s.dLife = 0;

      // 散场
      s.life = 0; // 剩余寿命

      textLayer.addChild(s);
      state.pool[i] = s;
    }

    // 主循环
    if (!app.ticker.started) app.ticker.start();
  }

  function activateCount(targetCount) {
    state.activeCount = Math.min(targetCount, state.poolMax);
    for (let i = 0; i < state.poolMax; i++) {
      const s = state.pool[i];
      const vis = (i < state.activeCount);
      s.visible = vis;
      if (!vis) s.alpha = 0;
    }
  }

  function assembleToWord(index, restart = false) {
    const anchors = state.anchors[index] || [];
    const count = Math.min(anchors.length, state.poolMax);
    activateCount(count);

    // 为每个粒子设置目标与入场参数
    for (let i = 0; i < count; i++) {
      const s = state.pool[i];
      const a = anchors[i];
      // 入场起点：若从散场而来则沿用当前位置，否则从屏幕外随机点
      if (!restart && state.phase === 'idle' && s.alpha <= 0.01) {
        if (state.incoming && !state.incomingUsed && state.incoming.length) {
          const p = state.incoming[i % state.incoming.length];
          const jitter = 4.0;
          s.sx = p.x + randRange(-jitter, jitter);
          s.sy = p.y + randRange(-jitter, jitter);
          s.x = s.sx; s.y = s.sy;
        } else {
          // 从四面八方随机
          const side = Math.floor(Math.random() * 4);
          if (side === 0) { s.sx = -state.cx - 40; s.sy = randRange(-state.cy, state.cy); }
          else if (side === 1) { s.sx = state.cx + 40; s.sy = randRange(-state.cy, state.cy); }
          else if (side === 2) { s.sx = randRange(-state.cx, state.cx); s.sy = -state.cy - 40; }
          else { s.sx = randRange(-state.cx, state.cx); s.sy = state.cy + 40; }
          s.x = s.sx; s.y = s.sy;
        }
      } else {
        s.sx = s.x; s.sy = s.y;
      }
      s.tx = a.x; s.ty = a.y;
      s.t = 0;
      s.tDur = randRange(CONFIG.enterDur[0], CONFIG.enterDur[1]);
      s.backS = randRange(CONFIG.enterOvershoot[0], CONFIG.enterOvershoot[1]);
      s.alpha = randRange(CONFIG.particleAlpha[0], CONFIG.particleAlpha[1]);
      s.vx = s.vy = 0;
      s.life = 0;
      s.visible = true;
    }

    // 遮罩与聚焦（按开关）
    if (FEATURES.OCCLUDER) {
      const O = state.occluder;
      if (O && (O.maskMode === 'text')) {
        O.currentWord = state.words[index] || '';
        updateOccluderTextMask(O.currentWord);
      } else if (O) {
        O.maskMode = 'ellipse';
      }
      updateOccluderForAnchors(anchors);
      showOccluder(true);
    }

    // 背光光晕：对齐锚点包围盒
    if (FEATURES.HALO) {
      updateHaloForAnchors(anchors);
      showHalo(true);
    }

    // 确保前景文本层处于满亮度
    try { textLayer.alpha = 1.0; } catch (_) {}
    // 跑马灯整体淡出以让位（按开关，保留明显可见度）
    if (FEATURES.MARQUEE) {
      try { gsap.to(marqueeLayer, { duration: 0.28, alpha: 1.0, ease: 'power2.out' }); } catch (_) {}
      // 若未启用遮罩，确保不进行中心洞区裁剪
      if (!FEATURES.OCCLUDER) { try { state.marquee.hole = null; } catch (_) {} }
    }

    // 词组切换后同步一次，并使用过渡动画
    if (FEATURES.MARQUEE) { syncMarqueeHole(40, 40, true); }

    state.phase = 'entering';
    // 首次使用到 incoming 后标记，避免重复使用
    if (state.incoming && !state.incomingUsed) state.incomingUsed = true;
  }

  function beginScatter() {
    // 设置散场速度与寿命
    const count = state.activeCount;
    for (let i = 0; i < count; i++) {
      const s = state.pool[i];
      const ang = Math.atan2(s.y, s.x); // 从中心放射
      const jitter = deg2rad(randRange(CONFIG.scatterAngleJitterDeg[0], CONFIG.scatterAngleJitterDeg[1])) * (Math.random() < 0.5 ? -1 : 1);
      const a = ang + jitter;
      const spd = randRange(CONFIG.scatterSpeed[0], CONFIG.scatterSpeed[1]);
      s.vx = Math.cos(a) * spd;
      s.vy = Math.sin(a) * spd;
      s.life = CONFIG.scatterDur;
      // 清空入场参数
      s.t = 0; s.tDur = 0;
    }
    state.phase = 'scattering';
    state.scatterT = 0;
    // 隐藏软遮罩（按开关）
    if (FEATURES.OCCLUDER) showOccluder(false);
    // 隐藏光晕（按开关）
    if (FEATURES.HALO) showHalo(false);
    // 跑马灯恢复（按开关）
    if (FEATURES.MARQUEE) { try { gsap.to(marqueeLayer, { duration: 0.28, alpha: 1.0, ease: 'power2.out' }); } catch (_) {} }
  }

  // --------------------------- 软遮罩 ------------------------------------
  function ensureOccluder() {
    const O = state.occluder;
    if (!O) return;
    if (!O.fog) {
      const fog = new PIXI.Sprite(state.marquee.whiteTex || createWhiteTexture());
      fog.tint = 0x000000;
      fog.blendMode = PIXI.BLEND_MODES.MULTIPLY;
      fog.alpha = 0.0;
      fog.position.set(0, 0);
      fog.width = state.width; fog.height = state.height;
      occluderLayer.addChild(fog);
      O.fog = fog;
    }
    if (!O.mask) {
      const tex = createRadialMaskTexture(O.baseSize || 512);
      const mask = new PIXI.Sprite(tex);
      mask.anchor.set(0.5);
      occluderLayer.addChild(mask);
      O.mask = mask;
      O.fog.mask = mask;
      // 若已有 DOF 覆盖精灵，则共用同一遮罩
      if (state.dof && state.dof.sprite) {
        state.dof.sprite.mask = mask;
      }
    }
  }

  function resizeOccluder() {
    const O = state.occluder; if (!O || !O.fog) return;
    O.fog.width = state.width; O.fog.height = state.height;
    // 尺寸变化后重建字形遮罩（仅当 text 模式启用时）
    if (O && O.currentWord && (O.maskMode === 'text')) updateOccluderTextMask(O.currentWord);
  }

  function createRadialMaskTexture(size) {
    const s = Math.max(16, size|0);
    const c = document.createElement('canvas'); c.width = s; c.height = s;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(s/2, s/2, 0, s/2, s/2, s/2);
    g.addColorStop(0.00, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.60, 'rgba(255,255,255,0.70)');
    g.addColorStop(1.00, 'rgba(255,255,255,0.00)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    const tex = PIXI.Texture.from(c);
    if (tex.baseTexture) tex.baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR;
    return tex;
  }

  // 生成位移贴图：以 128 为中性灰，红/绿通道轻微抖动用于 DisplacementFilter
  function createDisplacementMapTexture(size) {
    const s = Math.max(16, size | 0);
    const c = document.createElement('canvas'); c.width = s; c.height = s;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const i = (y * s + x) * 4;
        // 以 128 为基准，加入 -18~+18 的轻微随机扰动
        const j = Math.floor(randRange(-18, 18));
        let r = 128 + j, g = 128 - j; // 互补扰动，形成立体感
        if (r < 0) r = 0; if (r > 255) r = 255;
        if (g < 0) g = 0; if (g > 255) g = 255;
        img.data[i + 0] = r;   // R → x 偏移
        img.data[i + 1] = g;   // G → y 偏移
        img.data[i + 2] = 128; // B 保持中性
        img.data[i + 3] = 255; // A
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = PIXI.Texture.from(c);
    if (tex.baseTexture) tex.baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR;
    return tex;
  }

  function updateOccluderForAnchors(anchors) {
    ensureOccluder();
    const O = state.occluder; if (!O || !O.mask) return;
    if (!anchors || !anchors.length) { showOccluder(false); return; }
    let minX =  1e9, maxX = -1e9, minY =  1e9, maxY = -1e9;
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      if (a.x < minX) minX = a.x; if (a.x > maxX) maxX = a.x;
      if (a.y < minY) minY = a.y; if (a.y > maxY) maxY = a.y;
    }
    const cx = state.cx + (minX + maxX) * 0.5;
    const cy = state.cy + (minY + maxY) * 0.5;
    const padX = (maxX - minX) * 0.35 + 40;
    const padY = (maxY - minY) * 0.35 + 40;
    const w = Math.max(140, (maxX - minX) + padX);
    const h = Math.max(140, (maxY - minY) + padY);
    // ellipse 模式下才移动/缩放遮罩。text 模式使用全屏贴图
    if ((O.maskMode || 'ellipse') === 'ellipse') {
      O.mask.position.set(cx, cy);
      const base = O.baseSize || 512;
      O.mask.scale.set(w / base, h / base);
    }
    // 同步给跑马灯动态避让区域（屏幕坐标）
    state.marquee.hole = { xMin: cx - w/2, xMax: cx + w/2, yMin: cy - h/2, yMax: cy + h/2 };
  }

  // 用当前词生成“字形感知”的全文屏遮罩贴图（白=可见，黑=不可见）
  function createTextMaskTextureForWord(text) {
    const w = Math.max(1, Math.floor(state.width));
    const h = Math.max(1, Math.floor(state.height));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const fontStack = '500 48px "SF Pro Rounded", "MiSans", "HarmonyOS Sans SC", "Alibaba PuHuiTi", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    // 动态字号：与锚点生成一致的自适应
    const measure = (fs) => { ctx.font = `500 ${fs}px ${fontStack.slice(5)}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; return ctx.measureText(text).width; };
    let lo = 16, hi = Math.floor(Math.min(state.width, state.height) * 0.36), best = Math.floor(Math.min(state.width, state.height) * 0.24);
    for (let k = 0; k < 18; k++) { const mid = Math.floor((lo + hi) / 2); const w0 = measure(mid); if (w0 > state.width * 0.72) { hi = mid - 1; } else { best = mid; lo = mid + 1; } }
    ctx.font = `500 ${best}px ${fontStack.slice(5)}`;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    // 模糊羽化边缘
    ctx.filter = 'blur(8px)';
    ctx.fillText(text, w / 2, h * 0.44);
    // 适度加粗描边增强遮罩
    ctx.filter = 'blur(0px)';
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1, Math.floor(best * 0.03));
    ctx.strokeText(text, w / 2, h * 0.44);
    const tex = PIXI.Texture.from(c);
    if (tex.baseTexture) tex.baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR;
    return tex;
  }

  function updateOccluderTextMask(word) {
    ensureOccluder();
    const O = state.occluder; if (!O || !O.mask) return;
    try {
      const tex = createTextMaskTextureForWord(String(word || ''));
      // 替换遮罩贴图为全文屏字形遮罩
      if (O.mask.texture && O.mask.texture !== tex) {
        try { O.mask.texture.destroy(true); } catch(_){}
      }
      O.mask.texture = tex;
      O.mask.position.set(0, 0);
      O.mask.anchor.set(0, 0);
      O.mask.scale.set(1, 1);
      O.maskMode = 'text';
    } catch(_) { /* 忽略生成失败，保持原椭圆遮罩 */ }
  }

  function showOccluder(show) {
    ensureOccluder();
    const O = state.occluder; if (!O || !O.fog) return;
    const target = show ? (O.alphaTarget || 0.55) : 0.0;
    gsap.to(O.fog, { duration: 0.28, alpha: target, ease: 'power2.out' });
  }

  // --------------------------- DOF 叠加 ----------------------------------
  function dofInit() {
    const D = state.dof; if (!D) return;
    // 资源
    dofResize();
    // 覆盖精灵
    if (!D.sprite) {
      D.sprite = new PIXI.Sprite(D.rtBlur);
      D.sprite.alpha = 0.25; // 更轻柔的 DOF 覆盖，避免中心发黑
      // 默认使用与遮罩层同一遮罩（若存在）
      if (state.occluder && state.occluder.mask) D.sprite.mask = state.occluder.mask;
      occluderLayer.addChildAt(D.sprite, 0); // 位于遮罩层底部
    } else {
      D.sprite.texture = D.rtBlur;
      D.sprite.width = state.width; D.sprite.height = state.height;
    }
    // 位移贴图与过滤器
    if (!D.dispMap) {
      const tex = createDisplacementMapTexture(192);
      D.dispSprite = new PIXI.Sprite(tex);
      D.dispSprite.position.set(0, 0);
      D.dispSprite.width = state.width; D.dispSprite.height = state.height;
      D.dispSprite.alpha = 0.0; // 不可见但用于采样
      occluderLayer.addChildAt(D.dispSprite, 0);
      D.dispFilter = new PIXI.filters.DisplacementFilter(D.dispSprite);
      D.dispFilter.scale.x = 3; D.dispFilter.scale.y = 3; // 轻微折射
    }
    if (!D.colorFilter) {
      D.colorFilter = new PIXI.filters.ColorMatrixFilter();
      D.colorFilter.desaturate(0.25); // 轻微去饱和
      D.colorFilter.brightness(1.0, false); // 不压暗，避免中心黑块感
    }
    D.sprite.filters = [D.dispFilter, D.colorFilter];
    // 首帧构建
    dofRebuildSnapshot();
  }

  function dofResize() {
    const D = state.dof; if (!D) return;
    const w = Math.max(1, Math.floor(state.width * D.resolution));
    const h = Math.max(1, Math.floor(state.height * D.resolution));
    try { D.rtBlur && D.rtBlur.destroy(true); } catch(_){}
    D.rtBlur = PIXI.RenderTexture.create({ width: w, height: h, resolution: 1 });
    if (!D.blurFilter) {
      D.blurFilter = new PIXI.filters.BlurFilter();
      D.blurFilter.blur = 28; // 更重的模糊
      D.blurFilter.quality = 3;
      D.blurFilter.repeatEdgePixels = true;
    }
    if (D.sprite) {
      D.sprite.texture = D.rtBlur;
      D.sprite.width = state.width; D.sprite.height = state.height;
    }
  }

  function dofRebuildSnapshot() {
    const D = state.dof; if (!D) return;
    // 暂时隐藏不应进入快照的层（文字/流星/遮罩自身）
    const visText = textLayer.visible, visMeteor = meteorLayer.visible, visOcc = occluderLayer.visible, visHalo = haloLayer.visible;
    textLayer.visible = false; meteorLayer.visible = false; occluderLayer.visible = false; haloLayer.visible = false;
    try {
      // 抓取整个舞台（此时仅剩 bg + marquee 生效）
      const tex = app.renderer.generateTexture(app.stage, { resolution: 1, scaleMode: PIXI.SCALE_MODES.LINEAR });
      const spr = new PIXI.Sprite(tex);
      spr.filters = [D.blurFilter];
      app.renderer.render(spr, D.rtBlur, true);
      spr.destroy({ children: true, texture: true, baseTexture: true });
    } catch(_) { /* 忽略 */ }
    // 还原可见性
    textLayer.visible = visText; meteorLayer.visible = visMeteor; occluderLayer.visible = visOcc; haloLayer.visible = visHalo;
  }

  function dofUpdate(dt) {
    const D = state.dof; if (!D) return;
    D.timeAcc += dt;
    if (D.timeAcc >= D.updateInterval) {
      D.timeAcc = 0;
      dofRebuildSnapshot();
    }
  }

  // 主更新
  app.ticker.add(() => {
    const dt = app.ticker.deltaMS / 1000;
    state.time += dt;
    state.breatheTime += dt;

    // 背景动画（星云漂移+星点闪烁）
    updateBackground(dt);
    // 毛玻璃竖排短语（按开关）
    if (FEATURES.MARQUEE) marqueeUpdate(dt);
    // 高阶 DOF 叠加（按开关）
    if (FEATURES.DOF) dofUpdate(dt);

    const count = state.activeCount;

    if (state.phase === 'entering') {
      let allDone = true;
      for (let i = 0; i < count; i++) {
        const s = state.pool[i];
        s.t += dt;
        const t = clamp01(s.t / Math.max(0.0001, s.tDur));
        const e = easeOutBack(t, s.backS);
        s.x = s.sx + (s.tx - s.sx) * e;
        s.y = s.sy + (s.ty - s.sy) * e;
        if (t < 1) allDone = false;
        // 微小抖动清零
        s.dx = 0; s.dy = 0; s.dLife = 0;
      }
      if (allDone) {
        state.phase = 'stable';
      }
    }

    if (state.phase === 'stable') {
      // 容器呼吸（±2%）
      const k = 1 + CONFIG.breatheAmplitude * Math.sin((Math.PI * 2 * state.breatheTime) / CONFIG.breathePeriod);
      textLayer.scale.set(k);

      // 极小比例的粒子做 1~2px 的慢速漂移
      for (let i = 0; i < count; i++) {
        const s = state.pool[i];
        if (s.dLife <= 0 && Math.random() < CONFIG.driftPickRatio) {
          s.dx = randRange(-CONFIG.driftMax, CONFIG.driftMax);
          s.dy = randRange(-CONFIG.driftMax, CONFIG.driftMax);
          s.dLife = CONFIG.driftLife;
        }
        if (s.dLife > 0) {
          const k2 = s.dLife / CONFIG.driftLife; // 1->0
          const ease = k2 * (2 - k2);
          s.x = s.tx + s.dx * (1 - ease);
          s.y = s.ty + s.dy * (1 - ease);
          s.dLife -= dt;
          if (s.dLife < 0) s.dLife = 0;
        } else {
          s.x = s.tx; s.y = s.ty;
        }
      }
    }

    if (state.phase === 'scattering') {
      state.scatterT += dt;
      const life = CONFIG.scatterDur;
      for (let i = 0; i < count; i++) {
        const s = state.pool[i];
        if (s.life > 0) {
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.life -= dt;
          s.alpha = Math.max(0, s.alpha - dt / life);
          if (s.life <= 0) { s.visible = false; s.alpha = 0; }
        }
      }
      if (state.scatterT >= life) {
        // 散场结束
        for (let i = 0; i < count; i++) {
          const s = state.pool[i];
          s.visible = false; s.alpha = 0;
        }
        state.phase = 'idle';
        state.activeCount = 0;
      }
    }
  });

  // --------------------------- 序列控制 ---------------------------------
  function playSequence() {
    clearAllTimers();
    state.toFireworksSent = false;
    state.wordIndex = -1;
    playNext();
  }

  function playNext() {
    clearAllTimers();
    state.wordIndex++;
    if (state.wordIndex >= state.words.length) return; // 序列结束（等待最后停留阶段回调去触发 toFireworks）

    assembleToWord(state.wordIndex);

    // 入场结束 -> 停留 -> 散场 -> 下一词
    const isLast = (state.wordIndex === state.words.length - 1);
    const holdRange = isLast ? CONFIG.holdDurLast : CONFIG.holdDur;

    // 轮询等待进入 stable 阶段再开始计时（仅使用本地计时器）
    function loop() {
      if (state.phase === 'stable') {
        // 稳定后同步孔洞，确保中心前景区域干净
        if (FEATURES.MARQUEE) syncMarqueeHole();
        // 基于字数计算停留时长（带轻微随机抖动），更符合阅读节奏
        let hold = computeHoldTime(state.words[state.wordIndex], isLast);
        // 与原范围取交集并加入±8%轻微抖动
        hold = Math.max(holdRange[0], Math.min(holdRange[1], hold)) * (0.92 + Math.random() * 0.16);
        clearTimer('hold');
        timers.hold = gsap.delayedCall(hold, () => {
          if (isLast && !state.toFireworksSent) {
            state.toFireworksSent = true;
            try { document.dispatchEvent(new CustomEvent('toFireworks')); } catch (_) {}
          }
          beginScatter();
          clearTimer('next');
          timers.next = gsap.delayedCall(CONFIG.scatterDur + 0.02, playNext);
        });
      } else {
        clearTimer('waitStable');
        timers.waitStable = gsap.delayedCall(0.06, loop);
      }
    }
    clearTimer('waitStable');
    timers.waitStable = gsap.delayedCall(0.06, loop);
  }

  // 交互：停留期点击可提前散场（可选）
  window.addEventListener('pointerdown', () => {
    if (state.phase === 'stable') {
      // 仅清除与词组阶段相关的本地计时器，不影响流星系统
      clearAllTimers();
      const isLast = (state.wordIndex === state.words.length - 1);
      if (isLast && !state.toFireworksSent) {
        state.toFireworksSent = true;
        try { document.dispatchEvent(new CustomEvent('toFireworks')); } catch (_) {}
      }
      beginScatter();
      clearTimer('next');
      timers.next = gsap.delayedCall(CONFIG.scatterDur + 0.02, playNext);
    }
  }, { passive: true });

  // ---------------------- 页面二→页面三 串联 -----------------------
  document.addEventListener('toFireworks', () => {
    // 稍等散场结束再跳转，避免生硬切换
    const delay = (CONFIG.scatterDur || 0.42) + 0.02;
    gsap.delayedCall(delay, () => {
      try {
        if (window.parent && window.parent !== window) {
          const search = window.location.search || '';
          window.parent.postMessage({ type: 'arrebol:navigate', to: 'page3', search, fireworks: 1 }, '*');
          return;
        }
      } catch (_) {}
      try {
        const next = new URL('../page3/index.html', window.location.href);
        const sp = new URLSearchParams(window.location.search);
        sp.set('fireworks', '1'); // 进入即触发一段密集烟花
        next.search = '?' + sp.toString();
        window.location.href = next.toString();
      } catch (_) {
        const qs = window.location.search;
        const sep = qs && qs.length > 0 ? '&' : '?';
        window.location.href = '../page3/index.html' + (qs || '') + sep + 'fireworks=1';
      }
    });
  });

  // --------------------------- 流星系统 ---------------------------------
  const meteorPool = [];
  let meteorTexture = null;

  function createMeteorTexture() {
    // 生成一张带渐变且上下缘收敛（非矩形硬边）的流星纹理（宽 256，高 48）
    const w = 256, h = 48;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    // 先画整幅高度的水平渐变，然后用 destination-in 做垂直渐隐，避免矩形感
    const g = ctx.createLinearGradient(0, h/2, w, h/2);
    g.addColorStop(0.00, 'rgba(255,255,255,0)');
    g.addColorStop(0.60, 'rgba(190,225,255,0.25)');
    g.addColorStop(0.85, 'rgba(180,235,255,0.45)');
    g.addColorStop(1.00, 'rgba(255,255,255,0.95)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // 垂直方向做上下渐隐，形成收窄的羽化尾迹
    ctx.globalCompositeOperation = 'destination-in';
    const vg = ctx.createLinearGradient(0, 0, 0, h);
    vg.addColorStop(0.00, 'rgba(0,0,0,0)');
    vg.addColorStop(0.25, 'rgba(0,0,0,1)');
    vg.addColorStop(0.75, 'rgba(0,0,0,1)');
    vg.addColorStop(1.00, 'rgba(0,0,0,0)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';

    // 头部光斑
    const r = h * 0.38;
    const cx = w - r - 2, cy = h / 2;
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    rg.addColorStop(0, 'rgba(255,255,255,1)');
    rg.addColorStop(0.5, 'rgba(255,255,255,0.5)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    return PIXI.Texture.from(c);
  }

  function spawnMeteor() {
    // 确保有发光贴图（复用粒子星点的径向渐变作为头部与尾段）
    starTexture = starTexture || createStarTexture();
    if (starTexture.baseTexture) starTexture.baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR;

    // 选择景深层
    const pick = Math.random();
    const wFar = CONFIG.meteorLayers.far.weight;
    const wMid = CONFIG.meteorLayers.mid.weight;
    let layerKey = 'near';
    if (pick < wFar) layerKey = 'far';
    else if (pick < wFar + wMid) layerKey = 'mid';
    const L = CONFIG.meteorLayers[layerKey];

    // 轨迹：多来自右上向左下，也允许偶发反向
    const fromRightTop = Math.random() < 0.82;
    const margin = 40;
    let x0, y0, x1, y1;
    if (fromRightTop) {
      x0 = state.width + margin; y0 = randRange(-margin, state.height * 0.35);
      x1 = -margin; y1 = randRange(state.height * 0.55, state.height + margin);
    } else {
      x0 = -margin; y0 = randRange(-margin, state.height * 0.3);
      x1 = state.width + margin; y1 = randRange(state.height * 0.6, state.height + margin);
    }

    // 方向与速度
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const spd = randRange(CONFIG.meteorSpeed[0], CONFIG.meteorSpeed[1]) * L.speed;
    const life = len / spd; // 通过全程时长

    // 尾迹长度与厚薄
    const tail = randRange(L.tail[0], L.tail[1]);
    const segCount = Math.max(5, Math.floor(tail / 40));
    const segStep = tail / segCount;

    // 构建流星为一个容器，包含头部 + 多段尾迹发光片
    const m = new PIXI.Container();
    m.alpha = randRange(L.alpha[0], L.alpha[1]);
    m.position.set(x0, y0);
    m.rotation = Math.atan2(uy, ux);

    // 头部（更亮更大）
    const head = new PIXI.Sprite(starTexture);
    head.anchor.set(0.5);
    head.blendMode = PIXI.BLEND_MODES.ADD;
    const headSize = 28 * L.scaleY; // 基础像素单位
    const texW = starTexture.width || 32;
    const headScale = headSize / texW;
    head.scale.set(headScale * 1.3, headScale * 1.3 * L.scaleY);
    m.addChild(head);

    // 尾迹段（若干个椭圆发光片，沿 -x 方向排布，越远越透明/越小）
    for (let i = 1; i <= segCount; i++) {
      const seg = new PIXI.Sprite(starTexture);
      seg.anchor.set(0.5);
      seg.blendMode = PIXI.BLEND_MODES.ADD;
      const t = i / segCount; // 0->1 from near-head to tail end
      const fade = 1 - t; // 近亮远暗
      const sx = headScale * (1.0 + 2.2 * fade) * (tail / 160); // 拉长
      const sy = headScale * L.scaleY * (0.68 + 0.32 * fade);
      seg.scale.set(sx, sy);
      seg.alpha = 0.85 * fade * fade; // 二次衰减
      seg.position.set(-i * segStep, 0);
      m.addChild(seg);
    }

    // 放入对应景深层
    if (layerKey === 'far') meteorFar.addChild(m);
    else if (layerKey === 'mid') meteorMid.addChild(m);
    else meteorNear.addChild(m);

    // 流星期间暗一点文字
    gsap.to(textLayer, { duration: 0.12, alpha: CONFIG.meteorDimText, ease: 'power1.out' });

    // 飞行动画
    gsap.to(m, {
      duration: life,
      x: x1,
      y: y1,
      ease: 'none',
      onComplete: () => {
        if (m.parent) m.parent.removeChild(m);
        m.destroy({ children: true, texture: false, baseTexture: false });
        gsap.to(textLayer, { duration: 0.24, alpha: 1.0, ease: 'power1.out' });
      }
    });
  }

  function scheduleNextMeteor() {
    const delay = randRange(CONFIG.meteorInterval[0], CONFIG.meteorInterval[1]);
    gsap.delayedCall(delay, () => {
      spawnMeteor();
      // 偶发第二颗，形成群感
      if (Math.random() < 0.4) {
        const offset = randRange(0.12, 0.35);
        gsap.delayedCall(offset, () => spawnMeteor());
      }
      scheduleNextMeteor();
    });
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
  }

  function wait(ms) { return new Promise(res => setTimeout(res, ms)); }
  function randRange(a, b) { return a + Math.random() * (b - a); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function deg2rad(d) { return d * Math.PI / 180; }
  function easeOutBack(t, s) { const c1 = s; const c3 = c1 + 1; const x = t - 1; return 1 + c3 * x * x * x + c1 * x * x; }
  function pickWeighted(items, weights) {
    const sum = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * sum;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }

  // 基于字数的停留时长评估（中文权重 1.0，非中文约 0.6）
  function computeHoldTime(text, isLast) {
    const t = (text == null ? '' : String(text));
    const cjk = (t.match(/[\u3400-\u9FFF]/g) || []).length;
    const non = t.replace(/[\u3400-\u9FFF]/g, '').replace(/\s+/g, '');
    const latin = non.length;
    const eff = cjk + latin * 0.6;
    const tun = isLast ? CONFIG.holdTuning.last : CONFIG.holdTuning.normal;
    let dur = tun.base + eff * tun.perChar;
    if (t.length <= 4) dur *= 0.95;
    if (t.length >= 16) dur *= 1.08;
    return Math.max(tun.min, Math.min(tun.max, dur));
  }
  function getQueryParam(key) {
    try { const url = new URL(window.location.href); return url.searchParams.get(key); } catch (_) { return null; }
  }
})();
