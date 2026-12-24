<div align="center">

# starCheck 观星台

**英文名 starCheck · 中文名 观星台 · 只盯着你 Star 过的仓库**

把「我 Star 过的仓库哪些发了新版本」变成一张清晰、安静的观星台。  

[![License: MIT](https://img.shields.io/badge/License-MIT-5AD8E8.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Android-070B14?logo=github)](https://github.com/ASlien/starCheck)
[![Tests](https://img.shields.io/badge/tests-274%20passed-4FDDA5.svg)](#测试与质量)

</div>

---

## 界面预览

| 主控制台 · 深色 | 主控制台 · 浅色 |
| --- | --- |
| ![主控制台深色](docs/screenshots/console-desktop-dark.png) | ![主控制台浅色](docs/screenshots/console-desktop-light.png) |

| 登录 / 授权码 | 移动端 · Android 卡片 |
| --- | --- |
| ![登录页](docs/screenshots/login-desktop-dark.png) | ![移动端主控制台](docs/screenshots/console-mobile-dark.png) |

| 设置抽屉 | 分类与基线编辑 |
| --- | --- |
| ![设置抽屉](docs/screenshots/settings-desktop.png) | ![分类与基线编辑](docs/screenshots/category-baseline-editor.png) |

| 部分仓库失败（保留已成功数据） | 触发限流（保留已有缓存） |
| --- | --- |
| ![部分失败状态](docs/screenshots/console-partial-failure.png) | ![限流状态](docs/screenshots/console-rate-limit.png) |

更多截图：[移动端登录页](docs/screenshots/login-mobile-dark.png)、[登录页浅色](docs/screenshots/login-desktop-light.png)、[设备授权码面板](docs/screenshots/device-code.png)、[360px 窄屏](docs/screenshots/console-mobile-360.png)。

> 截图来自真实构建产物的无头浏览器验收；数据由验收脚本注入，不包含真实用户凭证。完整索引见 [`docs/screenshots/`](docs/screenshots/) 与 [`docs/QA_REPORT.md`](docs/QA_REPORT.md)。

---

## 这个应用解决什么

GitHub 的 Star 列表只告诉你「收藏了什么」，不告诉你「收藏的东西最近发了什么」。starCheck 把两者接起来：

- **只读你已 Star 的仓库**——不搜索、不推荐、不读取其他用户或其他仓库的数据。
- **最新 Release 一屏看完**——仓库名称、分类、基线版本、最新 Release、更新时间、变更类型、Release 下载链接，7 个字段一个不少。
- **时间统一为北京时间（UTC+8）**——无论设备在哪个时区，`更新时间` 永远按 `Asia/Shanghai` 渲染为 `YYYY-MM-DD HH:mm`。
- **基线版本帮你判断「要不要更新」**——首次同步自动把当时的最新 Release 设为基线；之后可从该仓库已发布的所有版本中检索选择，同步不会偷偷覆盖。
- **更新记录悬停即看**——鼠标移到「基线版本」或「最新 Release」的版本号上，弹出对应版本的更新记录；窗口自适应大小、内容超长可滚动，鼠标挪开即隐藏。
- **三端一致的交互**——桌面用 7 列表格，平板/手机用同字段卡片；同一套设置抽屉、编辑弹层、同步状态与错误提示。

### 功能清单

- **GitHub 授权登录（OAuth Device Flow）**：获取授权码 → 在 GitHub 输入 → 应用自动轮询完成登录；不接触 Client Secret。（**Windows 客户端自 v1.0.1 起不使用 OAuth 设备码**，仅保留下一条 Token 登录。）
- **Personal Access Token / 授权码登录**：粘贴 GitHub Token 即登录；Windows 客户端唯一登录方式，macOS / Android 作为备用方式。
- **整表对账同步**：分页读取当前账号的 `/user/starred`，不在列表里的仓库（已取消 Star）会从本机清除。
- **最新 Release 抓取**：每个仓库一次请求；单仓失败只影响该行，不覆盖旧数据；支持包含/排除测试版。
- **筛选、搜索、排序**：按分类、正式版/测试版、仓库名、描述、topic、语言即时过滤；顶部「已 Star / 正式版 / 测试版 / 无 Release / 有更新」统计项均可点击，按对应口径筛选下方列表（数字始终为全量统计，再次点击或点「已 Star」恢复全部）。
- **分类可改**：内置 9 类确定性自动分类（基于 topics / 仓库名 / 语言），任意仓库可手动改类或恢复自动。
- **基线可改（检索选择）**：打开基线编辑弹层会分页读取该仓库已发布的所有版本（排除草稿），可按版本号/标题/日期检索并点选；不支持手动输入任意版本号。基线与最新 Release 做版本比较，展示「已是最新 / 有新版本 / 高于最新 / 无法比较 / 未设基线」。
- **更新记录悬浮提示**：最新 Release 与基线版本各自的 Release Notes（`body`）默认隐藏，悬停对应版本号显示，自适应宽高、可滚动、移开即收起。
- **同步设置**：包含测试版、自动同步开关、7 档同步间隔、上次/下次同步时间、缓存统计、立即全量同步。
- **离线可读**：断网或会话恢复校验失败时仍可查看上次成功同步的缓存，联网后自动复验并同步。
- **深色 / 浅色 / 跟随系统**：默认「夜间天文台」深色主题，浅色为冷调晨光台站。
- **键盘与无障碍**：浮层焦点陷阱与还原、Esc/Android 返回键逐层关闭、触控目标 ≥44px、`prefers-reduced-motion` 适配。

---

---

## 快速开始

### 1. 直接用（已构建产物）

从 [GitHub Releases](https://github.com/ASlien/starCheck/releases) 下载对应平台文件（若尚无 Release，可按下方「本地开发」或「持续集成」自行生成）：

- **Windows**：`starCheck-<version>-win-x64-setup.exe`（NSIS 安装包）或 `starCheck-<version>-win-portable-x64.exe`（免安装便携版，双击即运行、无需管理员权限）；均未签名，SmartScreen 提示时选择「更多信息 → 仍要运行」。v1.0.1 起仅使用 GitHub Token（授权码）登录，网络请求走 Electron `net.fetch` 以兼容系统代理与证书；v1.0.2 起基线改为检索选择已发布版本，并支持悬停查看更新记录。
- **macOS**：`starCheck-<version>-mac-x64.dmg` / `starCheck-<version>-mac-arm64.dmg`（未签名、未公证；首次打开请右键 →「打开」，或 `xattr -dr com.apple.quarantine /Applications/starCheck.app`）。
- **Android**：`starCheck-<version>-android.apk`（调试签名，仅用于安装体验；首次安装需允许「安装未知来源应用」）。

### 2. 配置 GitHub OAuth（约 2 分钟，只需一次）

OAuth Device Flow **不需要 Client Secret**。你需要一个自己的 OAuth App Client ID：

1. 打开 GitHub **Settings → Developer settings → OAuth Apps → New OAuth App**（[直达](https://github.com/settings/developers)）。
2. 填写：
   - **Application name**：`starCheck`
   - **Homepage URL**：`https://github.com/ASlien/starCheck`
   - **Authorization callback URL**：`http://localhost`（Device Flow 不会使用回调，但该字段必填）
3. 创建后进入该 OAuth App 详情，勾选 **Enable Device Flow** 并保存。
4. 复制 **Client ID**（`Ov23li…` 形式；不要复制 Client Secret）。
5. 打开 starCheck → 右上角 **设置 → 授权与账号 → OAuth Client ID**，粘贴保存。也可以在构建时注入：`VITE_GITHUB_CLIENT_ID=你的ClientID npm run build`。

> 也可以不创建 OAuth App：在登录页切换到 **Personal Access Token**，粘贴一个最小权限的 classic PAT（勾选 `read:user`，不需要 `repo`）。Token 只用于读取你的公开资料与公开 Star。

### 3. 登录并同步

1. 点击 **使用 GitHub 授权登录**，界面会显示一次性授权码（如 `WDJB-MJHT`）。
2. 点 **打开 GitHub 授权页**，在浏览器输入授权码并 Approve。
3. 应用自动轮询拿到 Token，读取当前用户资料，随后自动执行首次全量同步。
4. 之后顶栏 **刷新同步** 可随时手动同步；默认每 60 分钟自动增量同步（可在设置中关闭或调整间隔）。

---

## 权限、隐私与数据边界

### 只访问这些 GitHub 端点

| 用途 | 方法与端点 | 说明 |
| --- | --- | --- |
| 读取当前用户 | `GET https://api.github.com/user` | 仅用于头像、显示名、登录名与身份校验 |
| 读取已 Star 仓库 | `GET https://api.github.com/user/starred?per_page=100&page=N` | 只返回 **当前 Token 对应用户** 的 Star；分页拉全 |
| 读取最新 Release | `GET https://api.github.com/repos/{owner}/{repo}/releases/latest` 或 `.../releases?per_page=100&page=1` | 仅对本次 `/user/starred` 返回的 `owner/repo` 发起，调用前再次校验仓库名格式；保留 `body` 用于更新记录 |
| 检索已发布版本 | `GET https://api.github.com/repos/{owner}/{repo}/releases?per_page=100&page=N` | 仅在打开某仓库的基线选择器时按需分页拉取全部已发布版本（排除 draft），缓存到本机 |
| 设备码登录 | `POST https://github.com/login/device/code` | scope 仅 `read:user` |
| 换取 Token / 轮询 | `POST https://github.com/login/oauth/access_token` | 仅 Device Flow；无 Client Secret |

**明确不做**：不调用搜索、趋势、关注列表、其他用户 Star、仓库内容、Issue/PR 等任何接口；不写入 GitHub（Star/取消 Star、提交、Issue 等全部不做）；不加载任何第三方分析、广告或远程字体。

### Token 存在哪里

| 平台 | 存储位置 | 保护级别 |
| --- | --- | --- |
| Windows / macOS（Electron） | 应用 `userData/secure-store.json` | 经 Electron `safeStorage` 加密（Windows DPAPI / macOS Keychain）；加密不可用时登录报错，**绝不落明文** |
| Android | 应用私有 SharedPreferences（`@capacitor/preferences`，键前缀 `secure:`） | 应用沙箱私有、`allowBackup=false`；**非系统级硬件加密**，root/调试设备上不应视为绝对安全 |
| Web 预览 | `localStorage` | 明文，仅本地开发预览；不要把 Web 版部署到公网当作正式产品使用 |

- 退出登录会清除 Token、用户资料、仓库、Release、分类/基线与同步状态；应用设置（Client ID、主题、同步间隔/开关）保留。
- 切换账号（新 Token 对应不同 GitHub 数字 ID）时不会沿用旧账号缓存。
- **范围说明**：OAuth 申请 `read:user`，不申请 `repo`；因此「私密仓库的 Star」不在同步范围内，只同步公开 Star 的仓库。这是为了贯彻最小权限。

---

## 字段口径

| 列表字段 | 取值规则 |
| --- | --- |
| **仓库名称** | `owner/name` + 仓库描述、语言、Star 数等辅助信息；点击名称用系统浏览器打开仓库主页 |
| **分类** | 自动分类 9 类：学习与资源 / AI 与应用 / 移动与跨端 / 前端与 UI / 后端与云原生 / 数据与算法 / 开发工具 / 安全与网络 / 未分类。依据 topics、仓库名 token、语言确定性归类；可手动覆盖或恢复自动 |
| **基线版本** | 首次同步到可用 Release 时自动初始化（`source=init`）；之后只由用户手动编辑或重置为最新；与最新 Release 按语义化版本规则比较，`最新 > 基线` 计为「有新版本」 |
| **最新 Release** | 开启「包含测试版」：取最近发布的 Release（可为测试版）；关闭：取最新正式 Release。「最近」按 `published_at`（回退 `created_at`）判断 |
| **更新时间** | 最新 Release 的 `published_at`，**统一按北京时间 `Asia/Shanghai` 显示为 `YYYY-MM-DD HH:mm`**；无 Release 显示 `—` |
| **变更类型** | 最新 Release 为预发布 → **测试版**；正式发布 → **正式版**；无 Release 或抓取失败 → 不归入正式/测试 |
| **Release 链接** | 桌面「下载」/ 移动「下载 Release」；点击后经系统默认浏览器**直接打开最新 Release 页面**下载，无中间详情页；无 Release 时禁用 |

> 基线版本只能从该仓库已发布的版本列表（排除草稿）中检索点选，不再接受手动输入任意字符串；弹层内可按 tag、标题或北京时间搜索。

---

## 同步机制

- **对账身份**：以 GitHub 数字 `repoId` 为键，仓库改名不会丢失分类与基线；本次 `/user/starred` 中消失的仓库会被删除。
- **原子性**：手动取消同步或 Token 失效（401）时，本次不写入任何数据；GitHub API 限流导致的中断会把已经成功抓取的部分安全落盘，并明确提示「部分完成」。
- **单仓容错**：某个仓库的 Release 接口 500/403/404 不会覆盖该仓已有的成功记录；列表中有失败数量与重试提示。
- **节省额度**：每轮占用 `1（用户）+ 1（Star 列表）+ N（Release）` 次请求。GitHub 认证用户限额 5,000 次/小时；同步并发为 4；增量模式会跳过 `pushed_at` 未变化且抓取规则未变的仓库。
- **自动同步**：登录后、应用回到前台、网络恢复时按条件触发；限流后按 `retry-after` 退避，不会硬撞。
- **离线**：已有缓存时可离线阅读；新登录会话在无法联网校验时不会误清数据。

---

## 技术架构

```text
src/
├─ App.tsx                 # 根组件：Provider → 登录 / 控制台 + 浮层栈
├─ main.tsx                # 渲染入口（只引入样式并挂载 App）
├─ assets/                 # 自绘内联 SVG 图标与轨道星徽
├─ components/             # 浮层栈、Popover/底部弹层、确认框、Toast、Banner、头像…
├─ features/
│  ├─ auth/                # 登录页、设备码面板、PAT 表单、启动屏
│  ├─ console/             # 顶栏、指标条、筛选条、7 列表格、移动卡片、编辑弹层、空态
│  └─ settings/            # 设置抽屉/底部 sheet：账号、授权、同步、外观、关于
├─ hooks/                  # 模块级 store + useSyncExternalStore；AppStateProvider 与各控制器
├─ lib/                    # 纯 TS：GitHub 白名单客户端、认证、同步引擎、持久化、分类、版本、时间
└─ styles/                 # CSS Tokens + 响应式布局（无 UI 框架）

electron/                  # Windows / macOS 主进程 + preload（安全 IPC：HTTP 代理、safeStorage、外链）
android/                   # Capacitor Android Gradle 工程（应用 ID io.github.aslien.starcheck）
scripts/                   # 图标生成、Electron 开发启动、Android 构建脚本
resources/icon.svg         # 统一品牌图标源
build/                     # 生成的三端图标（png / ico / icns）
tests/                     # Vitest：数据层、同步、分类、版本、钩子、Electron 壳（274 用例）
qa/                        # 独立验收：E2E 脚本、静态安全审计、截图与留痕（依赖隔离在 qa/node_modules）
docs/                      # PRD、接口契约、QA 验收报告、截图
.github/workflows/         # CI 与三端 Release 工作流（启用说明见「持续集成与发布」；模板亦存 docs/ci/）
```

- **零 UI 框架、零状态库、零路由库、零远程字体**：React 19 + TypeScript 5.9 + Vite 7 + 原生 CSS。
- **原生壳无运行时第三方依赖**：Electron 主进程只用 Node/Electron 内置模块；Capacitor 只使用官方 App / Browser / Preferences 插件。
- **设计语言**：「夜间天文台 / 轨道仪表」——深空底、青色主操作、等宽版本号与时间、色点 + 文本双编码状态、低对比轨道环背景；浅色主题为同一套 token 的冷调映射。

---

## 本地开发

**前置条件**：Node.js ≥ 22、npm ≥ 10。构建 Android 额外需要 JDK 21 + Android SDK（API 35，设置 `ANDROID_HOME` 或 `android/local.properties`）。Electron 开发需要可用的 Electron 二进制（首次 `npm install` 会下载；如遇代理证书问题请配置 `ELECTRON_MIRROR` / `NODE_EXTRA_CA_CERTS`）。

```bash
npm install
cp .env.example .env.local        # 可选：填入 VITE_GITHUB_CLIENT_ID

npm run dev                        # Web 预览（仅开发；Token 明文存 localStorage）
npm run typecheck                  # TypeScript 严格检查（应用 + Node 配置）
npm test                           # Vitest：11 文件 / 274 用例
npm run build                      # 生产构建 → dist/

npm run electron:dev               # Electron 开发窗口（Windows / macOS）
npm run electron:build             # 当前平台安装包 → release/
npm run android:sync               # 构建 Web 并 cap sync android
npm run android:build:debug        # 需要 JDK 21 + Android SDK → release/starCheck-<version>-android.apk
npm run icons                      # 修改 resources/icon.svg 后重生成全平台图标
```

**常用脚本**

| 脚本 | 作用 |
| --- | --- |
| `dev` / `build` / `preview` | Vite 开发 / 生产构建 / 本地预览 |
| `typecheck` | `tsc --noEmit`（应用与 Node 两套 tsconfig） |
| `test` | 全部 Vitest 单元测试 |
| `dev:electron` / `electron:dev` | 启动 Vite + Electron 开发窗口 |
| `electron:build` / `electron:pack` | 生成当前系统安装包 / 未打包目录 |
| `build:win` | 构建仅 Token 登录（`--mode win-pat-only`）的 Windows 前端产物 |
| `build:win:portable` | 构建 Windows 免安装便携版单文件 EXE（`release/starCheck-<version>-win-portable-x64.exe`） |
| `android:sync` / `android:build:debug` | 同步 Capacitor 工程 / Gradle 构建 Debug APK |
| `check:electron` | 校验主进程、安全辅助模块与 preload 语法 |
| `check:android-res` | 静态核对 Android XML 资源引用，提前发现缺失的 color/drawable/style 等 |
| `smoke:electron` | 以真实 Electron 加载生产构建，断言 `app://starcheck/index.html` 渲染成功且无控制台错误（无 GPU 会话追加 `-- --disable-gpu --no-sandbox`） |
| `icons` | 从 SVG 生成 PNG/ICO/ICNS 与 Android 图标、启动图 |

### 环境变量

| 变量 | 位置 | 说明 |
| --- | --- | --- |
| `VITE_GITHUB_CLIENT_ID` | `.env.local` / CI Secrets | 构建期内置 OAuth Client ID；应用设置中填写的值优先于它 |
| `VITE_DEV_SERVER_URL` | 仅开发 | `electron:dev` 自动传入，无需手动设置 |

> 不要提交 `.env`、`.env.local`、Token 或任何密钥。

---

## 持续集成与发布

流水线定义见 [`docs/ci/ci.yml`](docs/ci/ci.yml) 与 [`docs/ci/release.yml`](docs/ci/release.yml)（源码工作区也保留了 `.github/workflows/` 同名文件）：

- **CI**：push / PR / 手动触发 → `npm ci` → 类型检查 → 274 项单测 → Electron 语法校验 → Android 资源引用核对 → Web 构建并上传 `dist`。
- **Release**：推送 `v*` 标签或手动触发 → Windows / macOS / Android 三端并行打包。

| Job | Runner | 产出 |
| --- | --- | --- |
| `windows` | `windows-latest` | NSIS x64 安装包 `starCheck-<version>-win-x64-setup.exe` + 便携版 `starCheck-<version>-win-portable-x64.exe` |
| `macos` | `macos-latest` | x64 / arm64 的 `.dmg` 与 `.zip`（未签名） |
| `android` | `ubuntu-latest`（Temurin JDK 21，使用 Runner 预装 Android SDK） | `starCheck-<version>-android.apk` |

推送 `v*` 标签时，三端 job 全部成功后会创建 GitHub Release 并附加下载文件；任一平台失败都会使工作流失败，不使用 `continue-on-error` 掩盖问题。

> **启用 GitHub Actions**：GitHub 要求推送 `.github/workflows/**` 的令牌额外具备 `workflow` 权限。本仓库初始化所用 `gh` 令牌仅含 `repo / read:org / gist`，被 GitHub 拒绝写入该目录，因此当前将工作流定义保存在 `docs/ci/`。维护者在本机执行以下命令即可启用：
>
> ```bash
> gh auth refresh -h github.com -s workflow
> mkdir -p .github/workflows && cp docs/ci/*.yml .github/workflows/
> git add .github/workflows && git commit -m "ci: enable workflows" && git push
> # 可选：验证三端构建并生成 GitHub Release
> git tag v1.0.0 && git push origin v1.0.0
> ```
>
> 验证通过后，也可将上面的工作流副本复制回 `.github/workflows/` 并删除 `docs/ci/`。

> 说明：正式分发到商店/大规模用户前，应为 Windows 配置代码签名证书、为 macOS 配置 Developer ID 签名与公证、为 Android 配置自己的 release keystore，而非当前的未签名 / Debug 签名产物。

---

## 测试与质量

- **单元测试**：`tests/` 下 12 个测试文件、281 个用例，覆盖 UTC+8 时间与跨日换算、版本比较、分类规则、GitHub 端点与错误映射、对账/取消/限流/401 原子性、基线生命周期、设备码状态机、存储、React 状态钩子与 Electron 自定义协议安全；全部使用假适配器，不发真实网络。
- **端到端与视觉验收**：验收目录 `qa/` 使用真实构建产物 + 无头浏览器（把时区设为 `America/Los_Angeles`）+ 协议级 Mock GitHub，10 个场景 **221 通过 / 0 失败**，覆盖设备码与 PAT 登录、分页对账、字段与北京时间、下载外链、分类/基线编辑、取消/失败/限流/401/离线、退出与切换账号、移动卡片与 Android 返回键浮层栈；另完成 42 项静态安全断言。
- **Electron 生产冒烟**：`npm run smoke:electron -- --disable-gpu --no-sandbox` 用真实 Electron 37 加载生产构建，确认 `app://starcheck/index.html` 渲染登录页、`console errors=[]`。
- **Android 资源核对**：`npm run check:android-res` 校验 XML 内全部 `@color/@drawable/@mipmap/@style/@string/@xml` 引用均可解析；真实 Gradle 编译与 APK 运行留待 CI 或带 Android SDK 的机器执行。
- **原生壳安全**：Electron 开启 `contextIsolation` + `sandbox`、禁用 `nodeIntegration`、拒绝新窗口与权限请求；API 端点与仓库名来源双重校验；不含 `eval` / `dangerouslySetInnerHTML` / 硬编码凭证。
- 完整结论、证据、缺陷闭环与未实测项见 [`docs/QA_REPORT.md`](docs/QA_REPORT.md)。

---

## 已知限制

- **三端构建边界**：本机验收覆盖 Web 构建、无头浏览器 E2E 与 Electron 壳层代码审计；Windows 安装包、macOS 安装包和 Android APK 需由 CI 或带对应 SDK 的机器构建。macOS 产物无法在 Windows 上构建或运行验证。
- **私密仓库 Star 不同步**：OAuth 仅 `read:user`；如未来需要，可自行改建为带 `repo` 权限的 OAuth App，但这会显著扩大权限，默认不提供。
- **Android 凭证保护级别**：使用应用私有 Preferences 而非系统级 Keystore 硬件加密；正式发行建议替换为 EncryptedSharedPreferences 或原生 Keystore 插件。
- **Android 产物为 Debug 签名**：便于直接安装体验，不适合直接上架应用商店。
- **自动同步只在应用运行时生效**：不注册后台服务/开机自启；关闭应用后不会轮询。
- **无写操作、无多账号并存、无仓库详情页**：这是刻意收敛的范围（详见 `docs/PRD.md` §2.2 不做清单）。
- **Release 字段来源**：只读取 GitHub Releases；没有发布 Release 的仓库会显示「无 Release」，不会用 Tag 或 commit 推断版本。

---

## 文档

- [产品需求文档（PRD）](docs/PRD.md)
- [前后端接口与模块契约](docs/INTERFACE.md)
- [独立测试验收报告](docs/QA_REPORT.md)
- [环境变量示例](.env.example)

## 许可证

[MIT](LICENSE) © 2026 ASlien
