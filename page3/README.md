# 页面三｜终章烟花与交互（运行说明）

- 范围：实现自动烟花表演与点击交互烟花（自底发射、在点击位置附近绽放）。
- 技术：PixiJS（WebGL 优先，Canvas 降级）+ GSAP 调度。

## 运行
- 直接用浏览器打开 `page3/index.html`，或在 IDE 中用 Live Server 预览。
- 移动端建议通过局域网访问本机服务，在手机浏览器中体验（需同网）。

## 交互
- 页面会按 1.2–2.6s 一发的节奏自动放烟花，偶发密集段。
- 点击屏幕：额外生成一枚从底部出发的火箭，顶点在点击 y 附近（±6% 屏高）绽放；节流 ≥ 400ms。

## 参数调优（`page3/main.js` → `CONFIG`）
- `g`、`drag`：重力与空气阻尼（推荐 `g: 380~520`，`drag: 0.02~0.06`）。
- `baseInterval`、`denseChance`、`denseBurst`：自动表演节奏与密集段概率/规模。
- `fragCount`、`fragSpeed`、`fragLife`：爆炸碎片数量、初速、寿命。
- `secondBurstProb`、`secondFragCount`：二次爆概率与数量。
- `rocketMinApex`、`rocketMaxApex`：自动火箭顶点高度范围（相对屏高）。
- `maxConcurrent`：同时在场烟花上限（低端机会自动降级）。
- `colors`、`blendMode`：色彩与混合模式（`additive`/`screen`）。

## 事件对接（可选）
- 监听 `toFireworks`（由页面二在最后词组散场时触发）：本页会插入一段密集表演。
  ```js
  document.dispatchEvent(new CustomEvent('toFireworks'));
  ```

## 性能
- 根据 `devicePixelRatio` 与 `navigator.deviceMemory` 估算 `perfScale`，限制并发与池大小。
- 使用对象池（火箭/碎片/尾迹），批量渲染（ParticleContainer），指数/二次衰减避免昂贵滤镜。

## 验收对照（摘录）
- 点击能稳定触发“自底发射→点击位置绽放”，无明显延迟。
- 碎片亮度随寿命自然衰减，有短尾迹，极少量二次爆。
- 中高端 60fps；低端降级平稳，视觉仍美观。
