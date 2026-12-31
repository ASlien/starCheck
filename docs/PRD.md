# starCheck 产品需求文档（PRD）

| 项目 | 内容 |
| --- | --- |
| 产品名称 | `starCheck`（小写 s、大写 C，全文/三端统一）；GitHub 仓库 `ASlien/starCheck`；应用 ID `io.github.aslien.starcheck` |
| 文档版本 | v1.4（v1.1：主理人裁决回填——品牌名 `starCheck`、Release 链接文案「下载 / 下载 Release」、`copyText` 钩子、macOS CI 必含且失败即失败；v1.2：`APP_VERSION` 经 `@/lib/format` 导出的单一事实源、Android 返回键 `starcheck:back` 事件约定；v1.3 增量：中英双语引擎、6 套主题（新增 nebula/aurora/solar）、Electron locales 裁剪与历史产物清理脚本；**v1.4 增量：Electron 托盘 A（关闭窗口隐藏到通知区域）+ 开机自启动（默认关闭）；`AppSettings` 增 `exitBehavior`/`autoLaunch`，4 条受控 IPC；业务语义、分类存储值、UTC+8 规则、错误码、存储 key 与 7 条冻结通道/安全基线不变**；**v1.5 增量：在线检查更新（全平台，GitHub Releases `/releases/latest`）、Windows NSIS 安装版应用内自动更新（主进程自实现下载 + 静默安装，不引入 electron-updater）、自动检查更新开关 `autoCheckUpdates`（默认 `true`）与设置面板「更新」分区；N11 原「不做自动更新器」已按本次用户需求调整为「不做第三方自动更新器依赖，仅自实现 Windows 安装版应用内更新」**；**v1.1.4 增量（下载线路与加速代理）：`AppSettings` 增 `updateRoute`（默认 `auto`）/`updateProxy`（默认 `https://gh-proxy.com/`），`update-download` payload 扩为 5 字段 `{url,fileName,size,route,proxy}`，进度事件增 `route`；`auto` = 下载前对直连与各代理做 256 KiB Range 测速择优 + 失败按速度降序回退；更新检查（api.github.com）保持直连；既有 11+4 条通道名与语义零改动**；**v1.1.5 增量（同步线路加速 + git 拉取加速）：`AppSettings` 增 `syncRoute`（默认 `direct`）/`syncProxy`（默认 `https://gh-proxy.com/`），`starcheck:http` 入参增可选 `proxyPrefix`（仅对 `api.github.com` 生效，代理失败自动回退直连，`github.com` 的 OAuth 端点永不代理）；设置 →「同步」新增「同步线路」块（仅 Electron 显示），开启加速代理时明确提示 Token 会经过代理；新增零依赖脚本 `scripts/git-accelerate.mjs`（git clone/fetch/pull 走代理前缀、push 仍直连）与 `docs/GIT_ACCELERATION.md`；既有通道、payload 与语义零改动**） |
| 定稿日期 | 2026-12-24 |
| 负责人 | 产品设计师 蓝本清 |
| 配套契约 | [`docs/INTERFACE.md`](./INTERFACE.md)（所有类型、函数签名、存储 key、IPC 以该文档为准） |
| 交付形态 | 一套 React + Vite + TypeScript 响应式 UI；Electron 封装 Windows / macOS，Capacitor 封装 Android。三端同一份 Web 产物。 |

---

## 1. 产品定位

**一句话定位**：starCheck（中文名：观星台）是一个「我 Star 过的仓库，哪些发了新版本」的个人观测台——用 GitHub 登录后，只扫描当前账号已 Star 的仓库，把每个仓库的**最新 Release、发布时间（北京时间）、正式版/测试版、与你正在用的基线版本相比是否落后**整理成一张随时可查的清单。

**为什么做**：

- GitHub 的 Star 列表只告诉你"收藏过"，不告诉你"它更新了没有、更新的是正式版还是测试版"。
- 开发者 Star 的仓库往往就是自己项目依赖、正在使用或正在观望的工具。版本是否落后、有没有正式版发布，是需要周期性确认的信息。
- 现有方案要么依赖邮件/RSS 逐仓库订阅，要么是网页端通知中心，缺少"以当前使用版本为基线、平铺对账"的个人视角。

**目标用户**：

1. 开源爱好者 / 开发者：Star 了几十到上千仓库，想快速确认哪些发布了新版本。
2. 项目维护者：需要跟踪依赖或竞品仓库的 Release 节奏（区分正式版与测试版）。
3. 桌面为主、手机为辅的个人工具使用者（Windows / macOS / Android）。

**设计原则**：

1. **数据最小化**：只读、只碰当前 token 所属用户的 `/user`、`/user/starred` 与这些仓库的 Releases；不搜索、不读他人数据、不写任何 GitHub 状态。
2. **一屏定论**：主列表即全部信息，不设二级详情页；基线、分类可就地编辑，Release 链接一键跳出到系统浏览器。
3. **三端同构**：桌面表格与手机卡片字段顺序、标签、状态语义完全一致；同一套组件、同一套文案。
4. **可信的本地状态**：同步失败绝不清空已有数据；只有"整表对账成功"或"明确部分成功"才落盘；退出/切换账号清除旧账号缓存。
5. **夜间天文台气质**：深色为主、克制渐变、等宽版本号、轨道刻度式细节，避免通用后台模板感。

**成功标准（以验收为准）**：三端安装/运行后可用真实 GitHub 账号完成「登录 → 首次同步 → 浏览列表 → 手动编辑基线/分类 → 取消 Star 后同步移除 → 断网/限流/Token 失效有明确反馈 → 退出登录清数据」全链路，且全程无白名单以外的网络请求。

---

## 2. 范围

### 2.1 本期范围（In Scope）

| 编号 | 能力 | 说明 |
| --- | --- | --- |
| S1 | GitHub 授权登录（Device Flow 设备码） | `POST /login/device/code` → 展示 `user_code` → 打开 `github.com/login/device` → 轮询 `POST /login/oauth/access_token` → 成功后 `GET /user` 校验身份 |
| S2 | 备用登录：Personal Access Token | 设置页/登录页折叠区输入 PAT，必须经 `GET /user` 校验成功才算登录；不做任何 scope 校验之外的推断 |
| S3 | 会话恢复 | 重启后读本地会话并 `GET /user` 复验；离线时允许以缓存身份进入（只读） |
| S4 | 主控制台列表 | 字段：仓库名称、分类、基线版本、最新 Release、更新时间（北京时间）、变更类型（正式版/测试版）、Release 链接（点击外跳系统浏览器） |
| S5 | 顶部身份区 | 当前用户头像 + 名称（`name` 优先，回退 `login`）；刷新同步按钮；设置入口 |
| S6 | 同步引擎 | 拉取 `GET /user/starred` 整表对账（新增/保留/移除）；按仓库取最新 Release；增量同步与手动全量同步 |
| S7 | 自动分类 + 手动改分类 + 恢复自动 | 基于 `topics`/`name`/`language` 的确定性规则；手动值优先，不被同步覆盖 |
| S8 | 基线版本 | 首次观察到 Release 时自动初始化为当时最新 tag；可手动编辑；与最新版比较得出状态；可重置为最新 |
| S9 | 同步设置 | 是否包含测试版、自动同步开关、同步间隔（15/30/60/180/360/720/1440 分钟）、立即全量同步、上次成功时间 |
| S10 | 设置面板 | 账号（当前用户、退出登录并清除数据）、授权（Client ID、设备码说明、重新授权）、同步、外观（深/浅/跟随系统）、启动与退出（v1.4 增量：关闭窗口行为、开机自启动）、关于 |
| S11 | 主题 | 深色（默认）+ 浅色 + 跟随系统 + 星云紫 `nebula` + 极光绿 `aurora` + 日珥琥珀 `solar`（v1.3 增量）；token 见 §9.2 |
| S12 | 三端壳 | Electron（Windows/macOS）：系统浏览器打开外链、安全存储（safeStorage）、原生 HTTP 通道、托盘 A（右下角通知区域常驻默认程序图标，单击恢复，右键「恢复/退出」；v1.4 增量）与开机自启（v1.4 增量）；Capacitor（Android）：系统浏览器打开外链、Preferences 存储、原生 HTTP、返回键 |
| S13 | 可维护交付 | 文档（README、PRD、INTERFACE）、单元测试（版本比较/时间/分类/错误映射/对账）、GitHub Actions CI 与三端构建产物 |
| S14 | 在线更新（v1.5 增量） | **检查更新（全平台）**：`GET https://api.github.com/repos/ASlien/starCheck/releases/latest`（公开数据，不带 Authorization）→ 与 `APP_VERSION` 比较 → 已是最新 / 发现新版本（标题、发布时间、更新记录摘要）/ 检查失败（可读原因 + 重试）；**自动检查更新开关** `autoCheckUpdates`（默认 `true`，设置 →「更新」）；**应用内自动更新（仅 Windows NSIS 安装版）**：应用内下载安装包（进度 + 取消）→「重启并安装」静默安装并退出；其余形态（便携版 / macOS / Android / Web）为检查 + 「前往下载页」。详见 §8.5 |
| S15 | 下载线路与加速代理（v1.1.4 增量） | 设置 →「更新」可选下载线路：**自动**（默认；下载前对直连与各加速代理各做 256 KiB 小流量测速，选最快线路下载，失败按速度降序回退）/ **仅 GitHub** / **仅加速代理**；内置 `gh-proxy.com`、`gh-proxy.org` 两个 https 前缀预设，支持自定义 https 前缀；进度区显示当前线路；仅作用于 Windows 安装版应用内下载，检查更新始终直连。详见 §8.5 |
| S16 | 同步线路加速与 git 拉取加速（v1.1.5 增量） | **应用内同步线路**（设置 →「同步」，仅 Electron 显示）：**直连 GitHub**（默认，不把 Token 交给代理）/ **加速代理**（把拉取已 Star 仓库与 Release 的 `api.github.com` 请求经配置的代理前缀转发，代理传输失败 / 代理自身错误页自动回退直连，GitHub 真实业务错误不误回退；OAuth 设备码端点 `github.com` 永不代理）；开启时界面明确提示「Token 会经过该代理服务器」；内置 `gh-proxy.com`、`gh-proxy.org` 预设与自定义 https 前缀，与下载线路各自独立配置。**git 仓库拉取加速**（开发者工作流，脚本 `scripts/git-accelerate.mjs` + 文档 `docs/GIT_ACCELERATION.md`）：`setup` 让 `https://github.com/` 的 clone/fetch/pull 走加速代理而 push 仍直连，`clone` 一次性经代理克隆，`unset` 一键还原。详见 §8.5 与 `docs/GIT_ACCELERATION.md` |

### 2.2 不做清单（Out of Scope，本期明确不做）

| 编号 | 不做的事 | 原因 / 备注 |
| --- | --- | --- |
| N1 | 任何 GitHub 写操作（star/unstar、创建 issue、提交代码等） | 只读工具；仅申请 `read:user` |
| N2 | 读取/同步其他用户的数据、他人 Star 列表、Follower、搜索、Trending、Explore | 需求硬限制；契约中禁止调用 `/search/*`、`/trending`、`/users/{other}/*` 等 |
| N3 | 私密仓库（private starred repo）的 Releases | 需要 `repo` 全权限 scope，超出数据最小化；见 §12 待裁决 Q1。列表只包含 token 可见的公开仓库 |
| N4 | Watch / 通知 / 邮件 / 推送 / 后台常驻轮询 | 仅前台定时增量同步与手动刷新；Android 不做 WorkManager 后台任务 |
| N5 | 仓库详情页、Release Notes 正文渲染、Assets 列表下载、Changelog 对比 | 列表只给「最新 Release」；下载在 GitHub Release 页面完成 |
| N6 | 语义化版本之外的完整版本排序生态（CalVer 自动识别、npm/cargo 范围表达式、预发布通道排序） | 仅实现 §6.4 的确定性比较规则；不可比时显示"无法比较" |
| N7 | 自定义分类名称、分类排序管理、多标签分类 | 固定 9 个预置分类（见 §6.3）；不做自定义新增 |
| N8 | 列表虚拟滚动 / 上万仓库性能优化 | 以常规 DOM 渲染，>10,000 Star 的极端账号不在本期（同步分页上限见 INTERFACE） |
| N9 | 多账号并存、多账号切换列表、团队/组织共享配置 | 单账号单会话；切换账号 = 退出并清除后重新登录 |
| N10 | 云同步 / 账号数据上云 / 跨设备同步设置 | 全部本地存储 |
| N11 | 自动更新器（Electron autoUpdater）、应用商店上架、签名与公证 | **v1.5 增量已调整**：按用户需求新增「在线检查更新 + 应用内自动更新（仅 Windows NSIS 安装版）」，但**不引入 electron-updater 等第三方自动更新依赖**，由主进程自实现下载 + 静默安装（保持 `build.files` 与包体积不变，且对已发布 v1.1.2 的资产形态即可工作）；仍不做应用商店上架与代码签名/公证（安装包未签名，SmartScreen 可能提示） |
| N12 | 国际化（i18n） | v1.2 基线：仅简体中文界面；**v1.3 增量：中英双语引擎（`zh-CN` 默认 / `en-US`）与 6 套主题底层支持**，但不引入第三方 i18n 库、不做自动语言检测、不做语言包懒加载；GitHub 数据、分类存储值 `CATEGORY_NAMES`、北京时间 UTC+8 规则与错误码枚举不变 |
| N13 | 仓库主页跳转、列表内搜索 GitHub、导出 CSV | 仅 Release 链接可外跳；搜索只作用于本地已同步数据 |
| N14 | 通知已读/忽略某版本、"不再提示该仓库" | 无 |
| N15 | 富文本/图片头像兜底绘制 | 头像加载失败用首字母占位圆 |

---

## 3. 用户故事

| 编号 | 角色 | 故事 | 验收要点 |
| --- | --- | --- | --- |
| US-01 | 新用户 | 我想不配置任何密钥，就用 GitHub 授权登录，并且只授予最小权限。 | 点「使用 GitHub 授权登录」→ 看到 8 位授权码 → 打开授权页输入 → 应用自动进入控制台；scope 为 `read:user` |
| US-02 | 新用户 | 如果我没有浏览器或授权页打不开，我想用 PAT 登录。 | 折叠区内粘贴 PAT → 校验 `/user` 成功 → 进入控制台；无效 PAT 给出"Token 无效或已过期" |
| US-03 | 用户 | 登录后我想立刻看到我所有已 Star 仓库的发布情况。 | 首次登录自动触发一次全量同步；列表出现仓库，按最新发布时间倒序 |
| US-04 | 用户 | 我想一眼区分正式版和测试版，并可选择是否把测试版当作"最新"。 | 变更类型徽章区分；关闭「包含测试版」后，「最新 Release」只取正式版，重新同步后生效 |
| US-05 | 用户 | 我想知道哪些仓库的新版本已经超过我当前使用的版本。 | 基线版本单元格下方显示状态：有新版本 / 已是最新 / 高于最新 / 无法比较 / 未设基线；顶部"有更新"计数一致 |
| US-06 | 用户 | 我想手动修改某仓库的基线版本和分类，并且同步不会把我的修改冲掉。 | 行内编辑保存后立即生效；再次同步/全量同步后手动值保持不变；可"恢复自动分类"/"重置为最新" |
| US-07 | 用户 | 我想点一下「下载」就在系统浏览器打开 Release 下载页。 | 桌面表格按钮「下载 ↗」、移动卡片按钮「下载 Release」；点击后由系统默认浏览器打开 `html_url` 指向的最新 Release 页面；无中间详情页，应用内不打开新窗口、不内嵌 WebView |
| US-08 | 用户 | 我取消 Star 了某仓库，同步后它应从我列表消失。 | 整表对账移除该仓库及它的 Release 缓存、元数据；其手动分类/基线一并清除 |
| US-09 | 用户 | 我换了一个 GitHub 账号登录，不应看到上一个账号的任何残留数据。 | 登录成功后旧账号 profile/repos/releases/meta/sync 全部清除；只保留设备级设置 |
| US-10 | 用户 | 网络断了/触发限流/Token 被撤销时，我要知道发生了什么以及何时能重试。 | 分别显示离线提示、限流横幅（含北京时间恢复时刻）、重新登录引导；已有数据不被清空 |
| US-11 | 用户 | 我想设置自动同步间隔，或关闭后只手动手刷新。 | 设置面板可改间隔与开关并持久化；到点自动做增量同步；"刷新同步"按钮始终可做全量同步 |
| US-12 | 用户 | 我在 Android 手机上也要能看同样的字段并完成编辑。 | <640px 卡片视图字段与桌面表格一一对应；设置/编辑以底部弹层完成；触控目标 ≥44px |
| US-13 | 用户 | 我重启应用后希望不用重新登录就回到列表。 | 启动即恢复会话并复验；进入控制台时先展示本地缓存，再后台校验 |
| US-14 | 用户 | 我想在同一次里确认当前登录的是谁。 | 顶部常驻头像 + 名称；设置面板账号区显示 @login 与登录方式 |

---

## 4. 信息架构

仅有 **两个主页面 + 一个全局面板**，不设路由库，以 `auth.status` 与 UI 本地状态切换：

| 页面/层 | 何时显示 | 内容 |
| --- | --- | --- |
| **登录页（Login）** | `auth.status` ∈ `signed_out` / `device_pending` / `pat_verifying`（以及 `bootstrapping` 首帧骨架之后） | 品牌区、授权方式选择；设备码流程作为登录页的**状态**（同一卡片内切换，不另开页面）；TTL/失效提示；Client ID 配置入口（打开设置面板的"授权"区或登录页内联表单） |
| **主控制台（Console）** | `signed_in` / `offline_signed_in` | 顶部栏（品牌、身份、同步状态、刷新同步、设置入口）、概览指标条、筛选工具条、仓库列表（桌面表格 / 移动卡片）、同步/离线/限流横幅、Toast |
| **设置面板（Settings）** | 任意时刻由控制台/登录页打开 | 抽屉（桌面右侧 420px）/ 底部弹层（手机）；分区：账号、授权、同步、外观、关于。登录前仅显示"授权、外观、关于" |

```
┌──────────────────────────────────────────────────────────────┐ 登录页（signed_out）
│  ✦ starCheck   观星台                                         │
│        ┌─────────────────────────────────────┐               │
│        │ 使用 GitHub 授权登录                 │               │
│        │  [ 显示设备授权码 ]  → 授权码面板    │               │
│        │ ▸ 改用 Personal Access Token（备用） │               │
│        │ 仅读取公开信息、已 Star 仓库与 Releases│               │
│        └─────────────────────────────────────┘               │
│  配置 OAuth Client ID · 外观 · 关于                           │
└──────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────┐ 主控制台（signed_in）
│ ✦ starCheck     [同步状态/上次同步]  [刷新同步] [⚙]  (头像)名称 │ 顶栏 64px 粘性
├──────────────────────────────────────────────────────────────┤
│ 已 Star 128 │ 正式版 96 │ 测试版 21 │ 无 Release 11 │ 有更新 6 │ 概览指标条
│ [搜索……           ] [分类▾] [全部▮正式版▯测试版▯] [排序▾]     │ 工具栏
│ 仓库 | 分类 | 基线版本 | 最新 Release | 更新时间 | 变更类型 | Release 链接 │ 表头
│ …行 72px，行内可编辑分类/基线，Release 链接外跳…              │
└──────────────────────────────────────────────────────────────┘
                                 ┌───────────────────────┐
                                 │ 设置面板（抽屉/底部弹层）│
                                 │ 账号 / 授权 / 同步 / 外观 / 关于│
                                 └───────────────────────┘
```

**页面状态机**

- 登录页：`idle` →（点击设备码登录）`device_pending`（显示授权码、轮询、倒计时、取消）→ 成功进入控制台 / 过期回 `idle` 并提示 / 拒绝提示"已取消授权"回 `idle`；或 `pat_verifying`（按钮 loading）→ 成功进入控制台 / 失败提示停留在 `idle`。
- 控制台：`bootstrapping`（骨架）→ `signed_in` 或 `offline_signed_in`（离线徽标）或 `signed_out`（回登录页，带"登录已过期"提示，若因 401）。

---

## 5. 核心流程

### 5.1 首次登录（Device Flow，主路径）

1. 登录页点击「使用 GitHub 授权登录」。
2. 若无可用的 Client ID（设置里为空且构建未注入 `VITE_GITHUB_CLIENT_ID`）→ 内联提示「请先配置 OAuth App Client ID」并展开 Client ID 输入框（含说明：需在 OAuth App 设置中勾选 **Enable Device Flow**；仓库 README 有图文步骤）。保存后继续。
3. 请求 `POST https://github.com/login/device/code`（`client_id`、`scope=read:user`，`Accept: application/json`）。失败映射：`DEVICE_FLOW_DISABLED` → 提示"该 OAuth App 未启用 Device Flow"；`INVALID_CLIENT_ID` → 提示检查 Client ID。
4. 展示授权码面板：`user_code` 等宽大字（如 `WDJB-MJHT`）、「复制授权码」、主按钮「打开 GitHub 授权页 ↗」（系统浏览器打开 `verification_uri`，固定 `https://github.com/login/device`）、状态行"等待授权确认…"、倒计时"授权码 mm:ss 后失效"（`expires_in` 默认 900 秒）、「取消」。
5. 按 `interval`（默认 5 秒）轮询 `POST /login/oauth/access_token`（`grant_type=urn:ietf:params:oauth:grant-type:device_code`）。`authorization_pending` → 继续；`slow_down` → 采用返回的更长间隔继续；`expired_token` → `AUTH_EXPIRED`，提示"授权码已过期，请重新获取"；`access_denied` → `AUTH_DENIED`"你拒绝了授权"；网络错误 → 重试至多 3 次后提示（不终止倒计时）。
6. 拿到 `access_token` → 立即 `GET /user` 校验身份。成功：构造会话（`tokenType='oauth'`、`scope`、`obtainedAt`、`login`、`githubUserId`）；若本地存在不同账号的旧数据 → 先 `clearAccountData()`；保存会话与 profile。
7. 进入控制台并**自动触发一次全量同步**（`mode='full'`）。同步完成后显示列表；如为 0 个 Star 显示空状态引导。

### 5.2 备用登录（PAT）

1. 展开「改用 Personal Access Token（备用）」；提示推荐创建 classic token 且只需 `read:user`（公开仓库信息读取）；提供"生成 Token ↗"链接打开 `https://github.com/settings/tokens`（系统浏览器）。
2. 输入（密码框，可切换显示）→ 点击「使用 Token 登录」→ 本地格式校验（去空白后非空；仅允许字母数字下划线，长度 20–255）→ `GET /user`。
3. 401 → "Token 无效或已过期，请重新生成"。成功 → 与 5.1 第 6–7 步一致（`tokenType='pat'`、`scope=null`）。永不把 token 写入日志、不显示完整 token（设置里仅显示类型与"已保存"）。

### 5.3 会话恢复（启动）

1. 读本地会话：无 → `signed_out`。
2. 有 → 立即以缓存 profile 进入控制台（`bootstrapping` 后先展示缓存数据），并 `GET /user` 复验：
   - 成功 → `signed_in`；若 `login`/`githubUserId` 与缓存不一致（极端情况：本机 token 被替换）→ 清旧账号数据并用返回的新 profile 重建。
   - 401 → 触发"登录已过期"：清除会话与账号数据，回登录页，提示"登录已过期，请重新登录"。
   - 网络失败（离线）→ `offline_signed_in`：可浏览缓存列表，禁止发起同步（按钮禁用并提示离线）；恢复联网后自动复验并回到 `signed_in`。

### 5.4 同步（整表对账 + 按仓抓 Release）

```
点击「刷新同步」/ 自动定时 / 登录后首同步
   │
   ├─ 阶段 A 身份校验   GET /user → profile（401 → 登录过期，清数据回登录页）
   ├─ 阶段 B 拉取 Star 表 GET /user/starred?per_page=100&page=N（Accept: star+json，带 starred_at）
   │      失败 → 整次同步失败（phase=error），不改动本地任何数据
   ├─ 阶段 C 整表对账
   │      · repoId 为身份键（重命名不变）
   │      · 新出现 → 新增；消失 → 从列表、releases、meta 中移除；其余保留
   │      · 判断哪些仓库需要抓 Release（全量模式：全部；增量模式：见下）
   ├─ 阶段 D 抓取 Release（并发 4，按 新增→失败重试→其余 的顺序）
   │      每个仓库按「是否包含测试版」调用 fetchLatestRelease
   │      单仓失败：不覆盖已有 ok/none 数据；无既有数据则记 status=error 占位
   │      401 → 终止（不落盘）；限流 → 终止调度，已成功部分按"部分成功"落盘
   ├─ 阶段 E 基线与分类初始化（只碰"未初始化"与"自动分类"的仓库）
   ├─ 阶段 F 原子落盘：repos → releases → meta → profile → syncSummary
   └─ 阶段 G 广播结果：success / partial / error / cancelled
```

- **增量模式**（自动同步、启动后补同步）：仓库满足任一才重新抓 Release：① 本地无 ReleaseInfo；② 上次 `status` 为 `error`；③ 仓库 `pushedAt` 与上次抓取时记录的 `basedOnPushedAt` 不同；④ 「包含测试版」设置与上次抓取时不同。其余跳过（结果计入 `skipped`）。
- **全量模式**（「刷新同步」按钮、登录后首同步、"立即全量同步"）：所有仓库重新抓 Release。
- **进度反馈**：`syncing` 时刷新按钮变为旋转图标 + 文案「同步中 n/N」；概览条下方出现 2px 进度条；同步中禁止再次触发（再点无效果/`SYNC_BUSY`）；自动同步到点但因手动静默等待不并发。**取消**：进行中可点「取消」（同步中按钮区出现文字按钮"取消同步"）；取消后不落盘任何本次改动（`phase='cancelled'`）。
- **完成后**：`success` → Toast「同步完成：共 N 个仓库，新增 a、移除 r、更新 u」；`partial` → 常驻黄色横幅「部分仓库同步失败（f 个），成功数据已保存。[重试]」；`error` → 常驻错误横幅（见 §7 文案）；`lastSuccessAt` 在 `success`/`partial` 时更新为完成时刻。
- **限流**：记录 `rateLimitedUntil`，横幅显示"GitHub API 请求已达上限，将于北京时间 HH:mm 后恢复，可稍后重试"；在恢复时刻前，自动同步跳过，手点刷新会立即给出同一横幅提示而不发请求（可提供"我已了解，仍要尝试"？不做，直接提示即可）。
- **离线**：`navigator.onLine=false` 或请求以 `NETWORK_ERROR` 失败 → 横幅"当前处于离线状态，显示的是上次同步的数据（最后成功：北京时间 …）"；刷新按钮禁用；联网事件触发后启用，若间隔已过则自动做增量同步。

### 5.5 取消 Star 的仓库

1. 用户在 GitHub 上取消 Star → 本应用下次同步阶段 C 发现该 `repoId` 不在最新 starred 集合中。
2. 从 `repos` 列表移除；删除 `releases[repoId]`、`meta[repoId]`（其手动分类与基线一并丢失，重新 Star 后按首次出现重新初始化，并在 Toast 里计入"移除 r"）。
3. 若列表变空 → 显示空状态（见 §7）。
4. 「包含测试版」设置变更导致的 Release 重取不算移除，只更新 `releases` 行内容。

### 5.6 手动编辑基线版本

1. 桌面：点击"基线版本"单元格（整格为按钮，hover 出现虚线下划线与铅笔图标）→ 锚定 Popover（宽 280）。移动：点击卡片"基线版本"值 → 底部弹层。内容：说明文案"填写你当前使用的版本号，将与最新 Release 比较"；单行输入框（等宽字体，初值=当前基线）；示例 `v1.2.0`；按钮「保存」「重置为最新」「取消」。
2. 校验：去首尾空白后 ≤64 字符；允许字母/数字/`. _ - + /`；空字符串等价于"重置为最新"；非法字符 → 输入框下红字「版本号只能包含字母、数字与 . _ - + /」。不强制 semver，不可解析的版本会在状态里显示"无法比较"。
3. 保存（Enter 或「保存」）：写入 `RepoMeta{ baselineVersion, baselineSource='manual', baselineInitialized=true }` → 行内立即重算 `baselineStatus` → 状态变为「已是最新/有新版本/高于最新/无法比较」。同步永不再覆盖 `baselineSource='manual'` 或 `baselineInitialized=true` 的基线。
4. 「重置为最新」：若当前有最新 Release → `baselineVersion=最新 tag`、`baselineSource='init'`、`baselineInitialized=true`；无 Release → `baselineVersion=null`、`baselineSource='unset'`、`baselineInitialized=false`（后续出现 Release 时会自动初始化）。状态显示「未设基线」。
5. 失败（存储错误）→ Popover 内红字 + 保留输入；行内状态回滚。

### 5.7 手动编辑分类

1. 点击分类芯片 → Popover/底部弹层：9 个预置分类列表（当前项带 ✓）+ 分隔线 +「恢复自动分类（{autoCategory}）」。单选即生效并关闭。
2. 选择预置分类 → `category=所选`、`categorySource='manual'`；「恢复自动分类」→ `categorySource='auto'`，立即显示规则计算结果。
3. 自动分类在每次同步后按最新 `topics/name/language` 重算（仅 `categorySource='auto'` 的行）；手动行不变。
4. 分类同时用于筛选工具条「分类」下拉（选项 = 预置 9 类 + "全部分类"，只列出当前数据中实际出现过的类别或全部列出？**全部列出 9 类**，计数为 0 的保留，空结果有提示）。

### 5.8 切换账号 / 退出登录

1. 设置面板 → 账号 →「退出登录并清除数据」（危险按钮）→ 二次确认弹窗：「将退出 @login 并清除本机保存的仓库列表、版本基线与分类修改、登录凭据。设备级设置（主题、同步间隔、包含测试版、Client ID）会保留。」按钮「取消」「退出并清除」。
2. 确认 → 删除会话、profile、repos、releases、meta、sync 摘要；停止定时器与进行中的同步（若同步中先取消）；回登录页（无过期提示）。
3. 切换账号 = 退出后以另一账号登录（5.1/5.2）。登录成功后若发现本机存在其他账号残留（`profile.login !== 新 login`）→ 先清账号数据再保存新会话。
4. 同步过程中遇到 401：中止同步不落盘 → 清除会话与账号数据 → 回登录页，顶部提示"登录已过期（Token 已失效或被撤销），请重新登录"。`expiredNotice` 在重新登录成功后复位。

---

## 6. 数据来源与字段定义

### 6.1 允许调用的 GitHub 端点（白名单，唯一事实来源见 INTERFACE §6.3–6.4）

| 用途 | 方法 & 路径 | 备注 |
| --- | --- | --- |
| 设备码申请 | `POST https://github.com/login/device/code` | 表单/JSON body：`client_id`、`scope=read:user`；`Accept: application/json` |
| 轮询令牌 | `POST https://github.com/login/oauth/access_token` | `client_id`、`device_code`、`grant_type=urn:ietf:params:oauth:grant-type:device_code` |
| 当前用户 | `GET https://api.github.com/user` | OAuth 与 PAT 都必须经过此校验 |
| 已 Star 仓库 | `GET https://api.github.com/user/starred?per_page=100&page=N` | `Accept: application/vnd.github.star+json`（返回 `{ starred_at, repo }`） |
| 最新正式版 | `GET https://api.github.com/repos/{owner}/{repo}/releases/latest` | 无正式版 → 404（视为"暂无 Release"） |
| 最近 Releases 列表 | `GET https://api.github.com/repos/{owner}/{repo}/releases?per_page=20` | `{owner}/{repo}` 必须来自本次 `/user/starred` 集合 |

公共请求头：`Accept: application/vnd.github+json`（starred 除外）、`Authorization: Bearer <token>`、`X-GitHub-Api-Version: 2022-11-28`。**禁止**：`/search/*`、`/users/{username}/starred`、`/users/{username}/repos`、`/repos/{o}/{r}/stargazers`、`/notifications`、任何写方法。`{owner}/{repo}` 只能取自同步得到的 `StarredRepo.fullName`，且必须额外匹配 `^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`。

### 6.2 主列表字段

| 列/卡片字段 | 含义与来源 | 展示规则 | 空值 / 异常 |
| --- | --- | --- | --- |
| **仓库名称** | `GET /user/starred` 的 `repo.name`（主）、`repo.owner.login`（次） | 主：`name` 15/13px 600；次：`owner /` 或 `@owner` 12px muted；下方一行 `description`（12px，溢出省略）。`archived=true` 追加中性小标「已归档」；`fork` 不标记 | 无 star → 空状态；描述为空 → 不占行 |
| **分类** | 本地 `RepoMeta.category`。自动规则见 §6.3；手动值 `categorySource='manual'` | 圆角胶囊 chip（11px 500）；手动分类 chip 右上带小圆点/加粗区分（aria-label 含"手动分类"）；整块可点击编辑 | 永不空：规则兜底「未分类」 |
| **基线版本** | 本地 `RepoMeta.baselineVersion`（原始 tag 文本，保留 `v` 前缀原样展示） | 等宽 13px；下方 11px 状态文本 + 6px 状态点。**状态枚举**：`equal` 已是最新（薄荷绿）、`behind` 有新版本（琥珀）、`ahead` 高于最新（信息蓝）、`incomparable` 无法比较（muted）、`unset` 未设基线（muted） | 未设基线 → 值显示 `—` + "未设基线"；有最新版但不可比 → "无法比较" |
| **最新 Release** | `ReleaseInfo.latest`（按 includePrerelease 规则选出）；主展示 `tagName`，副展示 `title`（Release 名称，1 行省略） | 等宽 13px；`prerelease=true` 时 tagName 用琥珀色；无 Release 显示「暂无 Release」muted；`status='error'` 显示「获取失败」danger + tooltip 原因；`pending` 显示骨架条 | 见 §7 边界 |
| **更新时间** | `latest.publishedAt`（= API `published_at`，空则回退 `created_at`），格式化为 **Asia/Shanghai（UTC+8）** `YYYY-MM-DD HH:mm` | 等宽 13px，两行或单行（桌面 160px 列，单行 16 字符 `2026-12-24 08:15` 可容纳）；`title`/`aria-label` 给出"北京时间" | 无 Release → `—`；error → 保留上次成功值（若有），否则 `—` |
| **变更类型** | 由 `latest.prerelease` 派生：`false`→`stable` 正式版；`true`→`prerelease` 测试版；无 latest→`none` | 22px 高胶囊徽章 11px/600：正式版（薄荷绿 soft bg + 绿字 + 实心小点）、测试版（琥珀 soft bg + 琥珀字 + 半实心小点）、`none` → 中性描边「无 Release」 | 无 Release / 获取失败且无缓存 → "无 Release"（徽章中性态） |
| **Release 链接** | `latest.htmlUrl`（`https://github.com/{owner}/{repo}/releases/tag/{tag}`） | **动作文案统一为「下载」**：桌面表格为文本按钮「下载 ↗」（外链图标，accent 色）；移动/平板卡片为底部整宽按钮「下载 Release」（高 44px）。点击直接 `openExternalUrl(latest.htmlUrl)` 用系统默认浏览器打开最新 Release 页面完成下载；**无中间详情页、不内嵌 WebView、不在应用内直接拉取二进制** | 无 Release → 按钮禁用态「暂无 Release」；`error/pending` → 禁用；URL 不在白名单 → 不打开并 Toast「链接不在允许的外部域名白名单内，已阻止打开」 |

**顺序**（表格列顺序与卡片 DOM 顺序一致）：仓库名称 → 分类 → 基线版本 → 最新 Release → 更新时间 → 变更类型 → Release 链接。

**顶部身份区**：`avatarUrl`（28px 圆形，圆角 50%，加载失败显示 `login[0]` 大写首字母圆）+ 名称（`profile.name?.trim() || profile.login`，13px 600，最多 12 字符省略；桌面在名称下/旁显示 `@login` 12px muted，移动端仅头像，点击头像打开设置面板）。移动端顶部不以文字重复 `@login`（空间不足），点击头像进设置可见。

### 6.3 自动分类规则（确定性，代码常量化）

预置分类（顺序即匹配优先级，共 9 个，`CATEGORY_NAMES` 常量）：`学习与资源` › `AI 与应用` › `移动与跨端` › `前端与 UI` › `后端与云原生` › `数据与算法` › `开发工具` › `安全与网络` › 兜底 `未分类`。

规则（必须与 INTERFACE §6.5 逐字等价）：

1. 取 `topics` 全部小写为 `rawTopics`，并按 `[-_./\s]+` 切分为 token 集合 `T`；取 `name` 按同规则切分为 token 集合 `N`。
2. **先**只用 `rawTopics`/`T` 按优先级顺序匹配各分类关键词（原始 topic 全等或 token 全等任一命中）；命中即返回。
3. **再**只用 `N` 按同样顺序匹配；命中即返回。
4. 否则按 `language` 查表（精确语言名）：TypeScript/JavaScript/Vue/Svelte/Astro/HTML/CSS/SCSS/Less → 前端与 UI；Python → AI 与应用；Jupyter Notebook → 数据与算法；Go/Rust/Java/C/C++/C#/PHP/Ruby/Elixir/Erlang/Shell/Dockerfile/HCL/Zig/Lua → 后端与云原生；Kotlin/Swift/Dart/Objective-C/Objective-C++ → 移动与跨端；PowerShell/Vim Script/Batchfile/Makefile → 开发工具。
5. 否则返回 `未分类`。

关键词集合（全部小写；带连字符的为完整 topic 名，其余同时按 token 匹配）**以 INTERFACE §6.5 表格为唯一权威清单**，示例如下：

- 学习与资源：`awesome`、`awesome-list`、`tutorial`、`course`、`book`、`interview`、`roadmap`、`learning-notes`、`examples`、`cheatsheet`、`notes`、`guide`、`resources`、`study`、`leetcode`（**刻意不收录裸词 `learning`**：否则 topic `machine-learning` 切分出的 token `learning` 会把它误判为资源类）。
- AI 与应用：`ai`、`llm`、`gpt`、`chatgpt`、`agent`、`ml`、`machine-learning`、`deep-learning`、`pytorch`、`tensorflow`、`langchain`、`rag`、`openai`、`claude`、`llama`、`stable-diffusion`、`transformer`、`embedding`、`vector-database`、`mcp`、`llmops`、`inference`、`copilot`、`prompts`、`nlp`、`computer-vision`。
- 移动与跨端：`android`、`ios`、`flutter`、`react-native`、`swiftui`、`kotlin`、`mobile`、`miniprogram`、`wechat`、`harmonyos`、`capacitor`、`cordova`、`ionic`、`jetpack-compose`、`expo`。
- 前端与 UI：`react`、`vue`、`angular`、`svelte`、`nextjs`、`nuxt`、`remix`、`astro`、`tailwind`、`tailwindcss`、`css`、`scss`、`html`、`frontend`、`ui`、`ux`、`design-system`、`component-library`、`storybook`、`vite`、`webpack`、`electron`、`redux`、`bootstrap`。
- 后端与云原生：`backend`、`server`、`api`、`graphql`、`microservice`、`docker`、`kubernetes`、`k8s`、`cloud-native`、`serverless`、`nginx`、`redis`、`devops`、`ci-cd`、`self-hosted`、`kafka`、`rabbitmq`、`distributed-systems`、`spring-boot`、`django`、`flask`、`fastapi`、`nodejs`、`grpc`。
- 数据与算法：`data`、`database`、`sql`、`analytics`、`visualization`、`etl`、`spark`、`pandas`、`jupyter`、`statistics`、`algorithm`、`bigdata`、`data-science`、`data-engineering`、`airflow`、`dbt`、`clickhouse`、`elasticsearch`。
- 开发工具：`cli`、`terminal`、`devtools`、`developer-tools`、`ide`、`editor`、`vim`、`neovim`、`vscode`、`git`、`sdk`、`debug`、`lint`、`eslint`、`prettier`、`compiler`、`build-tools`、`package-manager`、`dotfiles`、`shell`、`bash`、`zsh`、`tmux`。
- 安全与网络：`security`、`cybersecurity`、`pentest`、`penetration-testing`、`hacking`、`crypto`、`cryptography`、`encryption`、`vpn`、`proxy`、`firewall`、`network`、`privacy`、`osint`、`malware`、`reverse-engineering`。

*优先级说明：`移动与跨端` 先于 `前端与 UI`，因此 `react-native` 仓库归入移动端而非前端；`学习与资源` 最先，`awesome-react` 这类清单仓库归入学习与资源；`前端` 先于 `后端`，`react + docker` 归前端。规则是"可解释的启发式"，必然有误判，因此提供手动修改且手动优先；规则改动只影响 `categorySource='auto'` 的行。*

### 6.4 版本比较规则（摘要，精确算法见 INTERFACE §11）

- `normalizeTag`：去首尾空白 → 去掉前导 `v`/`V`（仅当后随数字）→ 去掉 `+build` 元数据 → 去前导 `release-`/`release/` 前缀；保留 `-prerelease` 段。
- 解析：`major[.minor[.patch]][-prerelease]`，缺省 minor/patch 视为 0；`prerelease` 为 `-` 后部分按 `.` 分段。
- 比较：先数值比较 major/minor/patch；相等则"无 prerelease > 有 prerelease"；都有则逐段按 semver 规则（数字段小于字母段，数字按数值比，字母按 ASCII 字典序）；仍相等视为相等。
- 任一方无法解析：若规范化字符串完全相等 → `equal`，否则 `incomparable`。
- `baselineStatus = compare(latestTag, baselineVersion)`：`latest > baseline` → `behind`（有新版本）；`latest == baseline` → `equal`；`latest < baseline` → `ahead`（高于最新）；无基线（`baselineInitialized=false` 或基线为 null）→ `unset`；无 latest 且有基线 → `incomparable`。

### 6.5 最新 Release 的选取规则（"是否包含测试版"）

- `includePrerelease = false`：调用 `/releases/latest`；**只认正式版**；仅存在预发布或没有 Release → 视为"暂无 Release"。
- `includePrerelease = true`：调用 `/releases?per_page=20`，丢弃 `draft`；按 `publishedAt`（`published_at ?? created_at`）降序、并列按 `createdAt`、再按 `releaseId` 降序；`latest` = 第 1 条；同时记录 `latestStable`（第一条 `prerelease=false`）、`latestPrerelease`（第一条 `prerelease=true`）供说明/tooltip 使用。返回满 20 条时 `latestStable` 可能为 `null`（最近 20 条内无正式版），属已知可接受限制，不影响 `latest` 的正确性。
- 切换该设置后：列表即时按新规则失效的旧数据？**不即时隐藏**——已有 `latest` 保持不变直到下次同步重取（`ReleaseInfo.includePrerelease` 与当前设置不一致的仓库在增量同步时自动重取）；刷新按钮/自动同步会很快统一。设置面板切换时提示"将在下次同步后生效"。

### 6.6 基线初始化规则

- 仓库首次进入本地（新增）且同步完成后得到 `status='ok'` 的 Release → 若 `meta.baselineInitialized=false`：`baselineVersion = latest.tagName`，`baselineSource='init'`，`baselineInitialized=true`。
- 若首次同步时无 Release（或 `status='error'`）→ 保持 `baselineVersion=null`、`baselineSource='unset'`、`baselineInitialized=false`；之后任一次同步首次出现 `ok` 的 latest 时自动初始化为该 tag（此后再不自动变化，除非手动重置）。
- `baselineSource='init'` 与 `baselineInitialized=true` 的基线视为"已建立"，同步不修改（即便有新版本，也只改变 `baselineStatus` 为 `behind`）。
- 无 Release 状态（`none`）的仓库被移出 Star 再重 Star → 重新构建 meta，基线从头初始化。

---

## 7. 边界情况与状态矩阵

| 场景 | 数据/本地行为 | 界面呈现 |
| --- | --- | --- |
| **无 Release 的仓库** | `ReleaseInfo{status:'none', latest:null}`；`changeType='none'`；基线通常 `unset` | 最新 Release 列「暂无 Release」；更新时间 `—`；徽章「无 Release」；链接禁用「暂无 Release」；基线状态「未设基线」，仍可手动填基线（填了之后若有 latest 缺失 → 不可比？无 latest → 基线状态保持"无法比较"？→ 规则：无 latest 时无论基线如何均显示「未设基线/无法比较」取 `incomparable` 仅当有基线；简化：无 latest 且基线为空 → `unset`；无 latest 且有基线 → `incomparable`） |
| **全部为测试版**（仓库只有 prerelease） | `includePrerelease=true` → `latest`=最新测试版，`latestStable=null`，`changeType='prerelease'`；`includePrerelease=false` → `status='none'` | 开启：琥珀徽章「测试版」+ 链接可用；关闭：显示「暂无 Release」并在 tooltip/副文案注明"仅有测试版，可在设置中开启包含测试版" |
| **最新是测试版，基线是正式版** | `latest=2.0.0-beta.1`，baseline `1.9.0` → 数值 `2.0.0-beta.1 > 1.9.0` → `behind` | 徽章「测试版」+ 基线"有新版本"（琥珀）；双琥珀提示可能同时出现，仍可区分徽章与状态文本 |
| **基线高于最新**（如手动填了尚未发布的版本/最新被撤回） | `ahead` | 基线状态「高于最新」（信息蓝），不算"有更新" |
| **基线无法解析**（如 `nightly-2024` vs `v1.2.0`） | 字符串不等 → `incomparable` | 「无法比较」（muted），不计入"有更新" |
| **API 限流（主限额）** `403/429` 且 `x-ratelimit-remaining: 0` | 错误码 `RATE_LIMITED`，`retryAfterAt = x-ratelimit-reset`（epoch 秒转 ISO）。同步中触发 → 停调度，已成功部分落盘为 `partial`；非同步中（如登录校验）→ 直接报错 | 横幅：「GitHub API 请求已达上限，将于北京时间 HH:mm 后恢复」；`retryAfterAt` 前自动同步跳过；刷新按钮仍可点但直接给同横幅提示（不发请求） |
| **API 限流（次级/滥用）** `403/429` 且带 `retry-after` | `SECONDARY_RATE_LIMITED`，`retryAfterAt = now + retry-after 秒` | 同上，文案"请求过于频繁，请稍后重试（北京时间 HH:mm 后）" |
| **断网 / 请求超时** | `NETWORK_ERROR`（transport reject）或 `TIMEOUT`（30 秒）。同步中单仓失败 → 该仓记 error（不覆盖 ok/none），其余继续；全局限流/无网导致的多仓失败 → `partial`；`/user/starred` 失败 → `error` 不落盘；启动恢复失败 → `offline_signed_in` | 顶部离线条「当前处于离线状态，显示上次同步的数据」；`partial` 黄色横幅 +「重试」；`error` 红色横幅 +「重试」；列表保留旧数据 |
| **Token 过期 / 被撤销 / 401** | 任意 GitHub 调用返回 401 → `UNAUTHORIZED`。同步/恢复/校验统一：取消进行中同步（不落盘）→ 清除会话与账号数据 → `signed_out` + `expiredNotice=true` | 登录页顶部警示条「登录已过期（Token 已失效或被撤销），请重新登录」；设置里若是 Token 登录同样触发 |
| **Token 权限不足（PAT 无 `read:user` 也可读公开信息；SAML 403）** | `403` 无 rate-limit 头 → `FORBIDDEN` | 错误横幅「GitHub 拒绝了该请求（权限不足或组织 SSO 限制）」 |
| **没有任何 Star** | `repos=[]`，`success`；概览全 0 | 空状态：轨道空星图 + 标题「还没有 Star 的仓库」+ 说明「在 GitHub 上 Star 仓库后再回来同步，它们会出现在这里。」+ 主按钮「重新同步」 |
| **筛选后无结果** | 纯前端 | 「没有符合筛选条件的仓库」+「清除筛选」按钮（恢复 `DEFAULT_FILTER`） |
| **仓库已归档 / 被删除 / 转私有** | 归档：正常展示 +「已归档」小标；删除或转私有：下次成功同步时不在 starred 集合 → 移除 | — |
| **仓库无权限访问 Releases（404）** | `fetchLatestRelease` 404 → `status='none'`（不是错误） | 同"无 Release" |
| **仓库重命名** | `repoId` 不变 → 保留 meta 与基线；`fullName/name/owner/htmlUrl` 更新 | 名称即时更新 |
| **Release 被删除/撤回** | 下次抓取时 `status='none'` 或退回上一个正式版：`latest` 变为新结果；`baselineStatus` 重算 | 按新数据展示；不影响手动基线 |
| **Device Flow：授权码过期/拒绝/取消/App 未启用 Device Flow/Client ID 错误** | `AUTH_EXPIRED` / `AUTH_DENIED` / `CANCELLED` / `DEVICE_FLOW_DISABLED` / `INVALID_CLIENT_ID` / `NO_CLIENT_ID` | 登录卡片内联红字对应文案（见 INTERFACE §4 默认文案表）；过期后可一键「重新获取授权码」 |
| **轮询期间网络抖动** | 单次失败计数 ≤3 重试，之后终止并提示「网络异常，授权检查已中断」；授权码倒计时继续 | 内联错误 +「重试」回到新授权码 |
| **PAT 格式非法 / 无效 / 权限不足** | `VALIDATION_ERROR` / `UNAUTHORIZED` / `FORBIDDEN` | 输入框下红字提示 |
| **本地存储损坏（JSON 解析失败）** | 对应项回退默认值/空（不崩溃），保留原始字符串不覆盖直到下次成功写入 | 正常显示空态；控制台 warn |
| **多窗口/多标签** | Electron 单实例锁；web 预览不保证跨标签同步（不同步事件，后写覆盖） | 非本期重点 |
| **超大 Star 数（>2000）** | 分页拉取（100/页，上限 100 页）；抓 Releases 并发 4，可取消 | 进度条 n/N；限流可能提前结束为 partial |
| **`rateLimitedUntil` 已过** | 自动同步/手点刷新恢复正常请求 | — |

---

## 8. 同步设置与持久化

### 8.1 设置项（`AppSettings`，`sc.v1.settings`，明文存储）

| 设置 | 键 | 默认 | 可选值 | 生效点 |
| --- | --- | --- | --- | --- |
| 包含测试版 | `includePrerelease` | `true` | 开关 | 下次抓取 Release 时；修改后增量同步自动重取所有仓库（因 `includePrerelease` 不一致） |
| 自动同步 | `autoSync` | `true` | 开关 | 定时器：`lastSuccessAt + syncIntervalMinutes` 到期时触发增量同步；仅 `signed_in` 且在线时 |
| 同步间隔 | `syncIntervalMinutes` | `60` | `15/30/60/180/360/720/1440`（15 分钟 / 30 分钟 / 1 小时 / 3 小时 / 6 小时 / 12 小时 / 24 小时） | 同上；改小后若已到期立即触发一次增量同步 |
| 主题（v1.3 增量） | `theme` | `dark` | `dark` / `light` / `system` / `nebula` / `aurora` / `solar` | 立即写入 `html[data-theme]`（`system` 按 `prefers-color-scheme` 解析为 dark/light，其余 5 值原样写入）；`color-scheme` 由 `dark`/`nebula`/`aurora` 决定 |
| 界面语言（v1.3 增量） | `locale` | `zh-CN` | `zh-CN` / `en-US` | 同步 lib 双语引擎并写 `html[lang]`；旧数据缺字段自动回退 `zh-CN`，`schemaVersion` 保持 `1` |
| 关闭窗口时（v1.4 增量，仅 Electron） | `exitBehavior` | `quit` | `quit` / `tray` | `quit` 保持 v1.1.0 行为；`tray` 且托盘可用时拦截 `close` 并隐藏窗口，托盘单击/「恢复」恢复、右键「退出」真正退出；托盘图标不可用时禁用该选项并降级为 `quit` |
| 开机自启动（v1.4 增量，仅 Electron） | `autoLaunch` | `false` | 开关 | 经 `app.setLoginItemSettings({openAtLogin, path:process.execPath})` 写 Windows 启动项；此项为 OS 真实状态的镜像，以 `app.getLoginItemSettings().openAtLogin` 为准；写入后读回不符则报错并保持原镜像 |
| OAuth Client ID（覆盖值） | `clientId` | `''` | 字符串（trim 后保存；空=使用构建注入 `VITE_GITHUB_CLIENT_ID`） | 下一次发起设备码登录时 |
| 自动检查更新（v1.5 增量，全平台） | `autoCheckUpdates` | `true` | 开关 | App 层 `useUpdateCheck()`：启动后延迟约 2.5s，距上次成功检查 ≥ 24 小时（或从未检查）→ 静默检查一次；之后每 6 小时检查一次；关闭后不再自动检查（已在进行的那次忽略）。旧数据缺该字段自动回退 `true`，`schemaVersion` 保持 `1` |
| 下载线路（v1.1.4 增量，仅 Windows 安装版显示） | `updateRoute` | `auto` | `auto`（下载前测速择优）/ `direct`（仅 GitHub 直连）/ `proxy`（仅加速代理） | 下一次应用内下载更新包时（`update-download` 的 `route`）；非法值/旧数据缺字段回退 `auto`，`schemaVersion` 保持 `1` |
| 加速代理前缀（v1.1.4 增量，仅 Windows 安装版显示） | `updateProxy` | `https://gh-proxy.com/` | 内置预设 `https://gh-proxy.com/`、`https://gh-proxy.org/`，或自定义 https 前缀 | 下一次应用内下载更新包时（`update-download` 的 `proxy`）；须为 https、无内嵌凭证、无 query/fragment、hostname 非空，归一化为 `origin + pathname` 并自动补尾部 `/`；非法值/旧数据缺字段回退默认前缀；`route === 'direct'` 时该值被忽略但保留 |
| 同步线路（v1.1.5 增量，仅 Electron 显示） | `syncRoute` | `direct` | `direct`（直连 GitHub API）/ `proxy`（经加速代理，失败自动回退直连） | 下一次 GitHub API 请求（拉取已 Star 仓库与 Release 等）；修改后立即生效；非法值/旧数据缺字段回退 `direct`，`schemaVersion` 保持 `1` |
| 同步加速代理前缀（v1.1.5 增量，仅 Electron 显示） | `syncProxy` | `https://gh-proxy.com/` | 内置预设 `https://gh-proxy.com/`、`https://gh-proxy.org/`，或自定义 https 前缀 | 同上；校验规则与 `updateProxy` 相同（`normalizeProxyPrefix`，非法值/旧数据缺字段回退默认前缀）；`syncRoute === 'direct'` 时该值被忽略但保留 |
| 数据版本 | `schemaVersion` | `1` | 常量 | 迁移预留（非 1 时回退默认值并备份原值到 `sc.v1.settings.bak`） |

**Client ID 解析优先级**：设置值（非空）> `import.meta.env.VITE_GITHUB_CLIENT_ID`（非空）> 无（`NO_CLIENT_ID`）。设置面板与登录页内联配置都写同一个 `settings.clientId`。

**开机自启限制（v1.4 增量，实测说明，对应 D7/D8）**：便携版 exe 路径被移动或删除后，Windows 启动项指向旧路径会失效，需重新设置；NSIS 安装版路径固定，相对更稳定。便携版自启写入的是 `%TEMP%\<随机目录>\starCheck.exe`，临时目录清理后失效（NSIS 安装版不受影响）。Electron 37 在 Windows 上对含空格的 `path` 写入 `HKCU:\Software\Microsoft\Windows\CurrentVersion\Run` 时未自动加引号，可能导致读回 `openAtLogin=false` 或启动失败；此时主进程返回 `PLATFORM_ERROR`，UI 提示失败并保持镜像为 OS 真实状态，不谎报成功。

**v1.4 已知限制（实测如实标注）**：
- **D5（便携版二次启动恢复）+ D9（P1 退出不复活，最终根治）**：electron-builder portable(NSIS) 包装器默认把 7z 解包到构建期固定的 `%TEMP%\<archive-root>` 目录，第一实例运行时文件被映射锁定，第二实例包装器卡在 `extractUsing7za` 静默重试，导致 `second-instance` 不触发。曾以主进程 `startPortableLaunchWatcher()` 绕行（250ms 扫描 `%TEMP%\ns*.tmp` 中 `app-64.7z` 标记提前 `restoreWindow()`），虽使 S5 恢复，但第 2 轮 QA 实测发现 D9（P1）：该观察器在第二次包装器尚未拉起 Electron 前就恢复窗口，用户切「退出程序」关闭首实例释放单实例锁后，迟到的第二 Electron 在 2.085s / 5–10s 内作为全新实例复活；第 3 轮 QA 干净环境确认 `unpackDirName:false` 根治本身生效（标准 `second-instance` 恢复 496ms，`secondInstance=2`），而观察器提前恢复正是 D9 复活竞态与 D10 误判的根因。临时 `useZip: true` 虽也根治但体积由 85,570,461 B 增至 122,901,693 B（+43.63%），已按体积约束回退。**最终方案**：`build.portable.unpackDirName: false` + `scripts/patch-electron-builder-unpack-dir.mjs` 幂等修补 electron-builder 26.18.0 的 `NsisTarget.js:353`（把 `if (typeof unpackDirName === "string" || !unpackDirName) {` 改为 `if (typeof unpackDirName === "string") {`，消除 `!unpackDirName` 把 `false` 当作 `undefined` 仍生成构建期 ksuid 的缺陷），并通过 `scripts.postinstall` 在 `npm install` / `npm ci` 时自动复现；每次启动解包到唯一 `$PLUGINSDIR\app`，`DEBUG=electron-builder` 实测 makensis 无 `-DUNPACK_DIR_NAME`，标准 `second-instance` 恢复且退出不复活，payload 仍为 7z，体积约 85.5 MB（较 `useZip` 122,901,693 B 小约 30.4%）。**已移除 `startPortableLaunchWatcher()`**：便携版二次启动恢复完全由标准 `second-instance` 承担，`STARCHECK_DEBUG` 诊断日志与托盘/自启逻辑保持不变；移除后第 4 轮干净环境复验（S5×2 + 退出不复活 5s/10s 双路径）待最终确认。
- **D6（托盘图标位置）**：Windows 通知区域图标较多时，托盘图标可能落入溢出区；强杀进程后 Explorer 刷新托盘存在延迟，属系统行为。

### 8.2 持久化键与归属

| 逻辑 key | 存储 | 内容 | 清除时机 |
| --- | --- | --- | --- |
| `sc.v1.settings` | 明文 KV | `AppSettings` | 「清除全部数据」（不在常规 UI 暴露，可仅测试用）；退出登录**保留** |
| `sc.v1.session` | 安全 KV（Electron safeStorage / Android Preferences 安全命名空间 / Web localStorage 回退） | `AuthSession`（含 token） | 退出登录、401 过期、切换账号 |
| `sc.v1.profile` | 明文 KV | `UserProfile` | 同上 |
| `sc.v1.repos` | 明文 KV | `StarredRepo[]`（最近一次成功对账结果） | 同上 |
| `sc.v1.releases` | 明文 KV | `Record<repoId字符串, ReleaseInfo>` | 同上；同步整表对账会移除消失仓库的键 |
| `sc.v1.meta` | 明文 KV | `Record<repoId字符串, RepoMeta>` | 同上 |
| `sc.v1.sync` | 明文 KV | `SyncSummary{lastSuccessAt,lastAttemptAt,lastPhase}` | 同上 |
| `sc.v1.update`（v1.5 增量） | 明文 KV | `UpdateState{lastCheckAt, latestVersion, dismissedVersion}`（最近一次成功检查时刻、最近一次得到的最新版本、已关闭更新横幅的版本） | **不随退出登录清除**（设备级，与账号无关）；仅「清除全部数据」（`clearAllData`）一并删除 |

约定：secret（token）只出现在 `sc.v1.session`；界面/日志永不打印。`localStorage` 仅在 `storage.ts` 内部使用，其他模块不得直接访问。

### 8.3 自动同步调度

- 触发条件（全部满足）：`auth.status === 'signed_in'`、`settings.autoSync`、在线、当前不在同步中、`now >= nextDue`（`nextDue = lastSuccessAt ? lastSuccessAt + interval : 登录后立即由首同步覆盖`）。
- 触发动作：`mode='incremental'`。
- 额外触发：应用从后台恢复/窗口重新聚焦且 `now >= nextDue`；网络从离线变为在线且 `now >= nextDue`。
- 失败退避：`partial`/`error` 后把 `nextAutoSyncAt` 推后为 `now + max(5 分钟, interval/4)`，避免限流期间反复打；`rateLimitedUntil` 存在时取两者较晚。
- 不满足条件时定时器仍以 30 秒粒度的 `setTimeout` 重算（避免长时间 `setInterval` 漂移）。

### 8.4 启动初始化顺序（Provider 内）

1. 读 `settings` → 应用主题与 `html[data-platform]`（`electron|capacitor|web`）。
2. 读 `session`/`profile`；若均存在先置 `signed_in`（展示缓存）再复验（见 5.3 实际以 `restoreSession` 结果为准）。
3. 复验成功后读 `repos/releases/meta/sync` → 构建 rows；启动自动同步调度；若 `lastSuccessAt` 为空（登录后尚未成功过）→ 触发全量同步。
4. `bootstrapping` 阶段界面：整页居中品牌标识 + 轨道加载动效，≤1.5 秒（本地读 + 网络复验异步进行，不等网络阻塞进入）。

### 8.5 在线检查更新与自动更新（v1.5 增量）

**检查来源**：`GET https://api.github.com/repos/ASlien/starCheck/releases/latest`（公开只读，**不带 `Authorization`**，不泄露用户 token；经 `PlatformAdapter.http` 发出，30s 超时；请求头仅 `Accept: application/vnd.github+json`、`User-Agent: starCheck`、`X-GitHub-Api-Version: 2022-11-28`）。解析字段：`tag_name`（→ `normalizeTag` 去 `v` 前缀）、`name`、`body`（更新记录）、`published_at`、`html_url`、`assets[{ name, browser_download_url, size }]`。

**比较规则**：`compareVersions(latestVersion, APP_VERSION)` → `> 0` 为「发现新版本」（`available`），否则「已是最新」（`up-to-date`）；版本号无法解析、载荷结构非法、非法 JSON → 检查失败（`INVALID_RESPONSE`，**不误报**有新版本）；404 → 尚无 Release；403/429 → 限流或拒绝（可读文案）；5xx → 服务不可用。

**自动检查更新开关**：`AppSettings.autoCheckUpdates`，默认 `true`；设置 →「更新」中可关闭。挂载在 App 层（登录页也生效，不依赖登录态）：启动后延迟约 2.5s，若开启且距上次成功检查 ≥ 24 小时（或从未检查）→ 静默检查一次；之后每 6 小时检查一次；关闭后不再自动检查。检查记录持久化到 `sc.v1.update`（设备级，不随退出登录清除）。自动检查发现新版本 → 控制台顶部显示可关闭横幅「发现新版本 vX.Y.Z」+「查看」（打开设置面板并定位到更新分区）+ 关闭；关闭后记录 `dismissedVersion`，同一版本不再自动弹出；手动检查不受 `dismissedVersion` 影响。

**自动更新平台矩阵（应用内下载 + 静默安装）**：

| 形态 | 检查更新 | 应用内下载安装 | 主操作 |
| --- | --- | --- | --- |
| Windows NSIS 安装版（`app.isPackaged && win32 && 非便携`） | ✅ | ✅（下载 → 进度 → 取消 → 重启并安装） | 「下载并安装」→「重启并安装」 |
| Windows 便携版（注入 `PORTABLE_EXECUTABLE_DIR` / `PORTABLE_EXECUTABLE_FILE`） | ✅ | ❌ | 「前往下载页」（提示便携版不支持应用内更新） |
| macOS（未签名）/ Linux | ✅ | ❌ | 「前往下载页」 |
| Android（Capacitor） | ✅ | ❌ | 「前往下载页」（有 APK 资产时直接打开 APK 直链，主机须为 `github.com`） |
| Web 预览 | ✅ | ❌ | 「前往下载页」 |

**降级路径**：任一不满足自动更新条件的形态统一为「检查 + 前往下载页」——`openExternal(release.html_url)`（主机 `github.com`，通过主进程外链白名单）；Windows 安装版若 Release 中找不到 `starCheck-<ver>-win-x64-setup.exe` 资产，也回退「前往下载页」。

**主进程自实现（不引入 electron-updater）**：
- `starcheck:update-capability`（零参数）→ `{ canAutoUpdate, portable, platform, version }`；
- `starcheck:update-download` 入参严格 `{ url, fileName, size, route, proxy }`（五字段，多/少字段即 `VALIDATION_ERROR`）：`url` 必须 https 且 host ∈ `['github.com','objects.githubusercontent.com','release-assets.githubusercontent.com']`，**且 pathname 必须以 `/ASlien/starCheck/releases/download/` 开头（大小写不敏感，排除空前缀后无内容）**，否则 `UNSAFE_URL`（重定向由 `net.fetch` 自动跟随）；`fileName` 必须匹配 `/^[A-Za-z0-9][A-Za-z0-9._-]*\.exe$/i` 且不含 `/`、`\`、`..`；`size` 为有限正数且 ≤ 300 MB；`route` 必须 ∈ `['auto','direct','proxy']`，`proxy` 必须为长度 ≤ 256 的字符串（`route === 'direct'` 时允许空串并忽略；其他情况须经前缀校验）；流式写入 `temp/starCheck-update/<fileName>.part`，完成后 rename；**响应带 `content-length` 时校验实收字节数与声明一致，不一致按下载失败处理（删除 `.part`、不 rename、不记录已下载）**；同一时间只允许一个下载任务；失败/取消删除 `.part`；返回 `{ fileName, bytes }`（不返回绝对路径）；
- **下载线路（v1.1.4 增量，借鉴 Argus 的下载线路与加速代理）**：加速代理是「加在 GitHub 下载地址之前的前缀」，代理 URL 只由「合法 https 前缀 + 已校验的原始 URL」拼接，不接受任意目标地址。
  - `direct`：唯一候选 = GitHub 直连，**不探测**；
  - `proxy`：唯一候选 = `${normalizedProxy}${url}`（前缀非法 → `VALIDATION_ERROR`），不探测；
  - `auto`（默认）：候选 = `[GitHub 直连, 配置的代理, …其它内置预设]`（按 URL 去重）。**下载前对各候选并行做小流量测速探测**：`GET` + `Range: bytes=0-262143`（256 KiB），每条候选独立 `AbortController` + 6s 超时，`res.ok && status ∈ {200, 206}` 才继续，读到累计 ≥ 256 KiB 或流结束即停并 `reader.cancel()`，`speed = bytes / max(elapsedMs, 1)`；按速度降序尝试**完整下载**，任一候选失败即清理 `.part` 并回退到下一候选；**全部探测失败 → 退化为按候选顺序（直连优先）尝试完整下载**（探测失败 ≠ 下载不可用：如直连探测超时但完整下载仍可成功）；全部完整下载失败 → `NETWORK_ERROR`；用户取消 → `CANCELLED`（探测阶段取消同样返回 `CANCELLED` 且不发起完整下载）；
  - 更新检查（`api.github.com` JSON）**始终直连**，不走代理；本次只改安装包下载；
- **同步线路与加速代理（v1.1.5 增量）**：仅作用于 `github.ts` 的 `ghGet` 发出的 `api.github.com` GET 请求（拉取已 Star 仓库、Release 与账号资料 `/user`；经 `getPlatform().http({ …, proxyPrefix })` 交给 Electron 主进程）。**默认 `direct` 直连**，不把 Token 交给任何代理；用户在 设置 →「同步」显式选择 `proxy` 后，主进程才把请求拼成 `${normalizedPrefix}${apiUrl}`（`buildProxyApiUrl` 仅接受 `https://api.github.com/…`）发往代理，且界面始终显示「Token 会经过该代理服务器」的警告。
  - 代理尝试占单次请求 `timeoutMs` 的 60%（至少给直连回退留 500ms；极小 `timeoutMs` 下预算夹紧到不超过 `timeoutMs`）；代理返回 2xx/3xx，或 4xx/5xx 且带 GitHub 的 `x-github-request-id` 头（GitHub 本体业务错误，如 401/404/限流）→ 原样交给渲染层；代理传输失败 / 超时 / 响应体过大 / 代理自身错误页（无 `x-github-request-id` 的 4xx/5xx）→ **自动回退直连**（剩余预算 = 总超时 − 已用，最少 500ms，且不超过 `timeoutMs`）；用户取消（`http-abort`）→ `CANCELLED` 且不回退；
  - `github.com` 的 OAuth 设备码 / 换取 Token 端点永不代理（即使携带 `proxyPrefix` 也忽略并直连）；更新检查（`api.github.com/repos/ASlien/starCheck/releases/latest`，匿名）保持独立直连逻辑；`proxyPrefix` 前缀本身非法 → `VALIDATION_ERROR` 且不发起网络请求，前缀合法但该请求不适用代理（如地址过长 / 根路径）→ 记日志 `api proxy skipped` 并直连；web / Capacitor 适配层忽略 `proxyPrefix`（始终直连），设置项仅在 Electron 端显示；
  - 代理前缀校验规则与下载线路相同（`normalizeProxyPrefix`，TS 与 main.cjs 同规则）；预设 `gh-proxy.com`、`gh-proxy.org` 已实测支持 `api.github.com` 前缀代理；
  - **git 仓库拉取加速（v1.1.5 增量，独立于应用）**：`scripts/git-accelerate.mjs` 用 git 原生 `url.<base>.insteadOf` 让 `https://github.com/` 的 clone/fetch/pull 走 `<prefix>https://github.com/…`，并用 `url.<base>.pushInsteadOf` 让 push 保持直连；`setup` 换 `--proxy` 时先清理同一作用域里旧的 fetch 代理条目（不动用户其它 `url.*` 配置），写入前检测同样把 `https://github.com/` 改写到别处的 `insteadOf` 冲突规则并拒绝写入（退出码 1），写入后用 `git ls-remote --get-url` 离线自检实际重写结果（不符则告警并退出码 1）；`clone` 子命令一次性经代理克隆、不改配置，失败时透传 git 退出码；`unset` 一键还原；零依赖、只改 git 配置，不读写应用数据；用法、自建开源代理（Cloudflare Workers / Python 版 gh-proxy）与替代方案见 `docs/GIT_ACCELERATION.md`；
- 进度推送：`webContents.send('starcheck:update-progress', { phase, received, total, route?, error? })`，`phase ∈ downloading/downloaded/error/cancelled`，`route` 为当前线路标签（`'GitHub'` 或代理 hostname，如 `'gh-proxy.com'`），节流约 200ms；
- `starcheck:update-install`（零参数）→ 校验已下载文件存在且位于 `temp/starCheck-update` 目录内 → **读取校验通过后立即清空已下载记录（重复调用返回 `PLATFORM_ERROR`「尚未下载更新包」，防止重复 spawn 多个安装器）** → `spawn(filePath, ['/S'], { detached: true, stdio: 'ignore' })` 静默启动安装包 → **等待子进程 `spawn`/`error` 事件确认真正启动后**才 `unref()`、置 `isQuitting` 并延时 `app.quit()`（跳过首次关闭提示与托盘隐藏）；**启动失败（异步 `error` 事件，如安全软件拦截 / 文件被锁 / CreateProcess 失败）返回 `PLATFORM_ERROR` 且不置 `isQuitting`、不退出**（不加超时兜底按成功处理）；不接收任何路径/参数；
- `starcheck:update-cancel`（零参数）→ 中止进行中的下载并清理 `.part`。

**已知限制（如实标注）**：自动更新仅 Windows NSIS 安装版可用；每次完整下载安装包（约 90 MB），不做差分下载；不做后台静默更新，需用户点击「重启并安装」；安装包未签名，SmartScreen 可能提示；更新包下载/已下载状态保存在设置面板组件状态中，下载过程中关闭设置面板再打开会回到「下载并安装」，需要重新下载一次。

**下载线路 / 加速代理已知限制（v1.1.4，如实标注）**：内置预设与自定义前缀都是**第三方非官方**镜像（starCheck 没有官方镜像），使用它们意味着请求（含本机 IP 与所请求的文件路径）会经过第三方服务器；不信任时选「仅 GitHub」。线路设置仅作用于 Windows 安装版的应用内下载，便携版 / macOS / Android / Web 的「前往下载页」仍是 GitHub 直链。`auto` 模式的测速探测会为每条候选线路额外拉取约 256 KiB 数据（6 秒超时，超时视为该线路探测失败，全部探测失败时退化为按候选顺序（直连优先）尝试完整下载）。下载线路设置仅在 `canAutoUpdate === true` 时显示（非安装版不渲染）。

**同步线路 / 加速代理已知限制（v1.1.5，如实标注）**：开启「加速代理」同步线路后，请求头里的 GitHub Token 会经过所配置的代理服务器（内置预设与自定义前缀都是**第三方非官方**服务，starCheck 没有官方镜像）；界面会持续显示警告，默认保持直连；长期使用或私有仓库建议自建开源 gh-proxy 并把自定义前缀指向自己的服务器。代理不可用时自动回退直连（用户无感知，仅主进程日志记录 `api proxy fallback`）；回退判定基于 HTTP 状态与 `x-github-request-id` 头，若代理以 200 返回非 JSON 的错误页（如 HTML 拦截页）不会触发回退，由渲染层按解析失败报错（不静默当作成功）；不做多代理测速择优（与下载线路的 `auto` 不同，避免为测速把 Token 反复发往多个第三方）。同步线路仅 Electron 桌面端生效，便携版 / macOS / Android / Web 始终直连；更新检查与 OAuth 设备码端点不走同步线路。git 加速脚本只影响以 `https://github.com/` 开头的地址，经公共代理克隆私有仓库需把 Token 放进 URL（不推荐），且公共实例的可用性与速度无保证。

---

## 9. 视觉与 UI 规范（三端一致）

### 9.1 设计方向：「夜间天文台 / 轨道仪表」

- **气质**：深夜天文台的深空底 + 仪器面板的精密刻度感。深色是主角，浅色为"晨光台站"的冷调雾白，不反转成暖色。
- **视觉母题**：轨道环（同心细线圆环/椭圆弧）、刻度短线、星点、十字准星；仅作低对比背景与品牌标识，不干扰数据。
- **克制**：渐变只用于登录页背景径向光晕与主按钮 hover；禁止大面积渐变卡片、霓虹发光描边、玻璃拟态堆叠。
- **数据即仪表**：版本号、时间、计数一律等宽数字（`font-variant-numeric: tabular-nums`），列对齐；状态用"色点 + 文本"双编码，不只靠颜色。
- **留白与密度**：桌面信息密度中高（行高 72px 双行），移动端卡片呼吸感（间距 12px、内边距 14/16px）。

### 9.2 色彩 Token（`src/styles/tokens.css`，`html[data-theme="dark"|"light"|"nebula"|"aurora"|"solar"]`）

> **v1.3 增量**：`dark` 与 `light` 色值一字不改；删除 `html[data-theme="system"]` 的重复色板（`system` 已解析）；新增 3 套完整语义色块（沿用全部 40 个语义 CSS 变量，组件样式零改动），均满足 WCAG AA 对比度：
> - `nebula`（星云紫·暗）：底 `#0B0716`，accent `#B98CFF`，辅色 `#F07AB8`
> - `aurora`（极光绿·暗）：底 `#061210`，accent `#5EE6A8`，辅色 `#7AD7F0`
> - `solar`（日珥琥珀·浅）：底 `#FBF7F0`，accent `#B85D16`，辅色 `#8A4B8C`
>
> `:root` 另增 18 个主题预览色板变量 `--palette-{dark,light,system,nebula,aurora,solar}-{bg,surface,accent}`，取各主题既有语义色，避免设置面板硬编码色值；`system` 预览取 `dark` 基线。

| Token | Dark（默认） | Light | 用途 |
| --- | --- | --- | --- |
| `--bg-base` | `#070B14` | `#F3F5F9` | 页面底色 |
| `--bg-elevated` | `#0B1220` | `#FFFFFF` | 顶栏、表头、设置面板 |
| `--bg-surface` | `#0E1728` | `#FFFFFF` | 卡片、表格行、弹层容器 |
| `--bg-surface-hover` | `#15223A` | `#F0F4FA` | 行 hover、列表项 hover |
| `--bg-inset` | `#060A12` | `#E9EEF6` | 输入框、代码块、指标槽 |
| `--border-subtle` | `#1B2740` | `#DFE6F0` | 分割线、卡片描边 |
| `--border-strong` | `#2A3A57` | `#C3CFDF` | 输入框、弹层描边、hover 描边 |
| `--text-primary` | `#E9EEF9` | `#0E1729` | 主文字、版本号 |
| `--text-secondary` | `#A3B0C6` | `#414F66` | 次要信息、说明 |
| `--text-muted` | `#7B8AA5` | `#62708A` | 标签、占位、空值（AA ≥4.5:1） |
| `--text-inverse` | `#06101A` | `#FFFFFF` | 主按钮上的文字 |
| `--accent` | `#5AD8E8` | `#0A7F94` | 主操作、链接、焦点、品牌 |
| `--accent-hover` | `#7BE3F0` | `#086C7E` | 主按钮 hover |
| `--accent-pressed` | `#3FC2D4` | `#065C6C` | 主按钮 active |
| `--accent-soft` | `rgba(90,216,232,.14)` | `rgba(10,127,148,.10)` | 选中态背景、信息 chip |
| `--accent-contrast` | `#04181D` | `#FFFFFF` | 实心 accent 按钮文字 |
| `--ok` / `--ok-soft` | `#4FDDA5` / `rgba(79,221,165,.14)` | `#0C7F5B` / `rgba(12,127,91,.10)` | 正式版、已是最新、成功 |
| `--warn` / `--warn-soft` | `#F2B65A` / `rgba(242,182,90,.14)` | `#99600A` / `rgba(153,96,10,.12)` | 测试版、有新版本、部分失败、限流 |
| `--danger` / `--danger-soft` | `#FF7085` / `rgba(255,112,133,.14)` | `#C2334B` / `rgba(194,51,75,.10)` | 失败、危险操作、过期提示 |
| `--info` / `--info-soft` | `#7AA7FF` / `rgba(122,167,255,.14)` | `#2559C4` / `rgba(37,89,196,.10)` | 高于最新、中性提示、离线 |
| `--focus-ring` | `rgba(90,216,232,.55)` | `rgba(10,127,148,.45)` | `:focus-visible` 外环 |
| `--overlay` | `rgba(3,6,12,.68)` | `rgba(14,23,41,.42)` | 弹层遮罩 |
| `--orbit-line` | `rgba(90,216,232,.10)` | `rgba(10,127,148,.10)` | 背景轨道环/网格线 |
| `--shadow-pop` | `0 18px 48px rgba(0,0,0,.55)` | `0 16px 40px rgba(16,30,54,.16)` | 弹层/抽屉阴影 |
| `--star-glow` | `rgba(233,238,249,.65)` | `rgba(14,23,41,.35)` | 星点 |

语义映射（禁止散落硬编码色值）：`stable→ok`、`prerelease→warn`、`none→text-muted+border-subtle`、`behind→warn`、`equal→ok`、`ahead→info`、`incomparable/unset→text-muted`、`error/danger→danger`、`accent→主操作`。头像主体圆用 `https://avatars.githubusercontent.com`（img 需在 CSP `img-src` 白名单中）。

### 9.3 字体与字号层级

- UI 字体栈：`'Inter', 'HarmonyOS Sans SC', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif`（不引入外网字体，全部系统回退，离线可用）。
- 等宽字体栈（版本号、授权码、时间、计数）：`'JetBrains Mono', 'Cascadia Mono', 'SF Mono', ui-monospace, Menlo, Consolas, 'Liberation Mono', monospace`；`font-variant-numeric: tabular-nums`。
- 字号层级（line-height 写死，避免跨端差）：

| Token | 字号/行高 | 字重 | 用途 |
| --- | --- | --- | --- |
| `--font-2xs` | 11/16 | 500/600 | 表头、徽章、字段标签、状态文本；`letter-spacing:.06em` 仅用于英文大写/标签 |
| `--font-xs` | 12/18 | 400/500 | 描述、次要信息、`@login`、提示 |
| `--font-sm` | 13/20 | 400/500/600 | 表格正文、按钮、输入框、链接、基线状态同排 |
| `--font-md` | 14/22 | 400/500 | 卡片正文、弹层正文、设置项 |
| `--font-lg` | 16/24 | 600 | 卡片仓库名、面板分区标题、弹层标题 |
| `--font-xl` | 20/28 | 600 | 概览指标数字（移动 20，桌面 24）、面板主标题 |
| `--font-2xl` | 24/32 | 700 | 概览指标数字（桌面）、弹层大标题 |
| `--font-3xl` | 32/40 | 700 | 登录页品牌标题、设备授权码（等宽，`letter-spacing:.14em`） |

### 9.4 间距、圆角、描边、层级

- 间距刻度（4px 基准）：`4 / 8 / 12 / 16 / 20 / 24 / 32 / 40 / 48 / 64`。桌面内容左右边距 32、顶栏内边距 24；移动左右边距 16、卡片内边距 14/16、卡片间距 12、区块间距 20。
- 圆角：`4px` 小标/键帽；`8px` 按钮/输入框/下拉；`12px` 卡片/Popover/指标块；`18px` 移动底部弹层顶部/模态；`999px` 胶囊（徽章、chip、分段控件、状态点）。
- 描边：1px（发丝线）；深色不靠阴影分层（仅弹层阴影），浅色卡片阴影 `0 1px 2px rgba(16,30,54,.06)`。
- 高度：桌面控件 36px（按钮/输入/下拉）、分段控件 32px、表头 40px、表格行 72px、顶栏 64px；移动：顶栏 56px、输入/按钮 44px（触控最小 44×44）、底部弹层 handle 区 28px。
- 层级 z-index：内容 `0`；粘性顶栏/表头 `20`；Toast `80`；Popover `40`；底部弹层/抽屉与遮罩 `60`。
- 断点：`desktop ≥ 1024px`（表格布局）；`tablet 640–1023px`（卡片单列，最大宽 760px 居中，左右 24px）；`mobile < 640px`（卡片单列，左右 16px）。Electron 窗口默认 1320×860、最小 960×640（<1024 时自动进入 tablet 卡片布局）。

### 9.5 关键组件规范

**顶栏（粘性，`backdrop-filter: blur(12px)`，bg 为 `--bg-elevated` 92% 透明度）**

- 左：品牌标（16px 轨道星徽 + 等宽/600 字标 `starCheck`，桌面可带 `--text-muted` 12px 副标「观星台」，<1280px 隐藏副标）。
- 右（桌面，从左到右）：同步状态胶囊（高度 32：状态点 + 文案，如"上次同步 12-24 08:15" / "同步中 12/48" / "离线" / "同步有误"；点击等效打开同步相关设置或触发重试？→ 仅展示，不点击，`aria-live="polite"`）；主按钮「刷新同步」（高度 36，accent 实心，带刷新图标；同步中变为旋转图标 +「同步中 n/N」且右侧出现文字按钮「取消」；不可用时 40% 透明禁用）；图标按钮「设置」（36×36，齿轮，`aria-label="打开设置"`）；竖分割线；用户区（头像 28 + 名称）。
- 右（移动，从左到右）：刷新同步图标按钮（44×44，同步中转圈；离线禁用）、设置图标按钮（44×44）、头像按钮（32 圆形，44×44 可点区域，`aria-label="打开设置"`）。

**概览指标条**：5 个指标：`已 Star`（total）、`正式版`（stable）、`测试版`（prerelease）、`无 Release`（noRelease）、`有更新`（needsAttention=behind）。桌面五等分横排，指标数字等宽 24/700，标签 11/500 muted；格间 `--border-subtle` 竖线；`有更新` 数字为琥珀色（>0 时）。移动 2 列网格（第 5 格跨 2 列），数字 20/700；内边距 12 16。指标不受筛选影响（始终是全量口径），`aria-label` 说明"全部已 Star 仓库"。

**筛选工具条**：搜索框（占位"搜索仓库名、描述、topic、语言…"，左侧放大镜，右侧清除按钮，即时过滤 150ms 防抖，不区分大小写）；分类下拉（`全部分类` + 9 类）；分段控件（`全部 / 正式版 / 测试版`，对应 changeType 过滤 `all/stable/prerelease`，注意"测试版"过滤只按 `changeType==='prerelease'`）；排序下拉（`最近更新`（默认 `updatedAt desc`）/ `最近 Star`（`starredAt desc`）/ `名称 A→Z` / `Star 数最多`）。移动：搜索独占一行；其下为横向可滚动行：分类下拉 chip、分段控件、排序下拉。筛选/排序为会话内 UI 状态，不持久化。

**桌面表格**（≥1024）：语义 `<table>`；表头粘性位于顶栏下（`top:64px`，bg `--bg-elevated`，11px muted，`aria-sort` 仅反映排序下拉时的 updatedAt/starredAt/name/stars 不显示箭头也可 → 保持简单：表头文本不带排序交互，排序由工具条控制）。列宽（≥1280）：仓库自适应（最小 260）、分类 128、基线版本 132、最新 Release 190、更新时间 160、变更类型 96、Release 链接 116；1024–1279：分类 112、基线 120、最新 150、更新时间 148、变更类型 88、链接 100、仓库最小 180。行 hover `--bg-surface-hover`，行间 1px `--border-subtle`。单元格垂直居中，两行信息：主值 `--font-sm`、副值 `--font-2xs` muted，间距 2px。可编辑单元格（分类、基线版本）整格作为 `<button>`（视觉去边框，hover 显 `--bg-surface-hover` 圆角 8 + 虚线下划线，focus-visible 显 ring）。骨架行：12px 高圆角条 shimmer（1.6s），仅首次加载/`pending` 时出现。

**移动/平板卡片**（<1024）：`<ul>` 单列；每卡：行 1 = 仓库名（16/600，截断 2 行）+ 右侧变更类型徽章；行 2 = `@owner` + 描述（12 muted，1 行省略）；网格 2×2（`dl`，dt 为 11px muted 标签，dd 为值，间距 10）：分类 chip ｜ 基线版本（值+状态）｜ 最新 Release（tag+title）｜ 更新时间；底栏 = Release 链接整宽按钮「下载 Release」（高 44，描边 `--accent` 35% + accent 文字 + 外链图标；禁用态描边 `--border-subtle` 文字 muted）。卡片圆角 12、描边 `--border-subtle`、bg `--bg-surface`，内边距 14 16。Tablet 卡片内边距 16 20，网格可 4 列（≥760px：分类/基线/最新/更新 一行四格）。

**Popover / 底部弹层**：桌面 Popover 宽 280，`--bg-surface`，圆角 12，描边 `--border-strong`，`--shadow-pop`，内边距 12；出现动画 140ms（opacity+4px 位移）；点击外部/Esc 关闭并还原焦点。移动：底部弹层（宽 100%，顶圆角 18，`--bg-surface`，遮罩 `--overlay`，最大高 85vh，内部可滚动，顶部 handle 条 36×4）。分类编辑：列表项高 40（移动 48），左侧色点/图标占位，当前项 ✓ + `--accent-soft` 背景；末项「恢复自动分类」带刷新图标并显示当前自动结果。基线编辑：说明 12 muted → 输入框（等宽，高 36/44）→ 错误时红字 12 → 底部按钮组右对齐（桌面：「重置为最新」文字按钮 ｜「取消」次按钮 ｜「保存」主按钮）；移动：按钮组上下排列，主按钮整宽在上。

**设置面板**：桌面右侧抽屉宽 420、全高、`--bg-elevated`、左侧 1px 描边、滑入 180ms；移动全屏 sheet（顶圆角 18，从底部滑入 220ms，高度 92vh）。头部：标题「设置」20/600 + 关闭 36×36（移动 44）。分区标题 11px muted + 上间距 24。行样式：标题 14 + 描述 12 muted 左列，控件右列；行间 1px `--border-subtle`。

- **账号**（仅登录后）：头像 40 + 名称/@login + 登录方式胶囊（`OAuth 设备码` / `Personal Access Token`）+「退出登录并清除数据」危险描边按钮（确认弹窗见 5.8；弹窗按钮「取消」次按钮 /「退出并清除」danger 实心）。
- **授权**：`OAuth Client ID` 输入框（等宽 12；占位"留空则使用构建内置 Client ID"；当前来源提示「当前生效：自定义 / 构建内置 / 未配置」；保存即持久化，空=清除覆盖）；说明块（小字 12 muted）：设备码流程步骤 1-2-3、需在 OAuth App 勾选 Enable Device Flow、`read:user` 仅读取公开信息；登录后提供「重新授权（退出并清除后重新登录）」（同退出流程）；未登录时此区同时出现在登录页内联。
- **同步**：「包含测试版」开关（附注"开启后最新 Release 可能为测试版；修改在下次同步后生效"）；「自动同步」开关；「同步间隔」下拉（7 档 + "每 15 分钟"等人话）；只读信息行：`上次成功同步`（北京时间）、`下次自动同步`（约北京时间 HH:mm 或"已关闭"）、`数据缓存`：`N 个仓库 · M 条 Release 记录`；按钮「立即全量同步」（同步中禁用并显示进度）。
- **外观**：三选分段（`深色 / 浅色 / 跟随系统`），即点即生效。
- **关于**：应用名、版本号（`APP_VERSION`）、开源许可（MIT）、GitHub 仓库链接 `https://github.com/ASlien/starCheck`（外跳）、"数据仅保存在本机"声明。

**Toast**：底部居中（桌面距底 24，移动距底 = 24 + safe-area），`--bg-elevated` + 描边 strong + shadow-pop，圆角 10，13px，自动 3.2s 消失（错误 Toast 5s），`role="status"`；同时最多 1 条（新替旧）。

**横幅（Banner）**：位于顶栏与指标条之间，整宽（内容最大宽内），高 40（移动自适应两行），圆角 0/8，`--warn-soft`/`--danger-soft`/`--info-soft` 背景 + 对应文字色 + 左侧图标 + 右侧行动按钮（「重试」「取消同步」「知道了」）。`role="alert"`。

**登录页**：满屏 `--bg-base`；背景：左上/右下两处极低透明度径向光晕（accent 8%）+ 2–3 圈同心轨道环（`--orbit-line` 1px，CSS 圆或 SVG，静止或极慢 120s 旋转，`prefers-reduced-motion` 关闭）+ 散布星点（CSS radial-gradient 多点，静态）。内容居中列：品牌区（轨道星徽 40px + 「starCheck」32/700 + 副标「观星台 · GitHub Star 仓库发布追踪」14 secondary）→ 卡片（宽 420，bg `--bg-surface`，描边 subtle，圆角 18，内边距 28；移动：宽 100%、内边距 20、圆角 12、无描边阴影）→ 卡片底注（12 muted：「仅读取你的 GitHub 公开资料、已 Star 的仓库及其 Releases，不会修改你的任何数据。」）→ 页脚链接行（12 muted：「配置 OAuth Client ID」「外观」「关于」，打开设置面板）。设备码面板：标签「在 GitHub 输入以下授权码」13 secondary → 授权码框（等宽 32/700，`letter-spacing:.14em`，居中，虚线描边 `--border-strong`，圆角 12，bg `--bg-inset`，内边距 16 8；点击整框亦可复制）→「复制授权码」次按钮 → 主按钮「打开 GitHub 授权页 ↗」（整宽 44）→ 状态行（左侧小 spinner 12px + 「等待授权确认…」13 secondary；右侧等宽倒计时「13:42 后失效」12 muted）→「取消」文字按钮居中。复制成功 Toast「授权码已复制」，复制失败 Toast「复制失败，请手动选择授权码复制」（均经 hooks 的 `copyText`，前端不直接访问 clipboard/platform）。登录主按钮：「使用 GitHub 授权登录」（整宽 44，accent 实心，左侧 GitHub mark 图标）。

### 9.6 状态与文案规范（统一到 `format.ts` 常量与 `errors.ts` 默认消息）

- 加载：`bootstrapping` 全屏品牌 + 轨道 loading；列表首次加载骨架行 ×6；行内保存时为该单元格 spinner 且按钮 `aria-busy`。
- 空状态三态：无任何 Star（带主按钮「重新同步」）；筛选无结果（「清除筛选」）；`signed_in` 但尚未成功同步且缓存为空 → 显示"正在等待首次同步"，跟随同步横幅。
- 禁用态：整体 `opacity:.4` + `cursor:not-allowed` + `aria-disabled`，不改变布局宽度。
- 动效：只使用 `opacity/transform`；时长 120–200ms，缓动 `cubic-bezier(.2,.7,.3,1)`；同步旋转 900ms linear 无限；`prefers-reduced-motion: reduce` 时禁用旋转/滑入（保留瞬时切换与静态 spinner 文本）。
- 可访问性：焦点环 2px `--accent` + 2px offset（盒阴影 `0 0 0 4px var(--focus-ring)`）；表格可键盘操作（Tab 到可编辑格 → Enter/Space 打开编辑器 → Esc 关闭回焦）；移动端触控目标 ≥44×44；文本对比度满足 WCAG AA；所有图标按钮具备 `aria-label`；颜色不是唯一信号（色点 + 文本 + 徽章形状）；`lang="zh-CN"`；`<title>starCheck</title>`。
- 文案基调：简短、事实导向、给出下一步。示例：`同步完成：共 128 个仓库，更新 9 个`、`部分仓库同步失败（3 个），成功的数据已保存`、`登录已过期，请重新登录`、`Token 无效或已过期，请重新生成`。

---

## 10. 非功能需求

| 维度 | 要求 |
| --- | --- |
| 平台 | Windows 10+ (x64)、macOS 12+（Electron）；Android 8.0+（API 26+，Capacitor）；现代 Chromium 内核（开发预览） |
| 离线可用 | 断网可打开并浏览本地缓存（只读）；所有静态资源本地打包，无外网字体/CDN 依赖 |
| 性能 | 冷启动到可交互 ≤2.5s（桌面，本地缓存）；1000 仓库筛选/排序交互 ≤100ms；同步 300 仓库（全量，全部成功）在正常网络下 ≤90s（并发 4） |
| 安全与隐私 | Token 仅存安全存储键；Electron `contextIsolation:true / nodeIntegration:false / sandbox:true`，禁用 `window.open` 与任意导航，外链仅白名单 host 经系统浏览器打开；HTTP 仅允许 `api.github.com`、`github.com`；renderer 无 Node 权限；生产 CSP 见 INTERFACE §7.1；不接入任何遥测/统计/广告 |
| 合规 | 仅调用白名单端点；遵守 GitHub API 条款（UA 标识 `starCheck`、限流头处理、不绕过限流）；保留 `LICENSE`（MIT）与第三方许可声明 |
| 可维护性 | 类型全量（`strict`，无 `any` 泄漏到公共签名）；业务逻辑只在 `src/lib/**`，UI 只在组件/feature 内；模块边界见 INTERFACE §2；关键规则有单元测试 |
| 可测试性 | `src/lib/**` 纯逻辑 + 依赖注入（`platform.ts` 测试替身、`runSync({ now })` 时钟注入）；`tests/**` Vitest |
| 可访问性 | §9.6 |

---

## 11. 验收清单（Acceptance Checklist）

**A. 认证**
- [ ] A1 未配置 Client ID 时点击设备码登录 → 出现配置提示，不会发出无效请求。
- [ ] A2 配置有效 Client ID（OAuth App 已启用 Device Flow）→ 显示 8 位 `user_code`、「复制授权码」（`copyText`）成功 Toast「授权码已复制」、倒计时递减、「打开 GitHub 授权页」在系统浏览器打开 `https://github.com/login/device`。
- [ ] A3 在授权页输入码并批准 → 无需手动刷新即进入控制台，顶部显示正确头像与名称。
- [ ] A4 在授权页点取消 → 提示"你拒绝了授权"，可重新发起；授权码过期 → 提示过期并可重新获取；错误 Client ID / 未启用 Device Flow 各有明确内联文案。
- [ ] A5 无效 PAT → «Token 无效或已过期»；合法 PAT（无需任何 scope 即可读公开数据；`read:user` 亦可）→ 进入控制台且设置中登录方式显示「Personal Access Token」。
- [ ] A6 token 在 GitHub 设置中被撤销后重启应用 → 回登录页并显示"登录已过期"提示，本地账号数据已清除。
- [ ] A7 重启应用（token 有效）→ 无需重新登录，直接看到缓存列表并完成静默复验；断网重启 → 可浏览缓存，显示离线标识，刷新禁用。

**B. 数据与合规**
- [ ] B1 网络抓包/日志核对：全流程只出现 §6.1 白名单请求；无 `/search/*`、无他人数据端点、无写方法。
- [ ] B2 首次同步后列表仓库数量、名称、owner 与 GitHub 已 Star（公开）仓库一致。
- [ ] B3 取消 Star 一个仓库并同步 → 该仓库从列表消失，其手动分类/基线也消失；Toast 计入"移除 1"。
- [ ] B4 切换另一 GitHub 账号登录 → 列表中不出现上一账号任何仓库；`sc.v1.repos` 等账号键已被清空重写。
- [ ] B5 同步中 `/user/starred` 失败（断网模拟）→ 本地原有列表原样保留，显示错误横幅。
- [ ] B6 模拟 403 限流（`x-ratelimit-remaining:0`）→ 显示含北京时间的恢复时刻横幅；到点前自动同步不发起请求。
- [ ] B7 模拟单仓 500/404：404 → 该仓显示"暂无 Release"不算失败；500 → 已有数据的仓库保留旧值、最终为"部分成功"横幅；无旧数据的新仓显示"获取失败"。

**C. 字段语义**
- [ ] C1 更新时间展示为 `YYYY-MM-DD HH:mm` 且等于 `published_at` 的 UTC+8 值（如 API `2026-12-24T00:15:00Z` → `2026-12-24 08:15`；`2026-12-24T16:30:00Z` → `2026-12-25 00:30`）。
- [ ] C2 正式 Release → 徽章「正式版」，tag 主色；prerelease → 「测试版」琥珀色；无 Release → 「无 Release」中性。
- [ ] C3 关闭「包含测试版」并同步：只有 prerelease 的仓库显示「暂无 Release」/链接禁用；有正式版的仓库显示最新正式版而非更新的测试版。开启后恢复为最新测试版且徽章「测试版」。
- [ ] C4 首次同步建立基线 = 当时最新 tag（原样保留 `v`）；之后新版本发布并同步 → 基线不变、状态「有新版本」、顶部「有更新」+1。
- [ ] C5 版本比较用例：`v1.2.0` vs `1.2.0` → 已是最新；`1.10.0` > `1.9.9`；`2.0.0-beta.1` < `2.0.0` 且 > `1.9.0`；`v1.2` == `1.2.0`；`nightly-1` vs `v1.0.0` → 无法比较。
- [ ] C6 手动基线保存 → 立即反映；再次全量同步后仍保持；「重置为最新」后回到最新 tag；无 Release 仓库重置后回到「未设基线」。
- [ ] C7 分类：topics 含 `awesome` 的仓库归「学习与资源」；含 `react` → 「前端与 UI」；无 topics 的 `Go` 仓库 → 「后端与云原生」；均无 → 「未分类」。手动改分类后被同步保留；「恢复自动分类」立即回到规则结果。
- [ ] C8 Release 链接：动作文案三端统一——桌面表格「下载」，移动/平板卡片「下载 Release」；点击用系统默认浏览器直接打开 `https://github.com/{owner}/{repo}/releases/tag/{tag}`（最新 Release 页面，无中间页）；无 Release 时按钮禁用；应用内不出现新窗口/WebView。

**D. 三端界面**
- [ ] D1 Electron 窗口 ≥1024px 显示表格，7 列齐全按序排列；缩到 <1024px 自动切为卡片且字段内容不丢。
- [ ] D2 Android 竖屏卡片按 仓库名/徽章 → 描述 → 分类/基线/最新/更新时间 → Release 链接 的顺序展示；横屏/大屏（≥640dp）仍可正常浏览；底部安全区不被导航栏遮挡。
- [ ] D3 三端顶部均可见当前用户头像 + 名称、刷新同步按钮、设置入口。
- [ ] D4 深色/浅色/跟随系统切换即时生效并跨重启保持；浅色下所有文本对比度通过抽检（muted 仍可读）。
- [ ] D5 设置面板：桌面右侧抽屉、移动底部弹层；修改间隔/开关/主题后重启保持；显示上次成功时间。
- [ ] D6 Android 实体/手势返回键（Capacitor 端）：有浮层（设置面板 / 底部弹层 / 编辑 Popover / 确认弹窗）时，按一次返回键只关闭**最顶层**浮层且不退出应用，连续按逐层关闭；无浮层时按返回键退出应用（`App.exitApp()`）。前端通过监听 `window` 的 `starcheck:back` 事件消费（`preventDefault()`），事件与默认退出由 platform 层统一派发；Electron / Web 不涉及。
- [ ] D7 同步中：进度条与 `n/N` 更新，可取消；取消后数据与同步前一致。
- [ ] D8 空状态 / 筛选无结果 / 离线 / 过期 / 限流 五类状态在三端均有对应呈现，文案一致。

**E. 工程**
- [ ] E1 `npm run typecheck`、`npm run test`、`npm run build` 通过；`npm run test` 覆盖 INTERFACE §12 所列用例。
- [ ] E2 产物：Electron 打包（Windows 安装包/便携产物、macOS dmg/zip 至少其一可运行）、Android debug APK 可安装运行；CI 工作流成功构建。
- [ ] E3 仓库根 README 包含：简介、功能、截图/界面说明、架构、三端运行与构建步骤、OAuth App 创建与「Enable Device Flow」说明、隐私与端点白名单、已知限制（见 §12）、许可。
- [ ] E4 文件所有权符合 INTERFACE §1（后端/前端目录互不越界，`docs/` 与 README 由主理人维护）。
- [ ] E5 品牌名统一为 `starCheck`（小写 s、大写 C）：文档标题、`productName`、窗口标题、`<title>`、Android `appName`、`APP_NAME`、User-Agent、界面字标均一致；仓库名仍为 `ASlien/starCheck`。
- [ ] E6 CI（GitHub Actions）包含 Windows、macOS、Android 构建任务；任一平台（含 macOS）构建/打包失败必须令工作流失败，无 `continue-on-error` 掩盖。

---

## 12. 风险、已知限制与待裁决问题

**已知限制（写入 README「已知限制」）**

1. 私密仓库（private starred）不纳入（需 `repo` scope）；N3。
2. Android 端安全存储当前使用 Capacitor Preferences（应用私有目录，非系统级加密）；若需硬件支持加密需引入额外原生插件，超出本期依赖范围。详见待裁决 Q2。
3. `includePrerelease=true` 时仅从最近 20 条 Release 中判定 `latestStable/latestPrerelease`；`latest`（最新一条）不受影响。
4. 未做 ETag 条件请求缓存：每次全量同步对每个仓库 1 次（或 2 次）请求；Star 很多且间隔很短时更容易触发 5000 次/小时的主限额。
5. 版本比较为 semver 风格启发式，不识别 CalVer/自定义命名，显示"无法比较"。
6. 浏览器（web）预览模式受 GitHub OAuth 端点 CORS 限制，仅作开发预览；正式使用请用 Electron 或 Android 包（原生 HTTP 通道不受 CORS 影响）。
7. `includePrerelease=false` 时只认正式版：仅有测试版的仓库视为"暂无 Release"。

**主理人裁决记录（2026-12-24 已全部确认，已落入 PRD 与 INTERFACE）**

| 编号 | 问题 | 裁决结果 |
| --- | --- | --- |
| Q1 | 是否需要用 `repo` scope 支持私密 Star 仓库的 Release？ | 否，仅 `read:user`；私密 Star 仓库不纳入范围，并在 README 声明 |
| Q2 | Android 端 token 存储是否接受 Capacitor Preferences（未加密）？ | 接受，README 标注限制；不引入第三方加密插件 |
| Q3 | 应用标识与品牌名 | 应用 ID 统一 `io.github.aslien.starcheck`；**品牌/产品名统一为 `starCheck`（小写 s、大写 C）**，用于文档标题、productName、窗口名、页面 title、appName、User-Agent、界面字标；仓库 `ASlien/starCheck` |
| Q4 | `includePrerelease` 与 `autoSync` 默认值 | 均为 `true`；间隔默认 60 分钟 |
| Q5 | 版本比较中 `ahead`（基线高于最新）是否算"有更新" | 否；仅 `behind` 计入 |
| Q6 | 长仓库描述是否在桌面表格显示 | 显示 1 行省略（不占额外行高，72px 行内） |
| Q7 | CI 是否需要自动构建 macOS 产物（需 macOS runner 额度） | **必须包含**；macOS 构建/打包失败必须使工作流失败，**不得用 `continue-on-error` 掩盖** |

---

## 13. 参考来源

- GitHub Docs — Authorizing OAuth apps（Device flow 请求/轮询参数、默认 `expires_in=900`、`interval=5`、错误码 `authorization_pending/slow_down/expired_token/access_denied/device_flow_disabled/incorrect_client_credentials`、需在应用设置中启用 device flow、`client_secret` 不需要）：https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps
- GitHub Docs — REST API Releases（`/releases/latest` 返回最新非 prerelease、非 draft 发布，无发布返回 404；release 字段 `tag_name/name/html_url/published_at/prerelease/draft/created_at`；List releases 支持 `per_page` 最大 100、默认 30）：https://docs.github.com/en/rest/releases/releases
- 需求原文与技术路线锁定项（团队主理人任务书，本文件 §1–§2 即其产品化表述）。

---

*本文档与 `docs/INTERFACE.md` 共同构成 Phase 1 定稿。定稿后如需改动，须经主理人确认并同步前后端两端工程师。*
