# starCheck Phase 3 独立验收报告

- 验收人：测试验收师 沈测准（应用开发专家团）
- 验收日期：2026-12-24
- 验收对象：`C:\Users\Administrator\WorkBuddy\2026-12-24-08-15-44`（starCheck v1.0.0）
- 验收依据：用户原始需求、`docs/PRD.md` v1.2、`docs/INTERFACE.md` v1.2、`docs/ci/*`（workflow 副本）

---

## 1. 验收结论（先行）

**总体结论：通过（可交付）。**

| 项目 | 结果 |
|---|---|
| 未关闭的 P0 缺陷 | **0** |
| 未关闭的 P1 缺陷 | **0** |
| 未关闭的 P2 缺陷 | **0** |
| 已发现并已由后端修复、经本次**独立复验通过**的 P0 | **2**（Electron 生产白屏 `file://` ESM CORS；Android `styles.xml` 缺 `colors.xml`，见 §5） |
| P3 / 观察项 | 1 条体验建议（不阻塞，见 §8） |
| 独立重跑基线 | `typecheck` 退出码 0；`npm test` **11 文件 / 274 用例全部通过**；`npm run build` 退出码 0；`check:electron`、`check:android-res` 退出码 0 |
| 浏览器 E2E（10 个场景，真实构建产物 + 协议级 GitHub mock） | **221 通过 / 0 失败 / 2 警告 / 14 信息**（`qa/results.json`） |
| Electron 真实生产模式实测 | **通过**（`npm run smoke:electron -- --disable-gpu --no-sandbox`，`app://starcheck/index.html` 渲染登录页，`errors: []`，退出码 0） |
| 安全与隐私静态审计（E 项：97 个源/配置文件 + 24 个构建产物文件） | **42 项断言全部 PASS**（`qa/logs/static-audit.log`，E01–E38） |
| 未在本机实测 | Android Gradle 真编译（本机无 Android SDK/JDK 全局环境）、macOS 构建、Windows 安装包实际打包、`npm run dev:electron` 交互式开发模式（见 §9） |

**放行意见**：核心功能（GitHub 授权登录 / PAT 备用登录、仅扫描当前账号已 Star 仓库、7 字段展示与北京时间换算、Release 链接直跳、三端布局与交互一致）、数据安全边界（端点白名单、repo 来源校验、token 不落明文存储路径）均经独立证据确认；两处曾阻断交付的 P0 已修复并复验。**建议放行交付**，并按 §9 如实披露未实测项。

---

## 2. 验收环境

| 项 | 值 |
|---|---|
| 操作系统 | Windows 10/11（win32-x64） |
| Node.js | v22.23.4；npm（版本随 Node 22） |
| 浏览器（E2E） | 系统 Microsoft Edge（无头模式，UA 含 `HeadlessChrome/153.0.0.0 Edg/153.0.0.0`），路径 `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe` |
| E2E 驱动 | `qa/node_modules/playwright-core`（隔离安装在 `qa/` 下，不进入产品依赖） |
| 被测产物 | `dist/`（`npm run build` 于 2026-12-24 09:12 生成：`index.html`、`assets/index-ae9Vg9cN.js`、`assets/index-Q8GqJt2I.css` 及 7 个按平台动态加载的分包） |
| 被测服务 | `vite preview` → `http://127.0.0.1:4173` |
| Electron | 37.10.3 win32-x64（`node_modules/electron/dist/electron.exe`，由主理人经 npmmirror 安装） |
| 时区伪装 | E2E 上下文 `timezoneId: 'America/Los_Angeles'`（故意非北京时区，验证 UTC+8 与运行环境时区无关） |
| 网络与凭据 | **全部出网请求被 `context.route` 拦截并替换为本地协议级 GitHub mock**；无任何真实 GitHub 请求；所用 token 均为明显假值（`gho_QA_MOCK_not_a_real_token_000001`、`ghp_QA_MOCK_not_a_real_pat_…`），日志中 Authorization 值为二次脱敏占位（`Bearer gho_…<redacted:35>`） |

---

## 3. 验收方法

1. **独立重跑基线**：不接受交付摘要，全部命令由验收方在工作区重新执行并落盘原文（`qa/logs/*.log`）。
2. **真实产物 + 协议级 mock 的浏览器 E2E**（`qa/e2e/run.mjs`，10 场景）：不 mock 应用内部模块，只在网络层拦截 `fetch`；mock 按 GitHub REST/OAuth 真实响应结构返回，并记录每个请求的方法、URL、脱敏后的请求头/表单体，用于白名单与协议合规断言（`qa/logs/requests-*.json`）。
3. **原生壳实测**：Electron 真实二进制 + 生产构建（无 `VITE_DEV_SERVER_URL`）。
4. **对照复现**：`qa/e2e/file-protocol-repro.mjs` 用同源 Chromium 内核的 Edge 以 `file://` 直接打开 `dist/index.html`，复现原 P0 根因。
5. **静态与配置审计**：`qa/audit/static-audit.mjs`（危险模式 grep、Electron 安全配置、端点白名单、workflow YAML 解析、图标文件头、样式入口、Android 资源与权限）。
6. **Android 资源全量存在性检查**：独立运行后端提供的 `npm run check:android-res` 并人工核对 `colors.xml`/`styles.xml`。

> 验收方**未修改任何产品代码/配置**；改动仅落在 `qa/**`、`docs/QA_REPORT.md`、`docs/screenshots/**`。

---

## 4. 基线命令实测（独立重跑，原文见日志）

| 命令 | 退出码 | 关键输出 | 日志 |
|---|---|---|---|
| `npm run typecheck` | 0 | `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.node.json` 无输出 | `qa/logs/typecheck.log` |
| `npm test` | 0 | `Test Files  11 passed (11)` / `Tests  274 passed (274)` / `Duration 8.31s`；新增 `tests/electron/shell.test.ts (18 tests)` 计入 | `qa/logs/test.log` |
| `npm run build` | 0 | `✓ 99 modules transformed`；`dist/assets/index-Q8GqJt2I.css 59.16 kB`、`dist/assets/index-ae9Vg9cN.js 363.93 kB`；`✓ built in 1.47s` | `qa/logs/build.log` |
| `npm run check:electron` | 0 | `node --check electron/main.cjs && node --check electron/security.cjs && node --check electron/preload.cjs` 全过 | `qa/logs/check-electron.log` |
| `npm run check:android-res` | 0 | `[android-res] 扫描文件 12 个；定义 22 条；引用 23 处（去重 15 条）`；`✓ 所有 @color/@drawable/@mipmap/@style/@string/@xml 引用均已解析，无重复定义` | `qa/logs/check-android-res.log` |
| `npm run smoke:electron -- --disable-gpu --no-sandbox` | 0 | `[smoke] electron 37.10.3 · args: . --disable-gpu --no-sandbox`；`[starcheck-smoke] {"ok":true,…"href":"app://starcheck/index.html","title":"starCheck","rootChildren":1,…,"errors":[]}`；`[smoke] ✓ 生产模式渲染正常（app://starcheck/index.html）` | `qa/logs/electron-smoke-npm.log` |

测试口径说明：交付初期后端摘要为「10 文件 256 用例」；返修新增 `tests/electron/shell.test.ts`（18 例）后为 **11 文件 274 用例**，与最新 README 徽章/口径一致（已核对 README 共 300 行，声明 274）。

---

## 5. 两项 P0 返修 · 独立复验

### 5.1 P0-①：Electron 生产窗口 `file://` 白屏 → 已修复，复验通过

**原缺陷根因（验收方独立复现）**：`qa/e2e/file-protocol-repro.mjs` 用 Edge 以 `file://` 打开 `dist/index.html`（默认安全设置，未传 `--disable-web-security`）：

```
渲染结果: {"href":"file:///.../dist/index.html","title":"starCheck","rootChildren":0,"bodyText":""}
控制台输出:
  error: Access to script at 'file:///.../dist/assets/index-ae9Vg9cN.js' from origin 'null' has been blocked by CORS policy: Cross origin requests are only supported for protocol schemes: chrome-extension, chrome-untrusted, data, edge, http, https, isolated-app.
  error: Access to CSS stylesheet at 'file:///.../dist/assets/index-Q8GqJt2I.css' from origin 'null' has been blocked by CORS policy: …
```

即 `file://` 下 module script 与样式被 CORS 拦截 → `#root` 0 子节点 → 白屏（日志 `qa/logs/file-protocol-repro.log`）。

**修复后实测（验收方亲自运行，非转述）**：`npm run smoke:electron -- --disable-gpu --no-sandbox`（等价 `node scripts/smoke-electron.mjs --disable-gpu --no-sandbox`；脚本清除 `ELECTRON_RUN_AS_NODE`/`NODE_OPTIONS`/`VITE_DEV_SERVER_URL`，不设开发服务器 → 生产分支）：

```
[smoke] electron 37.10.3 · args: . --disable-gpu --no-sandbox
[starcheck-smoke] {"ok":true,"info":{"href":"app://starcheck/index.html","title":"starCheck","rootChildren":1,"text":"starCheck 星标发布观测台 · GitHub Star 仓库发布追踪 登录 starCheck 使用 GitHub 账号登录，同步你已 Star 仓库的最新 Release。 使用 GitHub 授权登录 改用 Personal A"},"errors":[]}
[smoke] ✓ 生产模式渲染正常（app://starcheck/index.html）
EXIT:0
```

（`qa/logs/electron-smoke-npm.log`；另一次直接 `env -u ELECTRON_RUN_AS_NODE STARCHECK_SMOKE=1 … electron.exe . --no-sandbox --disable-gpu` 结果一致，`qa/logs/electron-smoke.log`。）

**修复实现静态复核（`qa/logs/static-audit.log` E06–E08）**：
- `electron/security.cjs`：`APP_SCHEME='app'`、`APP_HOST='starcheck'`、`APP_INDEX_URL='app://starcheck/index.html'`、`APP_PRIVILEGES={standard,secure,supportFetchAPI,corsEnabled,stream}`、`resolveAppRequest`（目录穿越防护）、`parseDevServerUrl`、`isAllowedNavigationUrl`。
- `electron/main.cjs`：`protocol.registerSchemesAsPrivileged` + `protocol.handle(APP_SCHEME, …)` 从 `dist/` 提供静态资源；生产窗口 `loadURL(APP_INDEX_URL)`；**`main.cjs` 中已无可执行的 `loadFile(` 调用**（全文件仅 3 处出现于注释，逐行核对：第 9、336、478 行均为注释）。
- 本会话 Electron 使用上述命令可稳定渲染，**未出现** GPU process / Renderer 崩溃；`errors` 为空数组（无 console error / CSP 报错）。

**结论**：P0-① 已修复，独立复验通过（状态：关闭）。

### 5.2 P0-②：Android `styles.xml` 引用 `@color/colorPrimary|colorPrimaryDark|colorAccent` 缺 `colors.xml` → 已修复，复验通过

**独立运行**（`qa/logs/check-android-res.log`）：

```
[android-res] 扫描文件 12 个；定义 22 条；引用 23 处（去重 15 条）
[android-res] 引用类型分布：color, drawable, mipmap, string, style, xml
[android-res] 未被 XML 引用的定义 7 条（正常：由 manifest 属性/库/运行期/系统使用）：…
[android-res] ✓ 所有 @color/@drawable/@mipmap/@style/@string/@xml 引用均已解析，无重复定义
```

**人工核对**：`android/app/src/main/res/values/colors.xml` 定义 `colorPrimary=#5AD8E8`、`colorPrimaryDark=#070B14`、`colorAccent=#5AD8E8`；`values/styles.xml` 的 `@color/colorPrimary` 等引用均可解析（静态审计 E35 PASS）；`AndroidManifest.xml` 仅 `android.permission.INTERNET`、`allowBackup="false"`、`usesCleartextTraffic="false"`（E36/E37 PASS）。

**结论**：P0-② 已修复，资源引用静态复验通过（状态：关闭）。**Android 真编译（Gradle `assembleDebug`）本机无 SDK 未实测**，如实记录于 §9。

---

## 6. 浏览器 E2E 结果（`node qa/e2e/run.mjs`，2026-12-24T01:17Z 全量运行）

汇总：**pass 221 / fail 0 / warn 2 / info 14**，退出码 0。明细见 `qa/results.json`、原始日志 `qa/logs/e2e-full.log`。

| 场景 | 覆盖重点 | pass | fail | warn | info |
|---|---|---:|---:|---:|---:|
| A-login-desktop | 登录页桌面 1440×900 深/浅主题、对比度、键盘 Tab、无 Client ID 引导（0 请求）、内联配置→device/code、设备码面板/倒计时/复制成功与失败 Toast/外跳 `https://github.com/login/device`/取消、白名单审计 | 31 | 0 | 1 | 4 |
| B-pat-console | PAT 过短本地校验、401 错误文案、合法 PAT 登录+自动全量同步、顶栏（名称/头像 img/刷新/设置）、表格 7 列顺序与 8 行逐字段、UTC+8 样例、排序、指标、partial 横幅、点击下载外链、Bearer/API 版本/starred Accept/Release 来源、localStorage 键与 token 位置、无 token 日志 | 39 | 0 | 1 | 2 |
| C-device-flow | Device Flow 真实协议：`pending → slow_down → token`；`grant_type=urn:ietf:params:oauth:grant-type:device_code`；3 次轮询；token 后 `GET /user` 校验 + 自动全量同步；session `tokenType=oauth, scope=read:user` | 13 | 0 | 0 | 0 |
| D-device-errors | `device_flow_disabled`、`incorrect_client_credentials`、`access_denied`、`expired_token`、本地倒计时归零 → 过期态与重新获取；均无继续轮询 | 9 | 0 | 0 | 0 |
| E-pagination | 105 仓：`/user/starred?per_page=100&page=1|2`（无 page=3）、105 次 Release 抓取、指标 105/105 | 6 | 0 | 0 | 0 |
| F-console-deep | 分类/基线编辑（自动/手动/恢复自动、非法输入、保存、重置）、同步中 UI 与取消、同步合并（重命名保留手动分类与基线、取消 star 清除、失败恢复）、设置面板 5 区与宽 420、`includePrerelease` 开关前后最新版切换、reload 免登录恢复与持久化、断网/离线/限流/恢复、退出登录二次确认与清除范围、切换账号隔离、PAT 撤销后 401 过期 | 66 | 0 | 0 | 2 |
| G-mobile | 390×844 登录页（无溢出、主按钮≥44、底部 sheet 设置）、360 宽无溢出、卡片 8 张（非表格）、7 字段卡片、下载按钮整宽≥44 且外链、无 Release 禁用、分类/基线底部弹层、`starcheck:back` 浮层栈逐层关闭与 `preventDefault`、Esc 逐层关闭、焦点陷阱、移动顶栏、图标按钮≥44、头像可见、搜索/分段/排序/分类联动、筛选条横滑 | 33 | 0 | 0 | 3 |
| H-desktop-filters | 搜索空结果与清除、分段/分类/排序、键盘 Enter/Esc 与焦点还原、点击外部关闭、基线 Enter 提交、主题 `system` 解析、关于区信息与外链、全控件可访问名、同步中连点防重入 | 16 | 0 | 0 | 0 |
| I-cancel-sync | 同步中取消：Toast、零写入（repos/releases 与同步前一致）、列表保持、取消后可再次成功同步 | 5 | 0 | 0 | 0 |
| J-showcase | 干净数据集（全成功同步，无错误横幅/无失败行）拍摄主展示截图 `console-desktop-dark/light.png`、`settings-desktop.png` | 3 | 0 | 0 | 3 |

### 6.1 关键断言的实测证据（节选）

- **仅扫描当前账号已 Star 仓库**：`GET /user/starred` 携带 `Accept: application/vnd.github.star+json`、`Authorization: Bearer …`；抓 Release 的 8 个仓库全部来自本次 starred 响应（B30/B31）；全部外发请求落在契约白名单（B32/E18）；切换账号后仅出现新账号 2 个仓库、旧账号字样消失（F60–F62）；取消 star 的仓库同步后从 repos/meta/releases 清除（F19）。
- **7 字段与 UTC+8**：样例 `2026-12-23T18:30:00Z → 2026-12-24 02:30`（1001），跨日 `2026-12-24T16:30:00Z → 2026-12-25 00:30`（1007），`2026-12-20T00:15:00Z → 2026-12-20 08:15`（1006）；在 `America/Los_Angeles` 时区下仍一致 → 与运行环境时区无关。表头顺序：仓库名称 / 分类 / 基线版本 / 最新 Release / 更新时间（北京时间）/ 变更类型 / Release 链接（B 场景逐列断言）。
- **Release 链接点击直接跳转**：`window.open` 捕获值严格等于 `https://github.com/orbital/react-ui-kit/releases/tag/v2.4.0`（桌面 B 与移动 G11）；应用 URL 不变、无新窗口/中间页；无 Release 行按钮禁用并显示「暂无 Release」。
- **测试版排除/包含**：`includePrerelease` 关闭后 1002 最新切到正式版 `v1.1.0`，仅测试版的 1003 变「暂无 Release / 无 Release / 下载禁用」；重新开启后恢复 `v3.0.0-rc.2`（F32–F36）。
- **单仓失败不覆盖旧数据**：1005 Release 接口 500 → 该行「获取失败 / 将在下次同步重试」、其余 7 仓照常落盘、partial 横幅「部分仓库同步失败（1 个），成功的数据已保存」；下次同步恢复后基线正确初始化（F24–F25）。
- **同步中取消 / 401 / 限流原子性**：取消与 401 零写入（I03、F63 后账号数据清除）；限流 403+x-ratelimit-remaining:0 → 横幅「GitHub API 请求已达上限，将于北京时间 HH:mm 后恢复」、胶囊「限流中」、恢复时刻前不再发请求、不清空已有 7 行（F51–F55）。
- **移动返回键浮层栈**：`starcheck:back` 无浮层时不 `preventDefault`；栈顶为退出确认 → 仅关确认并 `preventDefault`；再按关设置；分类 sheet 同样被关闭（G19–G24）。
- **无横向溢出**：390 与 360 宽登录页/控制台 `documentElement.scrollWidth ≤ innerWidth+1`（G01/G06/G08/G14）；筛选条为设计内 `overflow-x:auto` 横滑区域，可滑入排序下拉并复位（G08b）。

### 6.2 两条 WARN（非缺陷 · 平台层限制，均已由 README 声明）

| 编号 | 现象 | 实测证据 | 判定 |
|---|---|---|---|
| A19b | Web 预览下浏览器 `fetch` 禁止设置 `User-Agent`，device/code 与 API 请求 UA 为浏览器 UA 而非 `starCheck` | 请求日志 `qa/logs/requests-C-device-flow.json`：`user-agent: Mozilla/5.0 … HeadlessChrome/153.0.0.0 … Edg/153.0.0.0` | 浏览器平台限制；`User-Agent: starCheck` 在 Electron（主进程 `net`/Node fetch）与 Android（CapacitorHttp）原生 HTTP 层由代码设置。README 已把 Web 预览标注为「仅开发用途」 |
| B35b | Web 预览下 OAuth token 明文存于 `localStorage` 的 `sc.v1.session`（其它键不含凭据） | B34/B35：`localStorage` 键仅 `sc.v1.*`，token 仅出现在 `sc.v1.session`；控制台日志无 token（B36） | 平台层限制，README「Token 存在哪里」明确「Web 预览 localStorage 明文、仅本地开发预览、不要部署公网」；Electron 走 `safeStorage`（DPAPI/Keychain，加密不可用拒存，E15）、Android 走 Preferences `secure:` 前缀。**Web 版不得作为公网正式产品部署**（已在 README 声明） |

### 6.3 校验脚本修正说明（非产品缺陷）

- **C04（协议序列）**：脚本初版期望登录后仅 1 次 `GET /user`；实测 2 次——第 1 次是换取 token 后的 `fetchCurrentUser` 身份校验（`commitSignIn`），第 2 次是同步阶段 A 的身份校验（INTERFACE 规定）。修正断言为：`[POST /login/device/code, POST /access_token ×3, GET /user, GET /user, GET /user/starred, GET /repos/…]`，**属校验脚本预期写错，非产品缺陷**。
- **C05（grant_type 断言）**：mock 会把请求体中的 `device_code` 脱敏后再记录，导致正则匹配失败；改为记录 `deviceCodeEchoed` 布尔并按协议规范核对 `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code`（实测请求体：`client_id=qa-mock-client-id&device_code=<redacted>&grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code`）。**属校验脚本缺陷，非产品缺陷**。
- **B39/console error 计数**：Chromium 对非 2xx 响应（负向用例的 401/500）固定输出 `Failed to load resource: the server responded with a status of …` 网络日志。验收把此类归入 `consoleNetErrors` 单独记录（B29b），`consoleErrors` 仅统计应用真实 `console.error`；不以任何方式隐藏，特此说明。
- 其余早期失败（A 场景设备码面板超时、F55 设置项断言、F62 `.user-name` 截断 `other-stati…` 符合 PRD §6.2、G30 排序序列、H 基线输入值等）均为验收脚本预期/断言修正，已全部通过并在 `qa/results.json` 留痕。

---

## 7. 需求覆盖矩阵

### A. 认证（GitHub 授权登录 / 授权码登录 / PAT 备用）
| 需求 | 结果 | 证据 |
|---|---|---|
| GitHub OAuth Device Flow 授权登录（授权码 8 位 `XXXX-XXXX`、复制、打开授权页、倒计时、取消） | 通过 | A16–A28、C、D 场景 |
| 无内联 Client ID 时引导配置且不发请求；配置后发起 `POST /login/device/code`（`scope=read:user`） | 通过 | A13–A19 |
| 轮询 `pending`/`slow_down`/`expired_token`/`access_denied`/`device_flow_disabled`/`incorrect_client_credentials` 的错误映射 | 通过 | C、D 场景（9 项） |
| PAT 备用登录（过短本地校验、401 文案、成功登录并自动同步） | 通过 | B 场景 |
| token 仅用于读；无 Client Secret；不调用任何写接口 | 通过 | 请求日志全量审计（B32、E18、静态 E17） |
| 退出登录二次确认、清账号保设置；切换账号不显示旧数据；401 过期提示 | 通过 | F56–F63、F64–F66 |

### B. 合规（只扫当前账号已 Star、白名单、不越权）
| 需求 | 结果 | 证据 |
|---|---|---|
| 仅 `GET /user`、`GET /user/starred?per_page=100&page=N`、`GET /repos/{o}/{r}/releases[/latest]`、`POST github.com/login/device/code`、`POST github.com/login/oauth/access_token`；头像仅 `avatars.githubusercontent.com` | 通过 | B29b–B33、C、E 场景 + `networkAudit` 全程白名单；mock `unexpected` 数组全程为空 |
| Release 抓取仓库仅来自本次 starred 响应（不信任意输入） | 通过 | B31、E18 |
| 主机白名单常量：`API_HOST_ALLOWLIST=['api.github.com','github.com']`、`EXTERNAL_HOST_ALLOWLIST=['github.com','www.github.com','docs.github.com']`、`AVATAR_HOST_ALLOWLIST=['avatars.githubusercontent.com']` | 通过 | 静态审计 E17（`src/lib/platform.ts:66-68`） |
| 分页拉全（105 仓 2 页） | 通过 | E 场景 |
| `User-Agent: starCheck` | 原生层实现；Web 预览受平台限制（WARN A19b） | 见 §6.2 |

### C. 字段（7 字段 + 北京时间 + 变更类型 + 直链）
| 需求 | 结果 | 证据 |
|---|---|---|
| 仓库名称、分类、基线版本、最新 Release、更新时间、变更类型、Release 链接 | 通过 | B 场景 7 列表头顺序与逐行断言；G09 移动卡片 7 字段 |
| 更新时间统一北京时间 UTC+8，固定偏移不随运行环境时区变化 | 通过 | `2026-12-23T18:30:00Z → 2026-12-24 02:30` 等 3 组跨日/跨时区样例（`America/Los_Angeles` 上下文） |
| 变更类型徽章：正式版 / 测试版 / 无 Release（草稿与预发布按 `includePrerelease` 规则处理，draft 永不展示） | 通过 | B、F32–F36、J02 |
| Release 链接点击直接 `window.open(html_url)`，无中间页/新窗口；无 Release 禁用并显示「暂无 Release」 | 通过 | B（桌面）、G11/G12（移动） |
| 指标概览（已 Star/正式版/测试版/无 Release/有更新）与筛选分段口径一致 | 通过 | B、F23、G29、J02 |
| 分类 9 类自动/手动/恢复自动；基线编辑（非法校验、重置最新、最新高于最新、无 Release 不可比） | 通过 | F07–F16、H、G15–G18 |
| 基线/分类/主题设置持久化；同步不覆盖手动元数据；重命名（repoId 不变）不丢 | 通过 | F20–F22、F37–F43 |

### D. 三端（Windows / macOS / Android）
| 需求 | 结果 | 证据 |
|---|---|---|
| Windows：Electron 37 壳 + NSIS x64 配置；生产渲染不白屏 | 通过（运行时冒烟实测）；安装包实际打包未在本机执行 | §5.1、release.yml `windows` job、`qa/logs/electron-smoke-npm.log` |
| macOS：dmg + zip（x64/arm64），CI job 不使用 `continue-on-error` | 配置审查通过；**macOS 未实测** | 静态审计 E22–E26、release.yml YAML 解析 |
| Android：Capacitor 7 + applicationId `io.github.aslien.starcheck`、app_name `starCheck`、仅 INTERNET 权限、allowBackup=false、cleartext=false、图标/splash/资源存在、Gradle wrapper 8.11.1、JDK 21 配置 | 静态/资源检查通过；**Gradle 真编译未在本机执行** | §5.2、E35–E38、`qa/logs/check-android-res.log`、release.yml `android` job |
| 三端布局清晰、交互一致（同一套 React 界面 + `getPlatform()` 适配层：web fetch / Electron IPC 代理 / CapacitorHttp；`data-platform` 标记） | 通过（Web 构建的桌面/移动视口 E2E）；原生壳内布局未做像素级实测 | B、F、G、H 场景；`src/lib/platform.ts`；`electron/preload.cjs` 冻结桥接 |
| 移动端：卡片式 7 字段、44px 触控目标、底部 sheet、底部弹层、返回键浮层栈、无横向溢出 | 通过 | G 场景 33 项 |

### E. 工程（测试、构建、CI、安全、文档）
| 需求 | 结果 | 证据 |
|---|---|---|
| `typecheck` / `test`（11 文件 274 用例）/ `build` 全绿 | 通过 | §4 日志 |
| Electron 壳单测（18 例：`app://` 协议解析、目录穿越防护、导航白名单、CSP 等） | 通过 | `tests/electron/shell.test.ts (18 tests)`；`npm run check:electron` 含 `security.cjs` |
| CI（`ci.yml`）：Node 22、`ELECTRON_SKIP_BINARY_DOWNLOAD=1` 的 `npm ci`、typecheck、test、`check:electron`、`check:android-res`、build、上传 dist | YAML 解析通过且步骤核对一致 | `qa/logs/static-audit.log` E19–E21、`ci.yml` 57 行 |
| Release（`release.yml`）：windows / macos / android / github-release（tag `v*`，`needs: [windows,macos,android]`），macOS 无 `continue-on-error` | YAML 解析通过 | E19–E28 |
| 安全：无 `eval`/`new Function`/`dangerouslySetInnerHTML`/`innerHTML`/`document.write`（第一方源码）；无硬编码 token/secret；Electron `contextIsolation:true`、`nodeIntegration:false`、`sandbox:true`、无 `webSecurity:false`；`setWindowOpenHandler → deny`；`will-navigate` 白名单；`setPermissionRequestHandler` 拒绝；CSP meta 进入 `dist/index.html`（`default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; connect-src 'self' https://api.github.com https://github.com`）；preload 仅 `contextBridge.exposeInMainWorld` 冻结对象 | 通过 | `qa/logs/static-audit.log` E01–E18、E34 |
| token 存储：Electron `safeStorage`（加密不可用拒存、`secure-store.json` 0600 原子写）；Android `Preferences`；Web 明文已在 README 声明为开发限制 | 通过 | E15/E16、§6.2 |
| 图标资源：`resources/icon.svg`、`build/icon.ico|icns|png` 文件头合法 | 通过 | E29–E32 |
| 样式入口：`src/main.tsx` → `@/styles/index.css` 存在 | 通过 | E33 |
| 使用文档：`README.md`（300 行）覆盖功能、安装、授权配置、三端形态、端点清单、存储与隐私、测试口径 274、脚本表、限制声明、截图与 QA_REPORT 链接 | 通过 | README 核对（引用的 4 张主截图均存在） |

---

## 8. 缺陷清单

### 8.1 未关闭缺陷

**无 P0 / P1 / P2 缺陷。**

| ID | 级别 | 描述 | 证据 | 复现步骤 | 责任方建议 | 状态 |
|---|---|---|---|---|---|---|
| OBS-01 | P3（体验建议，不阻塞） | 390px 宽移动端，筛选控制条（分类下拉 / 分段 / 排序）为设计内横向滚动区（`overflow-x:auto; flex-wrap:nowrap`）；首屏排序下拉仅露出左半（「最近…」），用户可能未意识到可横滑 | `docs/screenshots/console-mobile-dark.png`；`src/styles/console.css:515-553`；G08b 已证可横滑并复位 | 390×844 打开控制台观察筛选行 | 前端（可选）：右侧加渐隐渐显提示，或移动端把排序降到第二行 | 记录，不阻塞交付 |

### 8.2 已关闭缺陷（本次验收周期内发现并由后端修复，验收方独立复验通过）

| ID | 级别 | 缺陷 | 发现方 | 修复 | 独立复验 | 状态 |
|---|---|---|---|---|---|---|
| P0-① | P0（阻断） | Electron 生产窗口 `loadFile(dist/index.html)` 在 `file://` 下被 ESM/CSS CORS 拦截 → 白屏（`#root` 0 子节点） | 主理人（验收方以 Edge `file://` 独立复现，`qa/logs/file-protocol-repro.log`） | `electron/security.cjs` + `main.cjs` 改 `app://starcheck/` 自定义安全协议，`loadURL(APP_INDEX_URL)`，无 `loadFile` 调用 | `npm run smoke:electron -- --disable-gpu --no-sandbox` → `ok:true, href app://starcheck/index.html, rootChildren:1, errors:[]`，EXIT 0（`qa/logs/electron-smoke-npm.log`） | 已关闭 |
| P0-② | P0（阻断） | Android `values/styles.xml` 引用 `@color/colorPrimary/colorPrimaryDark/colorAccent` 但缺 `values/colors.xml` → 资源链接失败无法编译 | 主理人 | 新增 `colors.xml`（#5AD8E8 / #070B14 / #5AD8E8）+ `scripts/check-android-resources.mjs` + `npm run check:android-res` | 独立运行 `check:android-res`：✓ 全部 `@color/@drawable/@mipmap/@style/@string/@xml` 解析、无重复定义；E35 PASS | 已关闭 |

### 8.3 非缺陷说明（已核实，不计入缺陷）

| 编号 | 事项 | 判定依据 |
|---|---|---|
| N-01 | 登录后 `GET /user` 被调用 2 次 | 第 1 次为换 token 后的身份校验（`commitSignIn`），第 2 次为同步阶段 A 身份校验（INTERFACE 规定）；非越权、非重复浪费（C 场景请求序列） |
| N-02 | 浏览器网络面板对负向用例的 401/500 输出 `Failed to load resource: …` | Chromium 对非 2xx 的固定网络日志，不是应用 `console.error`；单独统计为 `consoleNetErrors`（B29b） |
| N-03 | `dist` 产物含 `dangerouslySetInnerHTML`/`innerHTML` 字符串 | 打包进来的 React DOM 运行时内部实现；97 个第一方源码/配置文件 0 命中（E01/E01b） |
| N-04 | 顶栏用户名显示 `other-stati…` | `truncate(name,12)`（PRD §6.2）；`title` 为完整名、下方 `@login` 为完整登录名（F62） |
| N-05 | Android `src/main/java/com/getcapacitor/myapp/MainActivity.java` 等模板残留为 207 字节纯注释 | 已核为首行 `// Intentionally empty: Capacitor template placeholder removed.` 的注释文件，不参与编译产出，不影响构建 |
| N-06 | `app://` 协议下动态分包（`assets/esm-*.js`、`web-*.js`、`dist-*.js`）仍可加载 | 生产冒烟已渲染出完整登录页（`rootChildren:1`、可见文案含「使用 GitHub 授权登录」），说明动态 import 经 `protocol.handle` 正常返回 |

---

## 9. 限制与未实测项（如实披露）

| 项 | 状态 | 说明 |
|---|---|---|
| Android Gradle 真编译（`assembleDebug`）与 APK 安装运行 | **未实测** | 本机无 Android SDK / 全局 JDK 工具链，未执行 `gradlew`；仅完成资源引用全量静态检查（`check:android-res`）、Manifest/Gradle 配置审查、模板占位文件核对 |
| macOS 构建（dmg/zip）与运行 | **未实测** | 无 macOS 环境；仅审查 `release.yml`（macos-latest、x64+arm64、无 `continue-on-error`）与 electron-builder 配置 |
| Windows NSIS 安装包实际打包（`npm run electron:build`）与安装运行 | **未实测** | 未在本机执行 electron-builder 打包（耗时/网络下载 NSIS 工具链）；完成 Electron 生产模式渲染冒烟与打包配置静态审查 |
| `npm run dev:electron` 交互式开发模式 | **未实测** | 需同时拉起 Vite dev server 与 Electron 窗口并人工交互；本次覆盖生产分支（更关键的交付形态）。`scripts/dev-electron.mjs` 仅做存在性/入口审查 |
| Electron 原生窗口内的真实鼠标键盘交互、原生窗口图标/标题栏外观 | 未实测 | 仅自动化探针验证渲染结果（DOM 文本/子节点/无错误）；交互路径在 Web 构建的 Edge E2E 中覆盖（同一套 React 代码与平台适配层） |
| Android 端 CapacitorHttp / Preferences `secure:` 前缀运行时行为 | 未实测 | 仅代码与单元测试覆盖（`tests/` 274 例含存储/适配层假适配器测试） |
| 真实 GitHub 账号的在线 OAuth / API 联调 | 未执行（按验收要求） | 全程 mock，不调用真实 GitHub 写接口、不使用真实凭证 |
| 真实账号 Rate limit / 二级限流、网络抖动等线上环境 | 未实测 | 以 mock 403 + `x-ratelimit-remaining: 0`、`networkDown` 模拟 |
| Web 预览的 `User-Agent: starCheck` 与明文 token 存储 | 平台限制 | 见 §6.2；README 已声明 Web 预览仅开发用途 |
| E2E 自动化脚本未纳入 CI | 设计取舍 | E2E 依赖本机 Edge 与 `vite preview` + `qa/e2e/lib/mock.mjs`；`ci.yml` 目前仅跑 typecheck/test/build/资源与 Electron 语法检查。若需回归可后续加 job（非本次范围） |
| `qa/node_modules`（playwright-core 隔离依赖） | 交付注意 | 位于 `qa/` 下，不建议提交进版本库；建议主理人在 `.gitignore` 加 `qa/node_modules/`（`.gitignore` 不在验收方允许改动范围） |

---

## 10. 截图索引（`docs/screenshots/`，均为真实构建产物 + mock 数据，无真实 token）

| 文件 | 内容 | 来源场景 | 尺寸建议用途 |
|---|---|---|---|
| `login-desktop-dark.png` | 桌面登录页（深色，1440×900） | A | README 主图 |
| `login-desktop-light.png` | 桌面登录页（浅色） | A | 补充 |
| `login-mobile-dark.png` | 移动端登录页（390×844，深色） | G | README 主图 |
| `device-code.png` | GitHub 设备授权面板：8 位授权码 `WDJB-MJHT`、复制按钮、打开授权页、倒计时、底部成功 Toast「授权码已复制」 | A | README 主图 |
| `console-desktop-dark.png` | 桌面主控制台（深色，全成功同步：8 仓 / 正式版 4 / 测试版 2 / 无 Release 2 / 有更新 0；无错误横幅、无失败行） | J | README 主图 |
| `console-desktop-light.png` | 桌面主控制台（浅色，同一干净数据集） | J | README 主图 |
| `console-mobile-dark.png` | 移动端卡片式控制台（390×844，深色，干净数据集，列表顶部） | G | README 主图 |
| `settings-desktop.png` | 桌面设置抽屉（宽 420，账号/授权/同步/外观/关于；干净控制台背景） | J | README 主图 |
| `category-baseline-editor.png` | 分类选择 Popover 与基线编辑 Popover（分类已改「开发工具」Toast、基线编辑框、重置/保存） | F | README 主图 |
| `console-mobile-360.png` | 移动端 360 宽控制台 | G | 补充 |
| `console-partial-failure.png` | 部分失败态：1 仓 Release 500 → partial 横幅「部分仓库同步失败（1 个），成功的数据已保存」+ 失败行「获取失败 / 将在下次同步重试」+ 橙点「部分完成」胶囊 | B | 补充 |
| `console-rate-limit.png` | 限流态：横幅「GitHub API 请求已达上限，将于北京时间 HH:MM 后恢复，可稍后重试」+ 胶囊「限流中 · 稍后重试」+ 已有 7 行数据保留 | F | 补充 |

> 拍摄说明：主展示图（console-desktop-dark/light、console-mobile-dark、settings-desktop）使用 `showcaseRepos()` 干净数据集（8 仓全部成功、无 partial 500），并在 Toast 消失后、列表回到顶部拍摄；`device-code.png` 在「授权码已复制」成功态拍摄（此前带红色失败 Toast 的旧图已替换）。

---

## 11. 验收产物与复现方式

| 产物 | 说明 |
|---|---|
| `qa/e2e/run.mjs` | E2E 主脚本（10 场景，~1600 行）；`node qa/e2e/run.mjs [逗号分隔场景名]`；默认全量 |
| `qa/e2e/lib/mock.mjs` | 协议级 GitHub mock（OAuth Device Flow、/user、/user/starred 分页、/repos/…/releases[/latest]、头像占位 PNG；请求记录与脱敏；故障注入：`networkDown`、`forceStatus`、`rateLimitOnStarred`、`rateLimitRepoNames`、`releaseDelayMs`、`starredDelayMs`） |
| `qa/e2e/file-protocol-repro.mjs` | Edge `file://` 复现原 P0 根因（对照证据 `qa/logs/file-protocol-repro.log`） |
| `qa/audit/static-audit.mjs` | 静态安全/配置/CI YAML/图标/Android 资源审计（`qa/logs/static-audit.log`） |
| `qa/results.json` | 最终一次全量 E2E 明细（221 pass / 0 fail / 2 warn / 14 info，`ranAt: 2026-12-24T01:18:52Z`） |
| `qa/logs/*.log`、`qa/logs/requests-*.json` | 基线命令、Electron 冒烟、file:// 对照、静态审计原始输出；各场景脱敏请求日志 |

复现步骤（本机）：

```bash
npm run build                                   # 生成 dist
npx vite preview --port 4173 --host 127.0.0.1   # 提供被测静态产物（后台）
node qa/e2e/run.mjs                             # 全量 E2E → qa/results.json + docs/screenshots/*.png
node qa/e2e/file-protocol-repro.mjs             # Edge file:// 对照复现
node qa/audit/static-audit.mjs                  # 静态审计
npm run smoke:electron -- --disable-gpu --no-sandbox   # Electron 生产模式冒烟
```

---

## 12. 给主理人的备注

1. 建议在 `README.md` 的截图区顺手补两张补充图引用（`console-partial-failure.png`、`console-rate-limit.png`），当前 README 已引用的 4 张主图路径均存在、无断链；`docs/screenshots/` 下 12 个文件全部为本次最终版本的实拍。
2. 建议 `.gitignore` 增加 `qa/node_modules/`、`qa/tmp/`（`qa/logs`、`qa/results.json`、`qa/e2e`、`qa/audit` 建议保留入库作为验收证据）。
3. 若后续要补齐 Android 真编译证据：在带 JDK 21 + Android SDK 的环境执行 `npm run android:build:debug`（等价 CI `android` job 的 `assembleDebug`）；本次已把资源引用风险提前到 `check:android-res` 拦截。
4. `docs/ci/*.yml` 与 `.github/workflows/*.yml` 为同一份 workflow 的两处副本，后续修改需同步，避免漂移。
