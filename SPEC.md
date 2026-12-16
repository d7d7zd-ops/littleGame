# Molten Magi — 技术与上线规范（SPEC）

> 本文件是项目的唯一事实来源。任何实现与本文件冲突时，以本文件为准；修改规范需同步更新本文件。

## 1. 产品定位

- 平台：CrazyGames（桌面端，键鼠操作）。界面语言：**仅英文**。
- 类型：物理击飞肉鸽竞技场。8–12 名术士在逐圈崩塌的浮岛上混战，用法术把对手轰进岩浆。
- 一场比赛：5–7 回合，每回合约 45 秒；回合间进入商店用金币升级法术。
- 单机化：除玩家外全部为 AI 术士（激进贴脸 / 狙击 / 抢符文等不同性格）。点击 Play 后 3 秒内开打。

## 2. 技术栈

- TypeScript（strict）+ Vite + Three.js（WebGL2）。
- 所有美术与音频均为**程序化生成**（GLSL、CanvasTexture、WebAudio），不引入外部图片、模型、字体或音频文件。

## 3. 架构（严格解耦）

```
src/
  core/      纯 TS 确定性模拟（固定 60Hz）。严禁 import three、DOM、window、localStorage
    math/    vec2、工具函数
    spells/  法术注册表（每个法术一个模块）
    ai/      AI 术士决策
    arena.ts physics.ts world.ts config.ts types.ts events.ts rng.ts
  render/    Three.js 渲染层：只读 core 状态 + 消费 core 事件，绝不修改模拟
  input/     键鼠 → core.PlayerInput（纯数值：移动向量、瞄准点 XZ、施法按键）
  ui/        DOM 叠加层（HUD、菜单、商店、结算）
  platform/  CrazyGames SDK v3 封装（无 SDK 时安全降级为 no-op）
  game/      应用状态机（Loading → Menu → Round → Shop → Results），粘合各层
```

规则：

1. `src/core/**` 禁止依赖 `three` 与外层目录（ESLint `no-restricted-imports` 与单元测试双重把关）。
2. core 坐标系为 2D 平面 `(x, y)`，渲染层映射为 Three.js 的 `(x, 0, y)`（XZ 平面）。
3. core 通过事件队列（`cast` / `hit` / `death` / `ringWarn` / `ringCollapse` / `roundEnd` …）通知表现层。渲染层用事件做特效与镜头震动。
4. 模拟以固定步长运行，渲染层用 `alpha` 在上一帧与当前帧之间插值。
5. 给定相同的 seed 与输入，模拟结果必须完全一致（种子 RNG：mulberry32）。

## 4. CrazyGames 上线红线

| 项 | 要求 |
|---|---|
| SDK | 加载 `https://sdk.crazygames.com/crazygames-sdk-v3.js`。先 `SDK.init()`，再调用其它接口 |
| 加载事件 | 程序化资源生成期间：`loadingStart()` → `loadingStop()` |
| 游戏事件 | 回合开打：`gameplayStart()`。商店、暂停、菜单、广告期间：`gameplayStop()` |
| 广告 | 只用 CrazyGames SDK 广告。中插（midgame）只在自然断点（每 2 回合的商店）。激励视频必须由玩家主动选择（开局秘宝） |
| 广告期间 | 静音全部音频并暂停模拟。广告结束后恢复 |
| 其它网络 | 不接入任何其它广告或统计网络。除 SDK 外不发起外部请求 |
| 包体 | 首包目标 < 5 MB，硬上限 20 MB |
| 画面尺寸 | iframe 内任意尺寸自适应（16:9 优先，≥ 800×450 可玩）。DPR 上限 2 |
| 键鼠 | 对 Space、方向键、Tab 调用 `preventDefault`，防止页面滚动。画布屏蔽右键菜单 |
| 外链与品牌 | 不放外部链接，不出现其它平台品牌，不强制全屏（全屏由平台提供） |
| 可见性 | `visibilitychange` 隐藏时暂停 |
| 存档 | 使用 SDK `data` 模块，`localStorage` 兜底 |
| 性能 | 中端笔记本 60fps。画质分级（低档关闭 bloom 和阴影），按帧率自动降档 |
| 内容 | 仅英文，无聊天或 UGC。名称、美术、音频全部原创 |

## 5. 视觉标准

- 风格：高对比度风格化低模（flat-shaded stylized low-poly）。ACESFilmic 色调映射，sRGB 输出，Bloom 后处理。
- 光照：
  - 冷色暗月光作为主光。
  - Hemisphere 光：天空暗蓝，地面强橙。
  - 底部橙红岩浆 Rim 光。
  - 法术核心为高饱和自发光（HDR > 1，触发 bloom）。
- 岩浆：自定义 GLSL，多层 domain-warped FBM 流动。暗红冷却结壳，亮金裂缝脉冲。
- 浮岛：4 圈同心可崩塌石环，带厚度和倒角，边缘有符文光带（预警时变红闪烁）。表面用程序化 CanvasTexture（石砖、裂纹、符文浮雕）。
- 术士：「无四肢悬浮兜帽术士」，包括：
  - 歪斜尖帽。
  - 多层摆动斗篷。
  - 兜帽暗面内嵌发光双眼。
  - 身旁悬浮的发光晶体法杖。
  - 脚底阵营法阵。
  - 移动时前倾飘浮，被击飞时夸张翻滚加抛物线。
- 每个含渲染改动的阶段，都需用 Playwright 截图自查构图、亮度和对比度，至少迭代 1–2 轮。

## 6. 玩法规则（核心数值见 `src/core/config.ts`）

- 击退：`impulse = base × (1 + damageTaken × knockbackScale)`。受伤越多飞得越远。被击中后进入短暂失控（tumble）。
- 岩浆：脱离地面持续掉血，HP 归零即淘汰。
- 缩圈：外环先预警 3 秒，再崩塌。每约 11 秒崩一圈，最内圈永不崩塌。
- 回合结束：只剩一人，或时间到（按存活与伤害结算）。

## 6.1 法术与按键（阶段 2）

| 法术 | 按键 | 效果 | 冷却 |
|---|---|---|---|
| Fireball 火球 | 鼠标左键（可按住） | 高击退弹道，与敌方弹道对撞抵消 | 1.55s |
| Grip Hook 引力钩 | 鼠标右键 / F | 链钩把命中的术士拽向施法者 | 7s |
| Blink 瞬移 | Space / Shift | 短距传送，卸掉 75% 击退（逃生） | 6s |
| Seeker 追踪弹 | Q | 锁定准星附近敌人的慢速弧线弹 | 5s |
| Shield Rush 冲锋盾 | E | 0.38s 冲刺，免疫击退，挡弹道，撞飞首个目标 | 6.5s |
| Mirror Wall 反弹墙 | R | 面前生成 5m 屏障，反弹敌方弹道并转移归属 | 9s |

- 翻滚（被击飞）期间只能施放 Blink 和 Shield Rush（逃生）。
- 符文：开打 4 秒后每约 6.5 秒在安全区刷新，场上最多 3 个。
  - Haste：移速 ×1.45，持续 5 秒。
  - Power：造成的击退 ×1.45，持续 6 秒。
  - Ward：受到的伤害和击退各 ×0.5，持续 6 秒。
  - Heal：+35 HP，并减少 30 点已受伤害（降低击退倍率）。
- AI 性格与各自的法术组合：
  - aggressive（贴脸）：引力钩 + 冲锋盾。
  - sniper（远程）：追踪弹 + 反弹墙。
  - runeHunter（抢符文）：优先拾取符文。
- 高光慢镜头（`src/game/Highlights.ts`，纯逻辑，可测试）。core 在强击退时发出 `launch` 事件，并预测落点 `ringOut`（是否会被击出岛外）。触发条件：
  - 同一来源 0.6 秒内把 ≥2 人击出岛外：Double / Triple / Mega Knockout。
  - 玩家打出大冲量的 Ring Out。
  - 决胜击杀：Final Knockout。
  - 冷却 4 秒；表现为时间缩放约 0.2、镜头推近、电影黑边。
- 打击停顿（hit-stop）：玩家参与、冲量 ≥16 的命中，冻结 30–90 毫秒。

## 6.2 对局与商店（阶段 3）

- 一场比赛固定 5 回合（`MATCH.rounds`），状态机见 `src/game/Game.ts`：menu → round → roundEnd → shop → … → results，Esc 暂停。
- 计分：名次分（第 1 至第 10 名：10/7/5/4/3/2/1/0/0/0），每击杀再 +2。总分最高者为冠军；同分时依次比击杀数、伤害。
- 金币：
  - 开局 40；每回合基础 30。
  - 每击杀 +15，每个符文 +5。
  - 名次奖励：第 1/2/3 名分别 +40/+25/+15，其余 +5。
- 商店（`src/core/upgrades.ts`、`src/core/match.ts`）：
  - 开局只有火球和瞬移；解锁新法术 60 金，最多 4 个技能槽。
  - 每个法术有冷却 / 威力 / 射程三项升级，各 3 级，价格依次为 35/60/90 金。
  - 每级效果：冷却 −12%；击退 +12%（引力钩拉力 +10%）；射程、弹速、墙长、瞬移距离 +15%。
- AI 在每回合结束后按性格愿望单自动购买，结果可复现。
- 玩家阵亡后可点 "Skip Round" 以 4 倍速快进本回合。
- 中插广告挂点：`Game.maybeMidgameAd()`（第 2、4 回合后的商店前），阶段 4 接入。

## 6.3 局外成长、存档与广告（阶段 4）

- 段位（奖杯）：Bronze 0 / Silver 150 / Gold 400 / Platinum 800 / Diamond 1300 / Archmage 2000。
  - 每场按最终名次增减奖杯（第 1 至第 10 名：+40/+28/+18/+10/+4/0/−4/−8/−12/−15），最低为 0。
  - 段位越高，AI 技巧越高（`botSkillRange`）。
- 精华（Essence）：每场 20 + (10 − 名次)×4 + 击杀×3，冠军翻倍。用于在衣橱购买皮肤，部分皮肤另有段位门槛。
- 法术流派（`src/core/meta.ts`），按历史最高段位解锁，降段不回收。每个流派送一个开局套装、一级免费升级和一个被动：
  - Pyromancer：火球威力 +1；岩浆伤害 −20%。
  - Galewalker：送引力钩，瞬移射程 +1；移速 +8%。
  - Arcanist：送追踪弹，冷却 +1；符文增益时长 +30%。
  - Bulwark：送反弹墙，冷却 +1；受到击退 −12%。
  - 各流派的火球有专属配色。AI 随机分配流派。
- 皮肤：6 款，纯外观（帽型、配色、拖尾）。衣橱缩略图用离屏 WebGL 实时渲染（`src/render/Portraits.ts`）。
- 秘宝（激励视频，玩家自愿）：主菜单 "Free Relic" → 看完广告后三选一 → 用于下一场。5 种秘宝见 `src/core/relics.ts`。
- 中插广告：第 2、4 回合结束后、商店打开前（`Game.maybeMidgameAd`）。广告期间暂停模拟。
- 存档：`src/core/profile.ts`（带版本、容错解析）经 `platform.getItem/setItem` 保存（SDK data，localStorage 兜底）。
- 开发与测试：`?fakeads=1` 模拟广告（无 SDK 时）。

## 6.4 音频、设置与上架（阶段 5）

- 音频（`src/audio/Audio.ts`）：全部用 WebAudio 程序化合成，没有音频文件。
  - 约 30 种音效，按事件触发（`Game.playEventSounds`），带立体声定位和距离衰减；同类音效有节流，避免叠爆。
  - 音乐为暗色小调循环（i–VI–VII–v），分三种情绪：menu、fight（加太鼓）、shop；慢镜头时音乐低通发闷。
  - 静音原因可叠加：广告、切后台、平台静音设置。
  - 菜单背后的 AI 演示局音量为正常的 30%。
- 设置（`src/game/settings.ts`、`src/ui/settings.ts`）：音乐音量、音效音量、画质（Auto/High/Medium/Low），会持久保存；URL 的 `?q=` 参数优先于设置。
- 性能：
  - Low 档粒子减到 45%，Medium 档 75%。
  - 每段石环的钟乳石合并成一个网格，draw call 从约 450 降到约 350。
- 上架：
  - `npm run package` 生成 zip，`npm run promo` 生成封面候选图。
  - 合规自检与提交文案见 `docs/CRAZYGAMES_SUBMISSION.md`。

## 6.5 每回合随机场地变化

- 第 1 回合固定为 Classic（无变化），方便上手；第 2–5 回合各随机一种，相邻两回合不重复。整场比赛开局即确定（`Match.modifiers`），商店会预告下一回合。
- 规则在 `src/core/modifiers.ts`，在 `World` 里生效，保持确定性：

| 变化 | 规则 | 表现 |
|---|---|---|
| Meteor Shower 陨石雨 | 每约 2.2 秒落一颗陨石，60% 瞄准法师附近；1.35 秒预警后爆炸，半径 3.1 米的范围击退 | 红色预警圈逐渐填满，燃烧的陨石斜落，爆炸冲击波加镜头震动 |
| Frozen Island 冰封岛 | 击退摩擦 ×0.62，移动加速度 ×0.5（更滑） | 石面结霜变蓝，飘雪 |
| Howling Gale 狂风 | 缓慢旋转的风持续推动法师（2.6 m/s²）和弹道 | 顺风飘的风尘粒子，阵风音效 |
| Arcane Frenzy 奥术狂潮 | 所有法术冷却 ×0.6 | 紫色奥术光点 |
| Earthquake 地震 | 第 8 秒开始缩圈，之后每 7.5 秒塌一圈 | 周期性震屏、尘土、隆隆声 |
| Heavy Hitters 重击 | 所有击退 ×1.2 | — |
| Rune Storm 符文风暴 | 符文刷新间隔减半，场上上限 +2 | 绿色光点 |

- 实测每种变化下的 AI 局回合中位时长都在 32–38 秒之间。
- AI 会躲开陨石预警圈。
- 主菜单背后的演示局有一半概率带随机变化。调试参数 `?mod=meteors` 等可强制指定。

## 7. 阶段路线图

1. ✅ **基础**：脚手架、SPEC、core 模拟（竞技场、物理、岩浆、缩圈、火球、瞬移、基础 AI）、Three.js 渲染（岩浆 shader、石环、术士、粒子、镜头）、最小 HUD、SDK 封装、单元测试、截图脚本。
2. ✅ **法术与 AI**：引力钩、冲锋盾、反弹墙、追踪弹、符文拾取。AI 性格分化。高光慢镜头，布娃娃翻滚强化。
3. ✅ **回合与对局**：商店、金币、升级（冷却、击退、范围），5–7 回合，HUD、菜单、结算。
4. ✅ **局外成长**：法术流派解锁、术士皮肤、段位杯赛、存档、中插广告与激励视频（开局秘宝）。
5. ✅ **打磨与合规**：程序化音效与音乐、画质分级、合规自检、包体审计、提交清单。
