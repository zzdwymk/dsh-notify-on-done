# DSH 会话提醒 / DSH Session Notifier

DeepSeek Harness 的本地插件：在**回复正常结束**或**等待用户操作**时，发送带具体会话名称的桌面通知和应用内提示。

这是第三方插件，不是 DeepSeek 官方产品。

## 功能

| 状态 | 提示内容 |
| --- | --- |
| 正常回复结束 | 会话名 + 回答已完成 |
| 工具请求授权 | 会话名 + 等待你授权 |
| 需要回答选项问题 | 会话名 + 等待你回答 |
| 需要确认计划 | 会话名 + 等待你确认计划 |

- 显示会话标题；标题暂不可用时回退到会话 ID。
- 使用 DSH 桌面窗口发送系统通知，不启动 PowerShell。
- 系统通知尝试读取当前 DSH 安装自带的图标；仓库不包含或重新分发 DSH 品牌图标。
- 完成提示和待确认提示使用不同文案，应用内分别使用成功色和警告色。
- 同一确认请求只提醒一次，不提醒只读历史卡片；请求不再可操作或不再显示时撤下提示。
- 只观察状态，**不自动回答、不自动授权、不改变审批策略**。
- 不调用额外模型，不把会话内容上传到外部服务。

## 兼容版本

- 已测试：**DSH `0.3.0-rc.1`**，Windows 桌面版。
- `engines.dsh` 有意限定到已测试版本，其他 DSH 版本需要重新检查 API 后更新。
- 开发测试：Node.js 22 或更高版本，无需安装 npm 依赖。
- macOS、Linux 和普通浏览器中的系统通知显示尚未验证。

## 安装

1. 下载本仓库 ZIP 并解压，或克隆本仓库。
2. 在 DSH 打开 **插件 → 添加插件**，选择本仓库根目录（包含 `package.json` 的目录）。
3. 启用 **完成提示 / Completion notifier**。
4. 保持 DSH 桌面窗口打开；后台或最小化均可。

克隆命令：

```bash
git clone https://github.com/zzdwymk/dsh-notify-on-done.git
```

本仓库是 DSH bundle，不能作为独立网站或 Node.js 程序运行。安装后保留目录；本地目录安装可能链接到源文件。

更新现有安装时，先更新仓库文件。为避免宿主和界面脚本版本不一致，建议在后台任务结束后完整退出 DSH，再重新打开；仅关闭窗口可能只是最小化到托盘。悬停侧栏底部铃铛，确认显示 `v1.0.1`。开发时不要仅凭“插件已启用”或 slot 已注册判断界面已加载最新代码。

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
| `systemToast` | 系统通知 |
| `inAppToast` | 应用内提示 |
| `sound` | 提示声音；实际播放受系统和浏览器策略影响 |
| `attention` | 授权、提问和计划确认提醒 |

请通过 DSH 管理插件配置，不要把个人 profile 配置或凭据提交到此仓库。当前插件没有专用的可视化配置表单。

## 判断规则与限制

**完成提醒**要求：本轮以 `completed` 正常结束，最后一条同轮 assistant 消息包含非空正文、没有工具调用且不是中断输出。

取消、错误、输出上限、工具调用结尾、空轮次和子代理完成不会触发完成提醒。会话仍有真正可操作的确认请求时，不显示完成提示。

如果插件在回复已写入、但本轮尚未结束时重载，新的正常结束事件会从该轮的已保存日志恢复最后一条回复，避免因内存缓存清空而漏报。恢复仅在收到新的正常结束事件时进行，读取上限为 4096 条记录，严格限定到该结束事件之前；不会扫描并补弹历史完成轮次。

**待操作提醒**观察 DSH 已发布的有效审批、提问和计划确认卡片，并延迟 500ms 再检查，过滤快速失效的请求。普通回复中的“要继续吗？”不等同于可操作确认卡片；插件不会用关键词猜测。

注意：

- “本轮回复结束”不等于“长期目标或所有后台任务都完成”。
- 首次连接只建立当前位置，不补弹历史完成记录；之后每秒使用短请求读取新提醒，断线自动重试并按游标恢复最近的未读提醒。
- 内存缓冲最多保留 128 条、2 分钟内的提醒。长时间离线、宿主重载或缓冲溢出仍可能丢提醒。
- 重载后仍可操作的确认请求可能重新提醒；去重状态只保存在当前客户端运行中。
- 多个客户端窗口可能各自提醒；没有跨窗口全局去重。
- 系统通知受 Windows 通知设置、勿扰模式和权限影响；普通浏览器不会自动弹出权限请求。
- 关闭并销毁 DSH 窗口后，不保证系统通知继续工作。
- 目前不支持点击通知直接跳转会话。
- 通知标题会出现在系统通知中心，可能被屏幕旁的人看到。

## 开发与测试

侧栏底部新增铃铛形 **测试通知** 按钮，悬停可看到“连接中 / 连接正常 / 连接失败，正在重试”。连接正常时点击，会经过同一宿主通知接口发出明确标注“非任务完成”的测试，不调用模型、不创建会话、不改变审批状态。

系统权限不会阻塞通知接口或应用内提示；待确认观察器启动失败也不会中断完成提醒。系统通知仍受操作系统设置影响。

```bash
npm run check
npm test
```

测试覆盖完成状态过滤、同轮最新回复、子代理过滤、通知接口访问控制、会话标题、真实待操作状态、历史卡片过滤、去重、观察器清理，以及经过真实 HTTP/gzip 的短请求和断线游标恢复。

这些是逻辑与宿主资源测试，**不是 Windows 通知画面或音效的端到端测试**。修改通知行为后仍需在真实 DSH 桌面窗口验证。

## 结构

- `index.js`：宿主完成事件、会话名称、认证通知流和本机图标资源。
- `detector.js`：正常回复完成判断。
- `client.js`：系统通知、应用内提示及待用户操作观察器。
- `cordis.patch.yml`：bundle 插件条目与默认配置。
- `locale/`：插件中英文介绍。
- `docs/`：插件详情插图。

## License

插件代码、原创铃铛图标和示意图采用 MIT License。DSH 产品名称及其安装自带图标属于各自权利人；本仓库不授予这些品牌资产的使用许可。

---

## English summary

A third-party DeepSeek Harness bundle that names the exact Session in native desktop notifications and in-app notices. It distinguishes clean completed replies from waiting for authorization, an answer or plan confirmation. It never answers or approves on your behalf.

Tested with **DSH 0.3.0-rc.1 on Windows Desktop**. Download/clone this repository, install its root directory through **Plugins → Add plugin**, enable **Completion notifier**, and keep the desktop window open. Background/minimized windows are supported; OS settings still control native notification display and sound.

Configuration: `systemToast`, `inAppToast`, `sound`, `attention` (all default to `true`). Development tests require Node.js 22+ and no dependencies: `npm run check` and `npm test`.

Only clean completed tool-free text replies notify as completed. Cancelled, failed, truncated, empty and subagent turns are excluded. Attention notices require genuinely actionable DSH cards, not prose that merely asks a question. Initial connection establishes a baseline; finite one-second requests retry and recover recent unread notifications by cursor. The in-memory buffer holds up to 128 notices for two minutes; long disconnects, Host reloads or overflow can still miss notifications. The sidebar bell tests the actual notification route and reports connection status without model calls or authority changes. No cross-window deduplication or click-to-open-Session feature is implemented. Actionable requests may notify again after reload. A completed reply does not prove an entire long-running task is finished.

This repository does not redistribute DSH's application icon. The plugin attempts to read it from the user's own installation. Logic tests do not establish native Windows visual/audio behavior.
