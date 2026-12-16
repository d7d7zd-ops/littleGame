# Molten Magi — CrazyGames 上架提交清单

本文档汇总上架所需的一切：打包步骤、合规自检结果（每项写明验证方式）、商店文案、封面图，以及只能在平台上完成的人工检查项。

## 1. 打包

```bash
npm install
```

```bash
npm run package
```

产物为仓库根目录的 `molten-magi.zip`：`index.html` 位于 zip 根目录，另含 `assets/` 下的 1 个 JS 和 1 个 CSS 文件。上传方式为 CrazyGames 开发者后台的 **HTML5** 类型。

| 指标 | 数值 | 要求 |
|---|---|---|
| 首包总大小 | 约 754 KB（zip 约 199 KB） | 目标 < 5 MB，硬上限 20 MB |
| 请求数 | 4 个（页面 + JS + CSS + SDK） | 只请求 CrazyGames SDK 这一个外部域名 |
| 美术与音频资源文件 | 0 个（全部程序化生成）；另含 2 个字体文件，共 65 KB | — |

## 2. 合规自检

✅ 表示已用自动化脚本或测试验证；⚠️ 表示必须在 CrazyGames 平台上人工确认。

| 要求 | 状态 | 实现与验证方式 |
|---|---|---|
| 加载 SDK v3 并先 `init()` | ✅ | `index.html` 引入 `crazygames-sdk-v3.js`；`main.ts` 先 `await platform.init()` 再创建游戏 |
| `loadingStart/Stop` | ✅ | 包裹程序化纹理和场景的生成过程（`main.ts`） |
| `gameplayStart/Stop` | ✅ | 由 `Game.syncGameplayEvent()` 统一管理。只在回合进行中、且未暂停、未切后台、未播广告时发送 start，其余情况都发 stop |
| 中插广告只在自然断点 | ✅ | 第 2、4 回合结束后、商店打开前（`Game.maybeMidgameAd`）。流程脚本已验证，测试时用模拟广告 |
| 激励视频由玩家主动触发 | ✅ | 主菜单 "Free Relic" 按钮；只有广告完整播完才发放奖励，失败或无广告时不发 |
| 广告期间静音并暂停 | ✅ | `onAdStart` 暂停模拟和渲染循环、音频静音；`onAdEnd` 恢复。流程脚本断言了广告中静音、广告后取消静音 |
| 遵守平台静音设置 | ⚠️ | 读取 `SDK.game.settings.muteAudio` 并监听 `addSettingsChangeListener`；这两个是可选 API，需在平台上确认生效 |
| 不接入其它广告或统计网络 | ✅ | 网络审计只有 localhost 和 `sdk.crazygames.com` 两个域名 |
| 页面不随按键滚动 | ✅ | Space、方向键、Tab 等均 `preventDefault`；自动化测试中 `scrollY` 保持 0 |
| 屏蔽画布右键菜单 | ✅ | `contextmenu` 默认行为被阻止（已自动验证）；右键用于引力钩 |
| 任意 iframe 尺寸自适应 | ✅ | 1280×720 和 800×450 两种尺寸下完整流程均通过；DPR 上限 2 |
| 没有外链、外部品牌和强制全屏 | ✅ | 代码中没有任何外部链接，全屏交给平台 |
| 切到后台时暂停 | ✅ | `visibilitychange` 时暂停并静音 |
| 云存档 | ✅ / ⚠️ | 通过 `SDK.data` 存档，无 SDK 时用 localStorage 兜底；存档损坏时回到默认值（有单元测试）。真实云同步需在平台上确认 |
| 音频不自动播放 | ✅ | `AudioContext` 在首次点击或按键时才创建 |
| 点击 Play 后 3 秒内开打 | ✅ | 2.2 秒倒计时后即可操作 |
| 性能 | ✅ | 每帧模拟和场景更新的 CPU 开销约 0.3 毫秒，约 350 次 draw call；分 High、Medium、Low、Auto 四档画质，按帧率自动降档 |
| 仅英文，无聊天或 UGC | ✅ | — |
| 名称、美术、音频原创 | ✅ | 美术和音频全部程序化生成。唯一的第三方资源是两款 SIL OFL 开源字体（Cinzel、Nunito），授权文本随包附在 `licenses/` 目录 |
| 移动端 | — | 本作为桌面端键鼠游戏，提交时只勾选 Desktop |
| 调试钩子不暴露 | ✅ | `window.__wb` 只在 URL 带 `manual`、`bots` 或 `debug` 参数时存在 |

### 必须在平台上人工完成

1. 在开发者后台的预览或测试环境中跑一整场：
   - 确认中插广告和激励广告能真实播放。
   - 确认播放期间无声，结束后游戏能恢复。
   - 确认 "Free Relic" 在没有广告可播时的表现。
2. 切换平台的静音开关，确认游戏声音跟随变化。
3. 登录 CrazyGames 账号后打一场，再换浏览器登录，确认段位、精华和皮肤已同步。
4. 用中端笔记本、Chrome 跑一局（Auto 画质），确认帧率稳定在 60 fps。
5. 录制 15–20 秒静音预览视频（见第 4 节）。

## 3. 商店文案

- **Title:** Molten Magi
- **Category:** Action → Arena（备选 Battle / .io-like）
- **Tags:** Arena, Magic, Wizard, Physics, Knockback, Roguelite, Battle Royale, 3D, Singleplayer
- **Short description:** Blast rival mages into the lava! Unlock spells, upgrade your build and be the last one floating.
- **Description:**

  > Ten mages. One crumbling island. A sea of lava.
  >
  > Molten Magi is a physics knockback arena: every spell you land sends rivals flying, and the more damage they take, the farther they fly. Rings of the island collapse into the lava as the round goes on. Be the last one standing!
  >
  > • 6 spells: Fireball, Grip Hook, Blink, Seeker, Shield Rush, Mirror Wall
  > • 5-round matches with a shop between rounds: unlock spells and upgrade cooldown, power and range
  > • Grab runes for haste, power, wards and healing
  > • Slow-motion knockouts when you send several rivals flying at once
  > • Climb from Bronze to Archmage, unlock spell schools and collect mage skins

- **Controls:**
  - WASD / Arrow keys: Move
  - Mouse: Aim
  - Left click: Fireball
  - Right click / F: Grip Hook
  - Space / Shift: Blink
  - Q: Seeker
  - E: Shield Rush
  - R: Mirror Wall
  - Esc: Pause

## 4. 封面与预览视频

运行以下命令，会在 `promo/` 目录输出候选图（该目录已在 .gitignore 中，不进仓库）：

```bash
npm run promo
```

- 共三种尺寸：横版 1920×1080、竖版 800×1200、方形 800×800。
- 每种尺寸分带标题 Logo（`-logo`）和不带（`-clean`）两个版本。
- 画面取自真实对局中的高光慢镜头瞬间。

请以开发者后台当前要求的尺寸为准；如有差异，修改 `scripts/promo.mjs` 里的 `SIZES` 后重新生成即可。

**预览视频建议**（15–20 秒、静音、无文字也能看懂）：

1. 用 `?bots=1` 启动全 AI 观战局，用 OBS 录制约 60 秒。
2. 剪出以下三段：一次双杀慢镜头、一次外圈崩塌把人卷入岩浆、一次火球把人从岛边轰飞。

## 5. 发布前回归

依次执行以下命令。`npm run shots` 和 `npm run flow` 需要先在另一个终端运行 `npx vite preview`，保持运行。

```bash
npm run typecheck
```

```bash
npm run lint
```

```bash
npm test
```

```bash
npm run build
```

```bash
npm run shots
```

```bash
npm run flow
```

`npm run flow` 是端到端流程检查，会以 1280×720 和 800×450 两种尺寸各跑一遍：

1. 主菜单。
2. 设置。
3. 流派。
4. 衣橱购买。
5. 激励广告领秘宝。
6. 5 回合比赛（含商店和中插广告）。
7. 结算。
8. 刷新页面后检查存档仍在。
