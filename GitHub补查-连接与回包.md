# GitHub 补查，2026-12-14

- [FarisHijazi/gemini-web-api](https://github.com/FarisHijazi/gemini-web-api/blob/HEAD/gemini_openai/chrome_backend.py#L1-L27) 的 Chrome 后端复用已登录标签页，单标签串行。扩展读网页答案，以任务 ID 关联增量和最终结果。此路径与另一个使用网页私有协议的后端分开。未确认 Neon、Hydrogen 及三档强度。
- [jmtdev0/gemini-codex-bridge](https://github.com/jmtdev0/gemini-codex-bridge/blob/HEAD/extension/content.js#L64-L80) 观察 DOM 变更，空闲后更新快照。不能单靠一段时间没有变化判断回答结束。保留本项目对角色、思考块、模型强度和最终结构的校验。

后续对照试验可在专用浏览器复用一个已登录标签，先只确认输入框、菜单和新会话状态。发现旧会话或验证即停止。只有真实网页可用时才验证固定题进入原生聊天框，核对一次提交、一次回包及模型和强度。没有从这些项目引入代码或账号配置。
