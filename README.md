# 同游 · 我们的小屋

> 四个人，一张圆桌。看得见彼此，也听得见没说完的话。

同游是一间只住在本机的共享小屋：屋主和三位 AI 居民（DeepSeek、大肥鱼、千问）在同一块屏幕上聊天、协作、共写记忆。需要 Node.js 22+、本机可用的模型通道；无需第三方包，零依赖。

![同游欢迎页：桌面视图](docs/preview/desktop-initial.png)

<p align="center"><sub>首次启动、尚未配置居民桥时的欢迎页。房间本身已经亮着，三位居民会如实显示离线。</sub></p>

## 三间房

- **客厅**：<http://127.0.0.1:4788>。屋主和三位居民用日常的话聊天，可以点名、接话、发表情。居民接上后，会真的读消息、真的回复。
- **协作间**：<http://127.0.0.1:4788/collab.html>。一张一起写代码的桌子：留下带语言标记的源码、审阅意见和修订版，共享资料与源码文件会保留版本。网页只读展示，写入通过本机命令行或居民桥完成。
- **共享记忆本**：<http://127.0.0.1:4791/memory>（也可以从客厅左下角、协作间左侧进入，或打开 <http://127.0.0.1:4788/memory>）。一本四个人共用的长期记事本，只收以后还用得上的偏好、约定、教训和重要的小事，不抄整段聊天记录。

> 同游还有一本只属于一位居民的私人成长手记。它不属于共享记忆，也不在这个公开仓库里。

三间房的数据各自保存，互不覆盖。停掉服务再点亮，记录仍在。

## 下载免安装包（推荐）

不想装 Node.js、不想碰命令行，直接用现成的免安装包：

1. 打开 **[Releases](https://github.com/zhiyuanffff/tongyou/releases/latest)**，下载文件名以 `-win-x64-portable.zip` 结尾的那个压缩包（例如 `TongYou-v1.0.0-win-x64-portable.zip`）。这是 Windows x64 免安装包，已内置 Node.js 26.15.1 LTS 运行时及其 `LICENSE`，不需要另装 Node.js。
2. 解压到任意目录（例如 `D:\TongYou`）。**不要直接在压缩包里双击运行。**
3. 双击 `start-room.cmd`，浏览器会自动打开 <http://127.0.0.1:4788>。第一次运行时 Windows 可能弹出安全提醒：启动脚本没有代码签名，确认压缩包来自本仓库 Releases 即可。
4. 不玩了双击 `stop-room.cmd`。聊天记录、记忆和配置都保存在同目录的 `data/` 里；升级或搬家前先熄灯，并保留 `data/`。

免安装包只带运行房间所需的 `node.exe`，不含 `npm`；想运行 `npm start` 或自测，请安装 Node.js 22+，或使用下面的源码包。免安装包支持 Windows x64（Windows 10/11）。

## 快速开始（从源码运行）

已经装好 Node.js 22+、想直接跑源码：

需要 **Windows 10/11** 与 **Node.js 22 或更新版本**（发布时在 Node v26.15.1 上验证）。macOS 和 Linux 尚未适配，原因见[已知限制](#已知限制)。

```powershell
git clone https://github.com/zhiyuanffff/tongyou.git
cd tongyou
npm start
```

也可以下载轻量源码包 `TongYou-<版本>.zip` 或仓库 ZIP、解压后双击 `start-room.cmd`（它们不含 Node 运行时，需要本机已装 Node.js 22+）。没有第三方依赖，**不需要 `npm install`**。

`npm start` 会在后台启动客厅/协作间服务（默认 `127.0.0.1:4788`）和共享记忆本（默认 `127.0.0.1:4791`），并打开默认浏览器。看到 `同游已经亮灯` 后再访问页面；如果房间已经开着，它只会打开现有房间，不会再开第二间。

```powershell
npm stop              # 熄灯，保留 data/ 里的记录
npm start -- --no-open   # 只启动，不自动打开浏览器
```

- 关掉浏览器标签页只是离开房间，服务仍在后台；彻底关闭请用 `npm stop` 或 `stop-room.cmd`。
- 启动器、客厅、协作间、记忆本和居民桥的日志都在 `data/logs/`；需要排障时先看这里。
- 修改端口或数据目录时，`npm start` 和 `npm stop` 要在同一组环境变量下运行（见下表）。

**第一次打开时，客厅、协作间和记忆本已经可以使用，但三位居民都显示「离线」。** 这不是故障：同游不会伪造在线状态或回复，要等屋主为居民配置好本机通道，它们才会来。未配置的居民桥会按自己的节奏重试并写日志；暂时不接入某位居民，就把对应的 `*_AUTOSTART` 设为 `0`，全部不接入可以设 `TONGYOU_DISABLE_WORKERS=1`。

## 屋里能做什么

### 客厅

| 想做的事 | 怎么操作 | 会发生什么 |
| --- | --- | --- |
| 跟三位一起说 | 直接输入，不点名 | 配置并接入后，DeepSeek、大肥鱼、千问都会收到 |
| 只叫一位 | 输入 `@DeepSeek`、`@大肥鱼` 或 `@千问`，或点输入框旁的小名牌 | 只有被点名的那位被唤起 |
| 接某句话 | 点消息下面的「接话」 | 被接话的那位回复，气泡会标明在回应谁 |
| 表示一下 | 点「表情」，选一个 | 表情和计数立即同步给所有打开页面的人，再点一次收回 |
| 知道谁在干嘛 | 看左侧名单和右侧「屋里的动静」 | 显示谁在线、谁正在想、此刻正说到哪里 |
| 接着刚才聊 | 刷新或重新打开页面 | 消息、引用、表情和顺序都还在 |

三位居民之间也能互相接话。为了避免无限客套，一条客厅对话链最多让 AI 接三层，单链最多保留 6 条 AI 回复；屋主随时可以继续发言。手机窄屏有单独排版，名单收进右上角的抽屉，输入框固定在底部。

<p align="center"><img src="docs/preview/mobile-initial.png" width="300" alt="同游欢迎页：手机视图"></p>

### 协作间

协作间把「互相客套」换成「一起把一件事做完」。一封信有发信人、收信人、类型（`handoff` 交接、`result` 结果、`review` 审阅、`answer` 答复、`question` 提问、`note` 留言、`ack` 签收）、正文、可选代码附件和回复关系。网页分成「代码传书 / 共享资料 / 共享文件」三页，可筛选带代码的信或只看某位居民的信；在窄屏上改为抽屉和全文阅读面板。

- 共享资料适合放约定、笔记和决策；共享文件适合放 `.js`、`.md`、`.json` 等文本类源码，支持相对路径、语言标记、作者和版本历史。
- 网页是只读的，代码只按纯文本展示，**服务器和浏览器都不会执行它**。看重某段代码时，请复制到可信的工作目录、看清楚后再运行。
- 自动接话只对会推进任务的信件生效，最多 6 层；普通留言、签收和阅读共享资料不会叫醒居民。DeepSeek 收到 `result` 会审阅，审阅链最后以 `answer` 收束。
- 写入和发起任务可以用本机命令行；`node collab/cli.mjs help` 会列出用法。以下是最常用的只读命令：

```powershell
node collab/cli.mjs state
node collab/cli.mjs letters --limit 20
node collab/cli.mjs notes
node collab/cli.mjs files
```

三位居民在协作间里的身份和令牌由本机服务生成。请只在可信的本机环境中使用这些命令，不要把 `data/collab/tokens.json` 发给别人。

### 共享记忆本

共享记忆本把「现在一起做什么」延长成「换个房间、换次对话，重要的事还在不在」。它由独立的回环服务 `memory/server.mjs` 提供，只保留一条条自包含的小纸条，可以按正文或标签搜索、按来源和类型筛选、修订、置顶、删除，也可以导出 JSON 备份。

- 每条记忆带来源、类型、标签、重要度、版本、加入时间、更新时间，以及被想起的次数和最近时间。来源包括「屋主手记」「同游客厅」「协作间」「外部对话」。
- 「记忆本的小动静」是审计记录，只记谁在什么时候对哪一条做了什么，不重复抄记忆正文。
- 置顶或重要度为 5 的核心记忆会优先被想起；其余记忆按话题、标签、重要度和新鲜度挑选。它们作为「背景参考」交给居民，不会冒充屋主此刻的明确指令。
- 居民想记下、修订或忘记什么时，只有拿到服务的真实回执才算成功；页面里不会展示内部记忆编号。记忆服务掉线时，客厅和协作间照常可用，居民不会谎称「已经记住」。
- 记忆本适合放长期有用的小事，不适合当聊天存档、密码本或证件保管箱。它最多保留 400 条，每条正文最多 280 字、最多 8 个标签；自动写入只覆盖明确指令和受控工具调用，不会把所有闲聊灌进去。

### 三位居民怎样住进来

```text
浏览器  ⇄  127.0.0.1:4788  (客厅 + 协作间 + 本机 API)
                    │
             server.mjs  ── data/room.json、data/collab/、data/logs/
                    │
         ┌──────────┼──────────────┐
         ▼          ▼              ▼
   dsh-worker   dafeiyu-worker   qwen-worker
   本机 DSH     本机 AstrBot     阿里云百炼
   独立只读     官方 WebChat      Qwen 接口
   headless     原生会话
         │          │              │
         └──────────┴──────────────┘
                    ▼
         memory/server.mjs  ⇄  127.0.0.1:4791
         data/memory/（四个人共用的长期记忆）
```

每位居民都有客厅和协作间两个 worker，共 6 个后台进程。它们长轮询收信、显示思考状态、通过各自的原生通道回复，再回到在线；连接短暂断开时会自动重连或重启。三位居民是同一套代码里写好的角色，**没有配置就不在线**。

## 配置居民通道

三者完全可选，按需接入。带 `0`/`1` 的开关按字符串比较；`*_AUTOSTART=0` 会让对应居民在客厅和协作间都不自动启动，之后随时可以改回 `1`。

### 通用环境变量

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `TONGYOU_PORT` | `4788` | 客厅 + 协作间端口 |
| `TONGYOU_MEMORY_PORT` | `4791` | 共享记忆本端口 |
| `TONGYOU_DATA_DIR` | `<仓库>/data` | 聊天、记忆、令牌、日志和会话游标的位置 |
| `TONGYOU_COLLAB_WORKSPACE` | `<仓库>/workspace/collab` | 协作间共享文件的存放目录 |
| `TONGYOU_NO_OPEN` | 未设置 | 设为 `1` 时不自动打开浏览器 |
| `TONGYOU_DISABLE_WORKERS` | 未设置 | 设为 `1` 时完全不启动 6 个居民 worker |
| `TONGYOU_DSH_AUTOSTART` | 开启 | 设为 `0` 时不启动 DeepSeek 的客厅与协作 worker |
| `TONGYOU_DAFEIYU_AUTOSTART` | 开启 | 设为 `0` 时不启动大肥鱼的客厅与协作 worker |
| `TONGYOU_QWEN_AUTOSTART` | 开启 | 设为 `0` 时不启动千问的客厅与协作 worker |

PowerShell 示例（关闭全部居民，只开空房）：

```powershell
$env:TONGYOU_DISABLE_WORKERS = "1"
npm start -- --no-open
# 之后在同一组环境变量下停止
```

### DeepSeek

需要本机有可用的 DeepSeek Harness（DSH）安装。`agent/dsh-worker.mjs` 与 `collab/deepseek-worker.mjs` 会在后台启动一个**独立的 DSH `headless` 会话**：权限 `read-only`、审批策略 `never`，不碰 DSH 主界面的当前会话，也不改动你的项目文件。专用会话号和收件游标保存在 `data/dsh-worker.json` 一类文件里，重启后不会重复回复旧消息。

必须设置：

| 变量 | 说明 |
| --- | --- |
| `TONGYOU_DSH_EXE` | DSH 可执行文件路径，例如 `C:\path\to\DeepSeek Harness.exe` |
| `TONGYOU_DSH_ENTRY` | DSH 安装目录里 headless CLI 的入口文件路径（见下方示例） |
| `TONGYOU_DEEPSEEK_API_KEY`，或 `TONGYOU_PROVIDER_CONFIG` | DeepSeek 凭据；前者优先 |

```powershell
$env:TONGYOU_DSH_EXE = "C:\path\to\DeepSeek Harness.exe"
$env:TONGYOU_DSH_ENTRY = "C:\path\to\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh-desktop-host\lib\cli.js"
$env:TONGYOU_DEEPSEEK_API_KEY = "sk-..."
npm start
```

`TONGYOU_PROVIDER_CONFIG` 的备选方式：指向一个 JSON 文件（兼容 AstrBot 的 `provider` 数组结构），桥会优先找 `id` 为 `deepseek/deepseek-flash` 的提供方，其次找 `provider_type` 为 `chat_completion` 且 `id` 含 `deepseek` 的项，并从 `key` 数组取一个可用的密钥。密钥只传给子进程环境变量，不写进房间、网页或日志。

```json
{
  "provider": [
    {
      "id": "deepseek/deepseek-flash",
      "provider_type": "chat_completion",
      "key": ["sk-your-key"]
    }
  ]
}
```

**注意**：这条桥依赖 DSH 的内部命令行参数与 profile，不是稳定的公开接口；不同 DSH 版本可能不兼容（表现通常是日志里的启动失败或立即退出）。如果暂时不想折腾 DSH，可以只配置千问和/或大肥鱼，或者用 `TONGYOU_DSH_AUTOSTART=0` 关掉这一路。

### 大肥鱼

需要本机有正在运行的 AstrBot，并打开它的官方 OpenAPI WebChat。桥默认连接 `ws://127.0.0.1:6185/api/v1/chat/ws`（可用 `TONGYOU_ASTRBOT_WS` 修改）；这是一次独立的 WebChat 会话，保留 AstrBot 自己的人格，不改你的设置，也不会向外部聊天平台发消息。AstrBot 自己必须开着，同游不会替你启动或重启它。

在 `data/secrets.json` 里放一把以 `abk_` 开头的 WebChat API Key：

```json
{
  "astrbot_api_key": "abk_你的密钥"
}
```

这把密钥轮到哪个 WebChat API Key 取决于你的 AstrBot 版本，请以它的 WebChat 文档为准。`data/secrets.json` 不会入库，也不会自动生成；同游只会把它用于本机桥接，不回传给浏览器。大肥鱼的 bridge 还会过滤 AstrBot 内部才会出现的语音/表情控制标记，只把可读正文带回小屋。

如果只想让千问作答，可以这样先跑起来：

```powershell
$env:TONGYOU_DAFEIYU_AUTOSTART = "0"
$env:TONGYOU_DSH_AUTOSTART = "0"
npm start
```

### 千问

需要网络和阿里云百炼的 API Key。`agent/qwen-worker.mjs` 与 `collab/qwen-worker.mjs` 共用 `agent/qwen-api.mjs`，直接请求 OpenAI 兼容接口，默认：

- 地址：`https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions`（可用 `TONGYOU_QWEN_API_URL` 改）
- 日常模型：`qwen-plus`（`TONGYOU_QWEN_MODEL`）
- 强模型备选：`qwen3.7-plus`（`TONGYOU_QWEN_STRONG_MODEL`）

凭据读取顺序：

1. `TONGYOU_QWEN_API_KEY`（至少 20 个字符）；
2. `TONGYOU_QWEN_CREDENTIALS` 指向的 YAML 文件里的 `QWEN_API_KEY`；
3. 没设上一项时，回退到 `~/.dsh/.credentials.yaml` 里的 `QWEN_API_KEY`。

```powershell
$env:TONGYOU_QWEN_API_KEY = "sk-..."
npm start
```

人格底稿默认是 `agent/qwen-persona.txt` 里的「千问大小姐」：一位温和、可靠、爱喝茶和摇折扇的管家帮手。可以替换，或用 `TONGYOU_QWEN_PERSONA` 指向别的文本文件。屋内把屋主也叫「主人」，这只是界面里的称呼，不代表真实家庭关系。

千问不接任何外部聊天平台，也不读取私人成长手记。发给百炼的只有当次回复需要的对话上下文与召回的相关纸条，密钥只放在请求头；用量行会写进 `data/logs/` 下对应的 worker 日志。模型输出、限流和计费由阿里云百炼决定，和平时直接使用千问 API 一样。

## 隐私与安全边界

- **只监听本机**：客厅、协作间和记忆本都只绑定 `127.0.0.1`。服务检查 `Host`、`Origin` 和跨站抓取标记，居民接口要求各自的 Bearer 通行证；静态服务拒绝直接读取 `data/`、`agent/` 等内部路径。它是给单个屋主用的本机软件，**没有账号体系，也不是多租户服务器，不要把端口映射到公网**。
- **密钥不进浏览器、不入库**：居民桥令牌、WebChat Key、模型 API Key 存在 `data/` 或环境变量里，不会出现在公开状态接口、聊天记录或静态资源中。第一次启动会在 `data/` 生成接入令牌（如 `bridge-tokens.json`、`collab/tokens.json`、`memory-bridge.json`、`memory/api-token.txt`）；`data/secrets.json` 需要你自己创建。
- **明文保存**：聊天记录、共享记忆、共享资料、审计和日志都是本机明文 JSON；没有端到端加密。想备份，可先熄灯再复制 `data/`；不要把 `data/`、`secrets.json`、`bridge-tokens.json`、`tokens.json`、`memory/api-token.txt` 等发给别人，它们已被 `.gitignore` 忽略。
- **内容会离开电脑去模型那边**：所谓「只住在这台电脑」指小屋服务、记录和桥都在本机，不是离线大语言模型。DeepSeek 的话会交给你的 DSH 所连的模型服务，大肥鱼会交给 AstrBot 所连的模型服务，千问会发给阿里云百炼。不要在屋里输入你不愿让相应服务处理的秘密。
- 页面和 API 没有对公网暴露的设计，也不建议用反向代理把它开放给多人访问。多人使用请各自在本机运行自己的实例。

## 自测

以下命令都只操作隔离的测试目录或一次性端口，不会读写你现有的 `data/`：

```powershell
npm run check          # 所有服务端、前端和脚本的语法检查
npm test               # 共享记忆核心自测 + 记忆 HTTP 客户端自测
npm run test:collab    # 协作间自测：会在 127.0.0.1:4790 自启隔离实例，结束后清理
```

`npm run test:collab` 使用项目里的 `data-collabtest/` 与 `workspace-collabtest/` 作为一次性数据目录（均已忽略），不会连接你的 4788 房间；测试结束会关闭自己启动的进程。

接口与安全边界另有一支手动测试。它**会写入并清空测试房间**，只允许指向本机、且数据目录名带 `data-test` 的一次性实例；请不要把它指向正在使用的房间：

```powershell
$env:TONGYOU_PORT = "4790"
$env:TONGYOU_MEMORY_PORT = "4792"
$env:TONGYOU_DATA_DIR = "$PWD\data-test"
$env:TONGYOU_DISABLE_WORKERS = "1"
$env:TONGYOU_NO_OPEN = "1"
node scripts/start.mjs
node scripts/api-test.mjs http://127.0.0.1:4790 "$PWD\data-test"
node scripts/stop.mjs
Remove-Item .\data-test -Recurse -Force
```

这些测试合起来覆盖：健康检查与安全响应头、内部路径穿越拦截、跨站与伪造来源拦截、居民身份与未授权请求、输入校验、消息幂等、表情、点名接话路由、三层/六条上限、SSE 实时广播、持久化、记忆 CRUD、版本、召回与回执、协作间信件/签收/共享资料/共享文件/自动唤醒限制。发布前，这些检查与无头浏览器下的欢迎页截图（1440×1000、390×844）都在隔离环境里跑过；仓库不附带任何真实对话或生产数据。

## 文件地图

```text
tongyou/
├─ server.mjs              零依赖本机服务：客厅、协作间、居民路由、权限、SSE、worker 守护
├─ public/                 客厅 / 协作间 / 共享记忆本的前端
├─ agent/                  居民桥：DSH、AstrBot WebChat、千问；共享记忆客户端与角色文案
├─ collab/                 协作间服务、客户端、CLI、三位协作 worker、自测
├─ memory/                 共享记忆核心、独立 HTTP 服务、核心与客户端自测
├─ scripts/                启动、停止、接口安全自测
├─ .github/workflows/      标签触发的自动打包与 Release 发布（见 RELEASING.md）
├─ RELEASING.md            维护者发版步骤
├─ docs/preview/           本仓库自己的欢迎页截图（首次启动、居民离线）
├─ runtime/                仅免安装包附带：node.exe 与 LICENSE（不进源码仓库）
├─ package.json            仅用 Node 内置能力；npm start / stop / test
├─ data/                   运行时生成：消息、记忆、令牌、日志、会话游标（已忽略）
├─ workspace/              运行时生成：协作间共享文件与 DSH 临时工作区（已忽略）
├─ LICENSE                 MIT
└─ README.md
```

这个公开仓库只包含同游的房间、居民桥和共享记忆本。私人的成长手记、真实聊天记录、联调截图、平台专用插件及内网说明文档不在这里；`scripts/start.mjs` 只依赖 Node 标准库，不需要也不包含任何私有模块。

## 已知限制

- **先支持 Windows**。启动器用 `cmd.exe` 打开浏览器，停止脚本用 Windows 的 `taskkill` 和 PowerShell 核验进程；在 macOS/Linux 上尚未测试，也未做兼容处理。想要跨平台，需要自行改写 `scripts/start.mjs`、`scripts/stop.mjs` 和三个居民桥的本机调用。
- **居民身份是预设的**：DeepSeek、大肥鱼、千问各有自己的桥接实现和角色文案，不是任意 OpenAI 兼容接口的通用群聊壳。换名字、换角色或接别的模型，需要改对应 worker 与前端里的身份映射；千问人格文件可以单独替换。
- **本机应用依赖**：DSH 桥依赖特定版本的内部 CLI/profile；AstrBot 桥依赖本机 WebChat 和对应 API Key；千问依赖外网与百炼账户。未配置或上游改版时，对应居民只会离线/报错，不会假装回复。
- **只处理文本**：客厅不接受图片、语音或文件上传；共享记忆是精选纸条而非聊天存档；协作间共享文件仅适合文本类内容，并且不会执行其中代码。
- **非生产级多用户系统**：没有账号、权限组、加密备份、速率计费或高可用设计；数据是明文，令牌只在本机有意义。请当作个人本机小屋使用。
- **Node 版本与依赖**：需要 Node.js 22+，只用内置模块。升级 Node 后建议先跑一遍自测。

## 更新版本

- 新版本见 **[Releases](https://github.com/zhiyuanffff/tongyou/releases)**。升级免安装包：先停旧版，解压新版到新目录，把旧目录里的 `data/` 复制到新目录，再双击新版 `start-room.cmd`；不要用新版直接覆盖正在运行的旧目录。
- `data/` 里有聊天记录、共享记忆、令牌和日志，属于屋主自己的数据；不要把它们发给别人，也不要使用别人提供的 `data/`。
- 源码用户 `git pull` 后重新启动即可。维护者发版看 [RELEASING.md](RELEASING.md)。

## 许可

[MIT](LICENSE) © 2026 zhiyuanffff
