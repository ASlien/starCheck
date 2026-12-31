# git 仓库拉取加速（v1.1.5）

面向「GitHub 直连慢 / 拉取超时」的本地开发场景，提供两件事：

1. **一次性克隆**：`clone` 子命令经加速代理拉一个仓库，不改动任何 git 配置。
2. **持久加速**：`setup` 子命令写两条 git 原生 `url` 重写配置，让 `https://github.com/` 的
   **fetch / clone / pull 走加速代理**，而 **push 仍直连 GitHub**（避免把推送也送进第三方代理）。

工具本体：`scripts/git-accelerate.mjs`，零依赖 ESM CLI（Node >= 18，只用 `node:` 内置模块）。

> 该脚本**只修改本机 git 配置**，不读写 starCheck 应用自身的任何数据；应用内「同步线路」
> （设置里的加速代理开关）是独立的一套机制，两者互不影响。

---

## 1. 一键用法

脚本位于仓库根目录下，以下命令都在仓库根目录执行。

### 1.1 Git Bash

```bash
# 写入全局配置：拉取走 gh-proxy，push 直连
node scripts/git-accelerate.mjs setup

# 换成另一个公共前缀
node scripts/git-accelerate.mjs setup --proxy https://gh-proxy.org/

# 只看会执行哪些 git 命令，不真正写入
node scripts/git-accelerate.mjs setup --dry-run

# 查看当前状态（人类可读 / JSON）
node scripts/git-accelerate.mjs status
node scripts/git-accelerate.mjs status --json

# 一次性经代理克隆（不改配置）
node scripts/git-accelerate.mjs clone ASlien/starCheck --dir ./starCheck --depth 1

# 一键还原
node scripts/git-accelerate.mjs unset
```

### 1.2 PowerShell

```powershell
node scripts\git-accelerate.mjs setup
node scripts\git-accelerate.mjs status
node scripts\git-accelerate.mjs clone ASlien/starCheck --dir .\starCheck --depth 1 --branch main
node scripts\git-accelerate.mjs unset
```

### 1.3 命令一览

| 命令 | 作用 | 关键参数 |
| --- | --- | --- |
| `setup` | 写入两条 `url.*` 重写配置（幂等，重复执行不产生重复条目）；换 `--proxy` 时先清理旧代理条目，写入前做冲突检测、写入后做离线自检 | `--proxy <前缀>`（默认 `https://gh-proxy.com/`）、`--scope global\|local`（默认 `global`）、`--dry-run` |
| `unset` | 删除上面两条配置，恢复直连（键不存在时忽略 git 的退出码 5） | `--scope global\|local`、`--dry-run` |
| `status` | 读取当前配置并展示（按 global → local 顺序汇总，靠前者优先，与 git 实测行为一致） | `--json` → `{ configured, fetchPrefix, pushDirect, entries }` |
| `clone` | 一次性经代理克隆，**不改** git 配置 | `<仓库地址\|owner/repo>`、`--proxy`、`--dir`、`--depth`、`--branch`、`--dry-run` |
| `--help` / `-h` / 无参数 | 打印中文用法 | - |

退出码约定：`0` 成功；`1` git 执行失败（含 `setup` 检测到冲突规则、写后自检不通过）；`2` 用法或参数错误（例如非法 `--proxy`、`--scope local` 但当前目录不是 git 仓库、`clone` 给了非 github 地址）。`clone` 真正执行 `git clone` 失败时**原样透传 git 的退出码**（如 128）。

`clone` 的仓库输入接受：

- `owner/repo`、`owner/repo.git`
- `https://github.com/owner/repo`、`https://github.com/owner/repo.git`、带尾斜杠或带子路径（如 `/tree/main`，只取前两段）

拒绝：`git@github.com:owner/repo.git`、`ssh://…`、`git://…`、`http://…`、以及任何非 `github.com` 域名的地址（这些地址给加速代理没有意义，脚本会给出中文原因并以退出码 2 结束）。

`--scope local` 写入仓库级配置（`.git/config`），只对该仓库生效，因此**必须**在 git 仓库内执行。

---

## 2. 原理

### 2.1 git 原生 url 重写

`setup` 写入的正是这两条：

```bash
git config --global url."https://gh-proxy.com/https://github.com/".insteadOf   "https://github.com/"
git config --global url."https://github.com/".pushInsteadOf                    "https://github.com/"
```

- **`url.<base>.insteadOf`**：任何以 `https://github.com/` 开头的 URL，在使用前被替换成
  `https://gh-proxy.com/https://github.com/…`。fetch / clone / pull / ls-remote 都会走这条重写。
- **`url.<base>.pushInsteadOf`**：**push 专用**。git 在推送时优先匹配 `pushInsteadOf`；一旦命中，
  就**不再**应用 `insteadOf`。这里把 `https://github.com/` 重写成它自己，效果就是 push 直连 GitHub。
- 只影响 `https://github.com/` 开头的地址：SSH（`git@github.com:owner/repo.git`）、
  `https://raw.githubusercontent.com/…`、其它域名都不受影响。

### 2.2 实测结论（git 2.55.0.windows.3，临时 `GIT_CONFIG_GLOBAL`，不碰本机真实配置）

| 验证项 | 结果 |
| --- | --- |
| `git config --global --get-regexp '^url\.'` | 输出两条：`url.https://gh-proxy.com/https://github.com/.insteadof https://github.com/`、`url.https://github.com/.pushinsteadof https://github.com/` |
| `git ls-remote --get-url https://github.com/ASlien/starCheck.git` | `https://gh-proxy.com/https://github.com/ASlien/starCheck.git`（拉取侧重写生效） |
| 临时仓库 `git remote get-url origin` | `https://gh-proxy.com/https://github.com/ASlien/starCheck.git` |
| 临时仓库 `git remote get-url --push origin` | `https://github.com/ASlien/starCheck.git`（**push 保持直连**，符合预期） |
| 重复执行 `setup` | 配置仍为 2 条，无重复值（脚本用 `--replace-all`，天然幂等） |
| `git config --unset-all <不存在的键>` | 退出码 `5`（脚本视为可忽略） |
| `git config --get-regexp` 无匹配 | 退出码 `1`、无输出（脚本视为「未配置」） |
| `unset` 后 `git ls-remote --get-url` | 恢复 `https://github.com/ASlien/starCheck.git` |

### 2.3 几个容易踩的点

1. **已存在的仓库立刻生效，不用改 remote**：remote 里存的仍是 `https://github.com/…`，
   重写发生在「取用 URL 时」，所以 `setup` 之后旧仓库的 `git fetch` 直接走代理；
   `unset` 之后立刻恢复直连。
2. **键名大小写**：`git config --get-regexp` 输出时变量名被小写（`.insteadof` / `.pushinsteadof`），
   但子段（`url.` 与最后一个点之间，即 `https://gh-proxy.com/https://github.com/`）**保留原始大小写**；
   查询/删除时变量名大小写不敏感、子段大小写敏感。脚本按这个规则解析输出，并原样回传键名给 `--unset-all`。
3. **不要在已经配置过其它 `https://github.com/` 重写的机器上盲目叠加**：多条 `insteadOf` 同时匹配时
   git 按最长匹配择一，结果可能与预期不符。因此 `setup`：
   - **写入前做冲突检测**：同一作用域内若已有同样把 `https://github.com/` 改写到其它地址的 `insteadOf`
     规则（例如用户自配的 `url.ssh://git@github.com/.insteadOf = https://github.com/`），会列出冲突条目、
     **拒绝写入并以退出码 1 结束**（提示先 `git config --unset-all <键>` 移除后重试），避免「看起来成功、
     实际不生效」；
   - **换前缀自动清理**：`setup --proxy <新前缀>` 会先删除同一作用域里本脚本此前写入的 fetch 代理条目
     （`insteadOf` 值等于 `https://github.com/`、子段形如 `<旧前缀>https://github.com/`），只动这一类，
     不碰其它 `url.*` 配置；`--dry-run` 会列出将删除的条目与将执行的命令；
   - **写入后离线自检**：执行 `git ls-remote --get-url https://github.com/ASlien/starCheck.git`
     （只展开 URL 重写、不联网），若实际结果不是 `<前缀>https://github.com/ASlien/starCheck.git`
     （例如被仓库级 `local` 配置或更长的 `insteadOf` 覆盖），会告警并以退出码 1 结束。
   - **全局与仓库级不要同时配不同前缀**：实测（git 2.55.0.windows.3）两者值同为 `https://github.com/`、
     仅前缀不同时，git 选的是先读到的**全局**条目，而不是仓库级条目；此时 `setup --scope local`
     会被自检如实拦下（退出码 1）。请先 `unset` 全局配置，或让两级使用同一前缀。
4. **代理前缀校验与 starCheck 应用完全一致**（同 `src/lib/update-route.ts` 的 `normalizeProxyPrefix`）：
   必须是 `https://` 地址，不能带用户名密码、query、hash，长度 1..256，归一化后以 `/` 结尾；
   路径按 URL 规则归一化（`..` 与 `%2e%2e` 等编码形式会被 URL 解析消解，不会保留成穿越路径）。
   所以应用设置里能填的前缀，这里也能填，反之亦然。
5. **`--depth` 只影响 clone**：持久加速（`setup`）不改动你的 clone 习惯，建议配合 `--depth 1` 或
   `--filter=blob:none` 一起用，首次拉取数据量能再降一个量级。

---

## 3. 开源加速方案（2026-12 调研结论）

### 3.1 公共实例（开箱即用）

| 前缀 | 说明 |
| --- | --- |
| `https://gh-proxy.com/` | 脚本默认值，也是 starCheck 应用内置的默认下载代理 |
| `https://gh-proxy.org/` | 同一开源项目的另一个公共入口，应用内置预设之一 |

- 上游项目：[`hunshcn/gh-proxy`](https://github.com/hunshcn/gh-proxy)（MIT），Cloudflare Workers / Python 双实现，
  用于代理 GitHub 的 Release 下载、raw 文件与 git 操作。社区衍生版（如 `asjdf/ghproxy`、`yuexps/gh-proxy`）
  在此基础上增加了 `api.github.com` 与 `git clone` 支持。
- **本次实测**（只读 `git ls-remote`，无写入）：

  ```
  git ls-remote --heads https://gh-proxy.com/https://github.com/ASlien/starCheck.git  → 6589d39b…  refs/heads/main
  git ls-remote --heads https://gh-proxy.org/https://github.com/ASlien/starCheck.git  → 6589d39b…  refs/heads/main
  ```

  两者都能正常返回引用，说明前缀式代理对 git 的 smart HTTP 协议（`info/refs?service=git-upload-pack`）可用。
- 同一套前缀也能代理 REST API：`https://gh-proxy.com/https://api.github.com/repos/ASlien/starCheck`
  （starCheck 应用内的「同步线路」用的就是这个思路）。
- **风险提示**：公共实例是第三方服务，可用性、速度、隐私都无保证；它会看到你的请求 URL。
  **私有仓库不要把 Token 放进 URL**（见 §4）。

### 3.2 自建（长期使用 / 私有仓库推荐）

- **Cloudflare Workers（最省事、免费）**：把 `hunshcn/gh-proxy` 的 Worker 脚本部署到自己的账号，
  免费额度为每天 10 万次请求、每分钟 1000 次请求，足够个人使用。
- **VPS 自建**：用该项目的 Python 版本或 Docker 镜像部署到自己的服务器（配 HTTPS 证书）。
- 部署完成后：

  ```bash
  node scripts/git-accelerate.mjs setup --proxy https://<你的域名>/
  ```

  同时可以把 starCheck 设置里的加速代理改成同一个自建前缀——应用内「下载」与「同步」各自可以填自定义前缀，
  这样下载、同步、git 三条链路共用一套自建加速，不再依赖公共实例。

### 3.3 其它开源 / 官方替代方案

| 方案 | 用法 | 适用 |
| --- | --- | --- |
| SSH over 443 | `~/.ssh/config` 里写 `Host github.com` + `Port 443` + `Hostname ssh.github.com` | 22 端口被封、但想用 SSH 鉴权；**不改** HTTPS 配置，与本文脚本互不冲突 |
| 浅克隆 | `git clone --depth 1 <url>`，或 `git fetch --depth 1` | 只要最新代码、不要历史；配合 `clone` 子命令最省流量 |
| 部分克隆 | `git clone --filter=blob:none <url>` | 要历史但暂时不需要所有文件内容（大仓库友好） |
| 源码归档 | `https://codeload.github.com/<owner>/<repo>/tar.gz/refs/heads/main` | 只需要源码快照、不需要 git 历史（同样可被前缀代理） |
| jsDelivr CDN | `https://cdn.jsdelivr.net/gh/<owner>/<repo>@<ref>/<path>` | 只想读单个文件（例如 `package.json`、某个 release 说明），不走 git 协议 |

---

## 4. 安全与回滚

### 4.1 安全

- 走代理意味着**代理方能看到完整的请求 URL**。公开仓库无所谓；私有仓库要谨慎。
- 经代理克隆私有仓库时，通常要把 Token 放进 URL（`https://<token>@github.com/owner/repo.git`
  或 `https://x-access-token:<token>@github.com/...`）。这样做会有两个后果：
  1. Token 会留在 `.git/config` 的 remote URL、shell 历史、以及进程列表里；
  2. Token 会被发给你配置的代理服务器。
- 因此：**私有仓库优先用 SSH（见 §3.3 的 SSH over 443）或自建代理**；不要在公共代理上放 Token。
- `clone` 子命令不接受带凭证的地址（`parseRepoSpec` 会拒绝 URL 中的 `username/password`），
  就是为避免把 Token 拼进代理 URL 又被写进命令行历史。
- 脚本不做任何网络请求之外的副作用：不写文件、不改应用配置、不联网探测（除 `clone` 真正执行 `git clone`）。

### 4.2 回滚

```bash
# 推荐：一键还原（脚本只删自己写的那两类键，不动你其它 url.* 配置）
node scripts/git-accelerate.mjs unset
node scripts/git-accelerate.mjs unset --scope local   # 还原仓库级配置

# 手动等价操作
git config --global --unset-all 'url.https://gh-proxy.com/https://github.com/.insteadOf'
git config --global --unset-all 'url.https://github.com/.pushInsteadOf'

# 确认已还原
node scripts/git-accelerate.mjs status --json   # 期望 { "configured": false, "fetchPrefix": null, ... }
git ls-remote --get-url https://github.com/ASlien/starCheck.git   # 期望仍是 https://github.com/...
```

`unset` 会先读当前配置、只删除「`insteadOf` 值等于 `https://github.com/` 且子段以 `https://github.com/` 结尾」
以及「`pushInsteadOf` 值等于 `https://github.com/`」的条目，因此**无论当前用的是哪个前缀**都能正确还原，
且不会误删你自己加的其它 `url.*` 重写（例如 `url.ssh://git@github.com/.insteadOf`）。

---

## 5. 与 starCheck 应用内「同步线路」「下载线路」的关系

| | 应用内「同步线路」 | 应用内「下载线路」 | 本脚本（git 加速） |
| --- | --- | --- | --- |
| 影响范围 | starCheck 自己发起的 GitHub API 请求（拉取已 Star 仓库与 Release 数据） | Windows 安装版的应用内更新包下载 | 本机所有使用该 git 配置的仓库（命令行、IDE、其它 git 客户端） |
| 生效方式 | 设置 → 同步 → 同步线路：直连 GitHub（默认）/ 加速代理（仅桌面客户端生效，代理失败自动回退直连） | 设置 → 更新 → 下载线路：自动（测速择优）/ 仅 GitHub / 仅加速代理 | `setup` 写 git 配置；`clone` 一次性 |
| 配置存储 | 应用设置字段 `syncRoute` / `syncProxy` | 应用设置字段 `updateRoute` / `updateProxy` | `~/.gitconfig`（或仓库 `.git/config`） |
| 还原 | 设置里改回「直连 GitHub」 | 设置里改回「仅 GitHub」或「自动」 | `node scripts/git-accelerate.mjs unset` |

三者**互不影响**：`setup` 不会改变 starCheck 的同步/下载行为，应用里切换线路也不会改变 git 的行为。
它们的共同点只是可以填同一个代理前缀（校验规则也相同），所以自建代理时建议两边填同一个地址。

---

## 6. 故障排查

| 现象 | 排查 |
| --- | --- |
| `setup` 后 `git fetch` 仍超时 | `node scripts/git-accelerate.mjs status` 确认 `fetchPrefix` 是当前可用前缀；`git ls-remote --get-url <url>` 看实际重写结果；`git config --show-origin --get-regexp '^url\.'` 看是否有多条重写互相干扰 |
| `setup` 报「检测到冲突的 insteadOf 规则」 | 同一作用域已有其它把 `https://github.com/` 改写到别处的规则（常见是 `url.ssh://git@github.com/.insteadOf`）；按提示 `git config --global/--local --unset-all <键>` 移除后重试（脚本不会替你删用户配置） |
| `setup` 报「写入后自检未通过」 | 配置已写入但实际生效的不是新前缀，通常是仓库级 `local` 配置或更长的 `insteadOf` 覆盖；`git config --show-origin --get-regexp '^url\.'` 找出并清理后重跑 `setup` |
| 换 `--proxy` 后旧前缀还在吗 | 不会：`setup` 会先移除同一作用域里旧的 fetch 代理条目，再写入新前缀；`status --json` 的 `fetchPrefix` 应为新前缀 |
| push 报错或要求重新认证 | 确认 `pushDirect: true`（`status --json`）；若被 `insteadOf` 一并改写，重新执行 `setup` 补上 `pushInsteadOf` |
| `clone` 提示「不支持 SSH 地址」 | 该子命令只处理 https；SSH 请直接用 `git clone`（不需要加速代理） |
| `--scope local` 报「只能在 git 仓库内执行」 | 当前目录不在 git 仓库内；先 `cd` 进仓库，或改用默认的 `--scope global` |
| `--proxy` 被拒 | 前缀必须是 https、不带凭证/query/hash、长度 1..256、以 `/` 结尾；路径中的 `..` / `%2e%2e` 由 URL 解析归一化 |
| `--dir` / `--branch` 报「值不能以 - 开头」 | 这两个值会作为参数传给 `git clone`，以 `-` 开头可能被 git 当作选项；改用普通目录名 / 分支名 |
| 想确认脚本没动真实全局配置 | 测试全部使用临时 `GIT_CONFIG_GLOBAL` + `GIT_CONFIG_NOSYSTEM=1`（见 `tests/scripts/git-accelerate.test.ts`），不会读写 `~/.gitconfig` |

---

## 7. 测试

```bash
npx vitest run tests/scripts/git-accelerate.test.ts
node scripts/git-accelerate.mjs --help
```

测试覆盖：

- 纯函数：代理前缀归一化（合法 / 补尾斜杠 / 拒绝 http、凭证、query、hash、超长、空串）、
  拉取地址重写、克隆地址构造（`owner/repo`、带 `.git`、带子路径 / 尾斜杠、拒绝非 github 地址）、
  参数解析、`url.*` 条目解析与状态汇总；
- CLI 集成：`setup` 写入两条配置、`git ls-remote --get-url` 得到 `<前缀>https://github.com/...`、
  临时仓库 `git remote get-url --push origin` 仍为直连、幂等、`--dry-run` 不落盘、
  `--scope local` 仓库级配置、换 `--proxy` 时清理旧代理条目且不删用户其它 `url.*` 配置、
  冲突规则拒绝写入（退出码 1、配置不变）、写后自检失败告警（被仓库级 / 更长 `insteadOf` 覆盖时退出码 1）、
  `unset` 清空并恢复直连、`status --json` 结构、非法 `--proxy` 不写配置、
  `--dir` / `--branch` 拒绝 `-` 开头的值、`clone --dry-run` 与非法地址分支。

所有 git 操作都在 `os.tmpdir()` 下的临时 `GIT_CONFIG_GLOBAL` 里进行（`GIT_CONFIG_NOSYSTEM=1`、
`GIT_TERMINAL_PROMPT=0`），**不读写用户真实全局 git 配置，也不发起真实网络请求**。
