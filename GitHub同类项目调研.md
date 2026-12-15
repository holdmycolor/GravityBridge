# GravityBridge 同类项目调研

2026-12-14 · 对照本机 macOS Antigravity 独立桌面版 2.36.0。依据公开仓库的源码、测试用例、维护者验证记录和用户反馈。未安装补丁、运行第三方项目或调用账号。下列提交均为本次查阅的快照。

## 最接近目标的两块实现

1. [antigravity-add-model 的兼容性记录](https://github.com/vahapogut/antigravity-add-model/blob/9713fc58/docs/compatibility.md#L91-L99)记录了 Windows 独立版 2.40.0 上的完整小任务。维护者让本地 OpenAI 兼容模型进入原生选择器，在原聊天框回答并完成文件任务。它使用非官方补丁和本地代理，更新可能改变兼容性。该记录没有覆盖 macOS 2.36.0 或 Gemini 网页版。另见[工具转换测试](https://github.com/vahapogut/antigravity-add-model/blob/9713fc58/gateway/test/tool-translation.test.ts)。
2. [AI-Bridge 本地服务](https://github.com/RenZekta/AI-Bridge/blob/43d27459/local-server.mjs#L92)提供 OpenAI 兼容聊天接口，仅监听本机回环地址。其[扩展](https://github.com/RenZekta/AI-Bridge/blob/43d27459/extension/content.js#L22)直接操作已登录的网页。它将网页生成的 JSON 转成工具请求，有[解析测试](https://github.com/RenZekta/AI-Bridge/blob/43d27459/test/tool-calls.test.mjs#L20)。这些测试无法证明 Gemini 每轮都会生成正确的工具请求。首版未覆盖文件上传和原生工具执行。

两端的接口形式相符。未找到两者已在目标 Mac 版本联合运行的公开实测。

## 直接面向 Antigravity 的网页桥接项目

| 项目 | 已做到 | 与目标的差距 |
|---|---|---|
| [Antigravity Gemini Web Bridge](https://github.com/mcl19909949541/antigravity-gemini-web-bridge/tree/2d1d8ffa3) | [主聊天 MCP 工具](https://github.com/mcl19909949541/antigravity-gemini-web-bridge/blob/2d1d8ffa3/server.mjs#L391)可转交提问，另有独立聊天面板 | 文档限定 Windows 10/11。作者的零主模型额度说明针对独立面板 |
| [Universal AI Bridge](https://github.com/Eyad-Eladawy/antigravity-universal-ai-bridge/blob/eba2721c3/extension/bridge.mjs#L340) | 原聊天调用 MCP，浏览器处理问题，宿主 Agent 收集上下文并执行改动 | 原模型仍参与，未注册新模型 |
| [Gemini Antigravity Bridge](https://github.com/ai919/Gemini-Antigravity-Bridge/tree/131d15c63) | Chrome 侧栏读取项目、解析网页建议、写入文件并备份 | 操作入口在浏览器 |
| [FreeGem](https://github.com/plokmklo/freegem/blob/3d2ef15f/README.md#L1392-L1407) | 本地提供多种 API 和 MCP，[工具转换](https://github.com/plokmklo/freegem/blob/3d2ef15f/freegem/tools.py#L98)支持结果回传 | 依赖网页会话 Cookie，工具调用靠提示词和文本解析，模型标签不能单独证明实际模型 |

## 建议的验收顺序

1. 核对本机独立版与原生选择器方案的兼容性。先用固定响应的本地模拟服务确认请求抵达、回复显示及取消行为，避免把客户端兼容问题与网页问题混在一起。
2. 使用无敏感信息的临时项目，验证网页端能否连续完成读取文件、提出修改、接收执行结果、复查四步。保留宿主权限确认，拒绝未声明的工具。
3. 分开观察主对话、子代理和浏览器任务的用量。[用户报告 #126](https://github.com/vahapogut/antigravity-add-model/issues/126)提到浏览器子任务受原生额度影响。若用量无法区分，结论保留为未验证。
4. 确认桥接通信仅走本机，断开网页时明确报错。发给 Gemini 的内容仍会离开电脑，不能承诺代码完全留在本机。
