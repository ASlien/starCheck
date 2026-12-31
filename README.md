<div align="center">

# starCheck 观星台

**英文名 starCheck · 中文名 观星台 · 只盯着你 Star 过的仓库**

把「我 Star 过的仓库哪些发了新版本」变成一张清晰、安静的观星台。  

[![License: MIT](https://img.shields.io/badge/License-MIT-5AD8E8.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Android-070B14?logo=github)](https://github.com/ASlien/starCheck)
[![Tests](https://img.shields.io/badge/tests-548%20passed-4FDDA5.svg)](#测试与质量)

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
- **最新 Release 一屏看完**——仓库名称、分类、基线版本、最新 Release、更新时间、变更类型、Release 下载链接。
- **时间统一为北京时间（UTC+8）。
- **基线版本帮你判断「要不要更新」**——首次同步自动把当时的最新 Release 设为基线；之后可从该仓库已发布的所有版本中检索选择，同步不会覆盖。
- **更新记录悬停即看**——鼠标移到「基线版本」或「最新 Release」的版本号上。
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
- **在线检查更新**：设置 →「更新」中可查看当前版本、一键检查 GitHub Releases 上的最新版本，并展示新版本标题、发布时间与更新记录摘要；检查失败给出可读原因并可重试。
- **自动检查更新开关**：默认开启；启动后约 2.5 秒静默检查一次（距上次成功检查超过 24 小时才检查），之后每 6 小时检查一次；发现新版本时在控制台顶部显示可关闭的提示横幅（同一版本关闭后不再自动弹出）。不登录也可工作，检查记录保存在本机（不随退出登录清除）。
- **Windows 安装版应用内自动更新**：发现新版本后可直接在应用内「下载并安装」——显示下载进度（百分比 + 已下载/总大小）、可取消，下载完成后「重启并安装」静默启动安装包并退出应用；其余平台（便携版 / macOS / Android / Web）为检查 + 「前往下载页」。
- **下载线路与加速代理（v1.1.4）**：设置 →「更新」可选下载线路——**自动**（默认，下载前对直连与各加速代理各做一次 256 KiB 小流量测速，选最快线路下载，失败按速度降序回退）、**仅 GitHub**（直连）或**仅加速代理**；内置 `gh-proxy.com` / `gh-proxy.org` 两个 https 前缀预设，也可自定义 https 前缀（必须 https、不含 query/fragment，自动补尾部 `/`）。进度区显示当前实际使用的线路（`GitHub` 或代理域名）。仅作用于 Windows 安装版的应用内安装包下载，更新检查（`api.github.com` JSON）始终直连。
- **同步线路与加速代理（v1.1.5）**：设置 →「同步」可选同步线路（仅桌面客户端显示）——**直连 GitHub**（默认，不把 Token 交给任何代理）或**加速代理**（把拉取已 Star 仓库、Release 与账号资料（`/user`）的 `api.github.com` 请求经代理前缀转发；代理传输失败、超时或返回自身错误页时自动回退直连，GitHub 真实业务错误不误回退）。内置 `gh-proxy.com` / `gh-proxy.org` 预设与自定义 https 前缀（与下载线路各自独立配置）；开启代理时界面会持续提示「Token 会经过该代理服务器」，OAuth 设备码端点（`github.com`）永不代理。
- **git 仓库拉取加速（v1.1.5）**：仓库自带零依赖脚本 `scripts/git-accelerate.mjs`——`setup` 写入 git 原生 `url.*.insteadOf` / `pushInsteadOf`，让 `https://github.com/` 的 clone / fetch / pull 走加速代理而 **push 仍直连 GitHub**（换 `--proxy` 时自动清理旧代理条目；写入前检测冲突的 `insteadOf` 规则并拒绝覆盖；写入后用 `git ls-remote --get-url` 离线自检，实际不生效则告警并退出 1）；`clone` 一次性经代理克隆、不改配置；`unset` 一键还原；`status` 查看当前配置。用法、公共实例、自建开源代理（Cloudflare Workers / Python 版 gh-proxy）与替代方案见 [`docs/GIT_ACCELERATION.md`](docs/GIT_ACCELERATION.md)。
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

### 4. 开发者：git clone / pull 加速（可选，v1.1.5）

如果本机 `git clone` / `git pull` GitHub 仓库较慢，可用仓库自带脚本（零依赖，Node ≥ 18）：

```bash
# 让 https://github.com/ 的 clone / fetch / pull 走加速代理，push 仍直连 GitHub
node scripts/git-accelerate.mjs setup
# 查看 / 还原
node scripts/git-accelerate.mjs status
node scripts/git-accelerate.mjs unset
# 一次性经代理克隆（不改 git 配置）
node scripts/git-accelerate.mjs clone ASlien/starCheck --dir ./starCheck --depth 1
```

脚本只修改本机 git 配置（`url.*.insteadOf` / `pushInsteadOf`），不读写 starCheck 应用数据；公共实例、自建开源代理与 SSH over 443 等替代方案见 [`docs/GIT_ACCELERATION.md`](docs/GIT_ACCELERATION.md)。



## 已知限制

- **自动更新仅 Windows NSIS 安装版可用**：便携版（`*-win-portable-x64.exe`）、未签名 macOS、Android 与 Web 为「检查 + 前往下载页」，不在应用内下载安装（未签名 macOS 无法使用 Squirrel 自动更新，不做尝试；Android 有 APK 资产时直接打开 APK 直链，否则打开 Release 页面）。
- **每次完整下载安装包（约 90 MB）**：不做差分/增量下载，也不做后台静默更新；下载完成后由用户点击「重启并安装」触发静默安装（NSIS `/S`），应用随即退出。
- **加速代理是第三方服务**：内置预设与自定义前缀都是**非官方**镜像（starCheck 没有官方镜像），使用它们意味着请求（含本机 IP 与所请求的文件路径）会经过第三方服务器，可能获知你的 IP 与下载的文件；不信任时请选「仅 GitHub」直连。应用只把代理前缀拼在**已校验的** GitHub Release 下载地址之前，不会把任意地址发往代理。自定义加速代理可填任意 https 前缀（含局域网/本机地址），请仅使用可信代理。
- **同步线路会把 Token 交给代理（v1.1.5）**：开启「加速代理」同步线路后，拉取已 Star 仓库 / Release 的 `api.github.com` 请求头里的 GitHub Token 会经过所配置的代理服务器；界面会持续显示警告，默认保持「直连 GitHub」。长期使用或私有仓库建议自建开源 gh-proxy（Cloudflare Workers / Python 版）并把自定义前缀指向自己的服务器；代理失败会自动回退直连（仅主进程日志记录 `api proxy fallback`）。同步线路仅 Electron 桌面端生效（便携版 / macOS / Android / Web 始终直连），不提供多代理测速（避免为测速把 Token 反复发往多个第三方）；更新检查与 OAuth 设备码端点不走同步线路。
- **下载线路仅作用于 Windows 安装版的应用内下载**：便携版 / macOS / Android / Web 的「前往下载页」仍打开 GitHub 直链（Android 有 APK 资产时打开 APK 直链），不走加速代理；自动模式的测速探测会为每条候选线路额外拉取约 256 KiB 数据（6 秒超时，超时视为该线路探测失败；全部探测失败时退化为按候选顺序（直连优先）尝试完整下载）。
- **git 加速脚本只影响本机 git 配置（v1.1.5）**：只重写以 `https://github.com/` 开头的地址，SSH 地址不受影响；经公共代理克隆私有仓库需把 Token 放进 URL（不推荐，会留在 git 配置与命令历史），优先自建代理或 SSH over 443；公共实例的可用性与速度无保证。`setup` 会改动全局 git 配置（可用 `--scope local` 仅作用于当前仓库），`unset` 一键还原；若同一作用域已有其它把 `https://github.com/` 改写到别处的 `insteadOf` 规则（如用户自配的 `url.ssh://git@github.com/`），`setup` 会拒绝写入并退出 1，需先手动移除；全局与仓库级同时配置不同前缀时 git 实测以全局条目为准，`setup --scope local` 会被写后自检拦下。
- **安装包未签名**：Windows SmartScreen 可能提示「Windows 已保护你的电脑」，选择「更多信息 → 仍要运行」即可。
- **下载进度不跨面板保留**：更新包下载/已下载状态保存在设置面板组件状态中，下载过程中关闭设置面板再打开会回到「下载并安装」，需要重新下载一次。
- 其余已知限制（私密仓库、Android 安全存储、版本比较启发式、ETag 缓存、Web 预览 CORS 等）见 [`docs/PRD.md`](docs/PRD.md) §12。

---

## 许可证

[MIT](LICENSE) © 2026 ASlien
