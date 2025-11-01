# 页面二｜粒子字样与流星（运行说明）

- **范围**：实现页面二（四个词组的“入场→停留→散场”循环，背景独立流星系统）。本页独立运行；结束时派发 `toFireworks` 事件供页面三对接。
- **技术**：PixiJS（WebGL 优先，Canvas 降级）+ GSAP 时间线。

## 运行
- 直接双击 `page2/index.html` 或使用 Live Server 打开。
- 可通过 `?name=某某` 查询参数替换第三个词组（例如：`index.html?name=小明`）。

## 词组序列与事件
- 顺序：`"真诚" → "祝愿" → "姓名" → "生日快乐"`。
- 最后一段（“生日快乐”）停留结束会派发事件：
  ```js
  document.addEventListener('toFireworks', () => {/* 进入页面三 */});
  ```

## 交互
- 停留期点击屏幕可提前进入散场，再自动进入下一词组。

## 参数调优（`page2/main.js` → `CONFIG`）
- `sampleStepPx` 字样采样步长（px）。
- `alphaThreshold` 采样阈值（0~255）。
- `targetPerWordMin/Max` 每个词组目标粒子数区间（1200~2000 建议）。
- `enterDur` 入场时长范围（s）；`enterOvershoot` 过冲强度（back.out 的 s）。
- `holdDur/holdDurLast` 停留时长范围（s）。
- `scatterDur` 散场时长；`scatterSpeed`/`scatterAngleJitterDeg` 爆散速度与角度噪声。
- `meteorInterval`/`meteorTail`/`meteorSpeed`/`meteorAlpha` 流星参数；`meteorDimText` 流星期间字样亮度降低比例。

## 性能
- 根据 `devicePixelRatio`、`navigator.deviceMemory` 调整分辨率与粒子数量。
- 使用 `ParticleContainer` 合批；避免频繁创建销毁（预建粒子池）。

## 对接
- 页面一若要复用粒子，可在进入本页时注入粒子数据进行初始化（当前实现为自建池）。
- 本页结束时发出 `toFireworks` 供页面三接手（本仓库暂未实现页面三逻辑）。
