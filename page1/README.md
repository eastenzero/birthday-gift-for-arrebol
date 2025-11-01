# 页面一｜星空建立与旋转（运行说明）

- **范围**：仅实现页面一（星空建立与旋转、引导 UI、手势触发转场与外抛效果）。未实现页面二/三。
- **技术**：PixiJS（WebGL 优先，Canvas 降级）+ GSAP 时间线。

## 运行
- 直接双击 `page1/index.html` 或在 IDE 中使用 Live Server 打开。
- 移动端建议通过本地服务器访问并在手机浏览器中预览（需同一局域网）。

## 交互
- 旋转稳定约 1.2s 后，底部出现“点击或上划”引导。
- 点击屏幕 或 上划（约 32px 阈值）触发转场：
  - 会分发事件 `page1:transition`，携带可复用的粒子数据（位置/速度/颜色/透明度）。
  - 同时执行 280–420ms 的粒子外抛淡出效果，结束后分发 `page1:transitionend`。

## 参数调优位置
- 打开 `page1/main.js`，修改 `CONFIG` 常量内参数，例如：
  - `totalMax` 粒子上限；`layerRatio` 分层比例。
  - `omega` 三层角速度（rad/s）。
  - `rampDuration`、`rotateEaseDuration` 渐入与旋转缓入时长。
  - `breatheAmplitude`（±比例）与 `breathePeriod`（秒）控制亮度呼吸。
  - `radiusStart`→`radiusEnd` 控制半径分布从 40% 渐至 80%。
  - 交互阈值 `swipeThreshold`、点击防抖 `tapDebounceMs`。

## 事件对接（供后续页面使用）
- `document.addEventListener('page1:transition', (e) => { /* e.detail.particles */ })`
- `document.addEventListener('page1:transitionend', () => { /* 清理/切场 */ })`

## 性能
- 根据 `devicePixelRatio` 与 `navigator.deviceMemory` 估算降级比例，控制粒子总量与渲染分辨率。
- 使用 `ParticleContainer` 合批渲染；每帧仅对 1% 粒子进行亚像素抖动。

## 验收对照（摘录）
- 渐入自然；旋转平稳；引导 UI 不喧宾夺主。
- 中高端 60fps，低端无明显掉帧；点击/上划均能稳定触发转场。
