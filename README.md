# GravityBridge

在 macOS 独立 Antigravity 测试副本中研究 Gemini 网页对话、模型选择与原生工具回传。代码和文档记录截至 2026-12-15 的实现。

**[功能与使用说明](功能与使用说明.md) · [四页 PDF](GravityBridge-guide.pdf) · [六档与工具验收](六档与工具验证.md)**

> 这是研究源码快照，不含可直接安装的客户端。正式版未接入，MCP、开机自启和一键安装尚未实现。Google 的 [Antigravity FAQ](https://antigravity.google/docs/faq/) 明确限制修改运行时，使用修改版有账号风险。建议先进行下方本机测试，勿在正式客户端或主账号上尝试历史部署流程。

## 实际验证范围

| 能力 | 结果与限制 |
| --- | --- |
| 网页选择 | Neon、Hydrogen 各低、中、高六档，逐档核对网页并收到一次正确答案。不能推断实际后端路由或额度。 |
| 静默对话 | 使用已有普通 Chrome 窗口中的非活动标签页。隐藏页面有时会超时，提交状态不明时不会自动重发。 |
| 文件工具 | Neon High 已通过原生读取、用户授权、精确替换和复查。默认普通文本，不开放任意命令。 |
| 独立服务 | 已通过模拟扩展的本机测试，尚未作为正式产品部署。 |

## 先运行本地测试

在 macOS 和 Node.js 22.23.2 下验证，需允许本机回环通信。下列测试不需要登录或发送 Gemini 请求。

```sh
node --test *.test.mjs
# 如已安装 Google Chrome，可再检查未排版的模拟页面
node silent-dom-check.mjs
```

未配置上游源码时预计 31 项通过、2 项跳过。可选环境变量 `AGM_SRC` 指向含依赖及构建产物的 [上游源码快照](https://github.com/vahapogut/antigravity-add-model/tree/9713fc585877741a28e29b14cfc703014b596ba0)，用于完整的 33 项测试。没有随仓库分发上游应用、账号配置或登录态。

## 代码导航

- 对话入口和路由见 `menu-session.mjs`、`bridge.mjs`、`chat.mjs`。
- 选择校验和后台回答采集见 `web-menu.mjs`、`select.mjs`、`browser-turn.mjs`、`capture.mjs`。
- 本机服务和扩展生成见 `relay.mjs`、`relay-worker.js`、`standalone.mjs`。旧 `extension/` 只检查菜单，不能代替生成的对话版扩展。
- 工具权限与结果关联见 `native-agent.mjs`。独立实验见 `tool-lab.mjs`。
- [研究对照](GitHub同类项目调研.md)、[验证历史](验证记录.md)、[网页回包排查](网页回包排查.md) 记录不同阶段，旧结论请按日期阅读。

## 数据与配置

仅桥接服务在本机运行。提问、匹配的对话历史及工具模式指定的文件正文会发给 Google Gemini。不要提交机密内容，勿将整个生成目录、凭据或私有日志提交到版本库。

历史实测脚本依赖独立测试环境。公开版用 `GB_TEST_HOME` 指定已有测试目录，使用 `AGM_SRC` 指定外部代理源码。它们不是普通安装步骤。`verify-live.py`、`live-check.mjs` 和工具实验的真实模式会向网页提交请求。历史脚本 `verify-mac.sh` 会下载外部依赖。公开验证数据位于 `records/`，不含本机令牌。
