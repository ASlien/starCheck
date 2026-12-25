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



## 许可证

[MIT](LICENSE) © 2026 ASlien
