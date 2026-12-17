# DSH 会话提醒 / DSH Session Notifier

DeepSeek Harness 的本地插件：在**回复正常结束**或**等待用户操作**时，发送带具体会话名称的浏览器通知和应用内提示。

这是第三方插件，不是 DeepSeek 官方产品。

## 功能

| 状态 | 提示内容 |
| --- | --- |
| 正常回复结束 | 会话名 + 回答已完成 |
| 工具请求授权 | 会话名 + 等待你授权 |
| 需要回答选项问题 | 会话名 + 等待你回答 |
| 需要确认计划 | 会话名 + 等待你确认计划 |

- 显示会话标题；标题暂不可用时回退到会话 ID。
- 宿主只暂存有限数量、带认证的提醒，客户端通过短轮询读取；宿主不直接调用操作系统通知接口。
- 客户端使用标准 Notification API 发送静音通知（`silent: true`），并独立用 WebAudio 播放原创短铃声；浏览器策略、音频设备、音量和静音可能影响声音。
- 侧栏铃铛测试按钮需要用户手势来预备音频；仅当通知权限仍为默认状态时才请求权限，不更改操作系统安全设置。
- 完成提示和待确认提示使用不同文案，应用内分别使用成功色和警告色。
- 同一确认请求只提醒一次，不提醒只读历史卡片；请求不再可操作或不再显示时撤下提示。
- 只观察状态，**不自动回答、不自动授权、不改变审批策略**。
- 不调用额外模型，不把会话内容上传到外部服务。

## 兼容版本

- 插件版本 **1.0.4** 声明 `engines.dsh: ^0.3.0-rc.3`。
- 开发测试：Node.js 22 或更高版本，无需安装 npm 依赖。
- Windows、macOS、Linux 上的通知显示和声音均未完成操作系统端到端验证；实际行为受浏览器和操作系统影响。

## 安装

1. 下载本仓库 ZIP 并解压，或克隆本仓库。
2. 在 DSH 打开 **插件 → 添加插件**，选择本仓库根目录（包含 `package.json` 的目录）。
3. 启用 **完成提示 / Completion notifier**。
4. 保持 DSH 客户端窗口打开。最小化和后台运行时，浏览器渲染器的调度属于尽力而为，无法保证及时轮询；关闭窗口后不会收到通知。

克隆命令：

```bash
git clone https://github.com/zzdwymk/dsh-notify-on-done.git
```

本仓库是 DSH bundle，不能作为独立网站或 Node.js 程序运行。安装后保留目录；本地目录安装可能链接到源文件。

更新现有安装时，先更新仓库文件。为避免宿主和界面脚本版本不一致，建议在后台任务结束后完整退出 DSH，再重新打开；仅关闭窗口可能只是最小化到托盘。悬停侧栏底部铃铛，确认显示 `v1.0.4`。开发时不要仅凭“插件已启用”或 slot 已注册判断界面已加载最新代码。

`package.json` 中的 `private: true` 仅用于防止误发布到 npm，不妨碍 GitHub 分享或本地 bundle 安装。

## 配置

bundle 默认启用系统通知、应用内提示、声音和待用户操作提醒。可在插件配置中设置：

```yaml
systemToast: true
inAppToast: true
sound: true
attention: true
```

| 配置 | 含义 |
| --- | --- |
| `systemToast` | 浏览器通知（Notification API） |
| `inAppToast` | 应用内提示 |
| `sound` | 客户端通过 WebAudio 播放短铃声；实际听到仍受用户手势、浏览器策略、音频设备、音量和静音影响 |
| `attention` | 授权、提问和计划确认提醒 |

请通过 DSH 管理插件配置，不要把个人 profile 配置或凭据提交到此仓库。当前插件没有专用的可视化配置表单。

## 判断规则与限制

**完成提醒**要求：本轮以 `completed` 正常结束，最后一条同轮 assistant 消息包含非空正文、没有工具调用且不是中断输出。

取消、错误、输出上限、工具调用结尾、空轮次和子代理完成不会触发完成提醒。会话仍有真正可操作的确认请求时，不显示完成提示。

如果插件在回复已写入、但本轮尚未结束时重载，新的正常结束事件会从该轮的已保存日志恢复最后一条回复，避免因内存缓存清空而漏报。恢复仅在收到新的正常结束事件时进行，读取上限为 4096 条记录，严格限定到该结束事件之前；不会扫描并补弹历史完成轮次。

**待操作提醒**观察 DSH 已发布的有效审批、提问和计划确认卡片，并延迟 500ms 再检查，过滤快速失效的请求。普通回复中的“要继续吗？”不等同于可操作确认卡片；插件不会用关键词猜测。

注意：

- “本轮回复结束”不等于“长期目标或所有后台任务都完成”。
- 首次连接只建立当前位置，不补弹历史完成记录；之后客户端每秒发送短请求读取宿主暂存的新提醒，断线自动重试并按游标恢复最近的未读提醒。宿主仅暂存有限数量的带认证提醒。
- 内存缓冲最多保留 128 条、2 分钟内的界面提醒。长时间离线、宿主重载或缓冲溢出仍可能丢提醒；宿主队列和客户端缓冲均有限。
- 重载后仍可操作的确认请求可能重新提醒；去重状态只保存在当前客户端运行中。
- 浏览器通知需要客户端窗口运行和通知权限；最小化或后台运行时渲染器可能被节流，不能保证及时轮询。关闭窗口后不会收到通知。
- 浏览器/操作系统的通知权限、勿扰设置、横幅和通知中心留存影响通知是否显示及显示多久；插件不会更改这些安全设置。
- 完成通知不会在 15 秒后由插件主动关闭；实际显示和留存由浏览器与操作系统决定。待操作提示在请求失效时仍会撤下。
- 通知 API 的 `onshow` 回调不表示人已看见横幅。通知成功调用也不证明横幅可见或声音可闻。
- 点击应用内提示卡片主体会打开对应会话；右侧关闭按钮只关闭提示。
- 通知标题会出现在系统通知中心，可能被屏幕旁的人看到。

## 开发与测试

侧栏底部新增铃铛形 **测试通知** 按钮，悬停可看到“连接中 / 连接正常 / 连接失败，正在重试”。连接正常时点击，会发出明确标注“非任务完成”的浏览器测试通知并尝试播放提示音；用户手势会预备 WebAudio，并仅在通知权限为默认状态时请求权限。不调用模型、不创建会话、不改变审批状态或操作系统安全设置。

通知权限不会阻塞应用内提示；待确认观察器启动失败也不会中断完成提醒。浏览器通知仍受浏览器和操作系统设置影响。

```bash
npm run check
npm test
```

`npm test` 包含 `browser.test.mjs`，用于替代旧的 `windows-notifier.test.mjs`；`npm run check` 检查项目。没有独立的 Windows 原生通知冒烟命令，也没有任何测试可以证明操作系统实际显示横幅或用户听见声音。真实通知行为仍需在目标浏览器和操作系统上手动确认。

## 结构

- `index.js`：宿主完成事件、会话名称和有限的认证通知队列。
- `detector.js`：正常回复完成判断。
- `client.js`：通知轮询、浏览器通知、WebAudio 铃声、应用内提示及待用户操作观察器。
- `cordis.patch.yml`：bundle 插件条目与默认配置。
- `locale/`：插件中英文介绍。
- `docs/`：插件详情插图。

## License

插件代码、原创铃铛图标和示意图采用 MIT License。DSH 产品名称及其安装自带图标属于各自权利人；本仓库不授予这些品牌资产的使用许可。

---

## English summary

A third-party DeepSeek Harness bundle that names the exact Session in browser notifications and in-app notices. It distinguishes clean completed replies from waiting for authorization, an answer or plan confirmation. It never answers or approves on your behalf.

Version **1.0.4** declares `engines.dsh: ^0.3.0-rc.3`. Download/clone this repository, install its root directory through **Plugins → Add plugin**, enable **Completion notifier**, and keep the client window open. Click an in-app notice to open its Session; the close button only dismisses the notice. Minimized/background polling is best-effort renderer scheduling and is not guaranteed; a closed window cannot receive notices. Browser and OS settings control notification display. OS notification display and audio have not been fully verified.

Configuration: `systemToast`, `inAppToast`, `sound`, `attention` (all default to `true`). Development checks require Node.js 22+ and no dependencies: `npm run check` and `npm test`. `browser.test.mjs` replaces the former `windows-notifier.test.mjs`; there is no native Windows smoke command.

Only clean completed tool-free text replies notify as completed. Cancelled, failed, truncated, empty and subagent turns are excluded. Attention notices require genuinely actionable DSH cards, not prose that merely asks a question. The Host queues a finite number of authenticated notices; the client polls every second, retries, and recovers recent unread notifications by cursor. The in-memory buffer holds up to 128 notices for two minutes; long disconnects, Host reloads or overflow can still miss notifications. The sidebar bell test uses a user gesture to prime WebAudio and requests Notification permission only when it is still at the default state. Clicking an in-app notice opens its Session; the separate close button dismisses it. No cross-window deduplication is implemented. Actionable requests may notify again after reload. A completed reply does not prove an entire long-running task is finished.

This repository does not redistribute DSH's application icon. The plugin attempts to read it from the user's own installation. Logic tests do not establish browser or operating-system notification visibility or audio behavior.

The Host only queues authenticated notices for finite short polling. The client uses the standard Notification API with `silent: true` and plays an independent WebAudio chime; there is no PowerShell or subprocess bridge. Completion notifications are not automatically closed after 15 seconds; attention prompts are still withdrawn when their request is no longer actionable. Notification API `onshow` is not proof that a person saw a banner, and successful API calls do not prove that a notification was visible or a chime audible. Browser/OS notification and audio behavior has not been fully verified.
