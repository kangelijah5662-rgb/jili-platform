# 积力智能运营系统 · Jili

积力是一款基于 Electron 和 SQLite 的开源桌面工作台。商家可以把营业时间、套餐规则等资料放进知识库，在处理评价和私信时复用这些资料，也可以按平台整理经营报表和待办任务。

**当前阶段为开发原型。** 仓库提供源码和本地测试。部分平台适配使用模拟数据或依赖网页结构，尚未验证完整的真实商户流程。

## 从本地开始

准备 Node.js 22.12 或更高版本、npm、Python 3 和本机 C++ 编译工具链。macOS 可安装 Xcode Command Line Tools。首次安装需要联网下载 Electron 和构建依赖。

```sh
git clone https://github.com/kangelijah5662-rgb/jili-platform.git
cd jili-platform
npm ci
npm run rebuild
npm start
```

`npm run rebuild` 为 Electron 重新编译 better-sqlite3。更换 Electron 版本或遇到原生模块 ABI 不匹配时，重新执行这一步。

首次试用可以先在知识库里新增一条虚构门店的营业时间，保存后重新打开检查。这个流程无需商家账号或 AI 密钥。

## 可以探索什么

| 模块 | 主要功能 |
| --- | --- |
| [知识库](skills/knowledge-base) 与 [调度器](skills/scheduler) | 管理门店资料，注册定时任务 |
| [评价管理](skills/review-manager)、[AI 回复](skills/ai-reply) 与 [私信](skills/auto-reply-private) | 整理消息，按关键词和知识库生成回复建议 |
| [抖音报表](skills/report-douyin) 与 [美团报表](skills/meituan-report) | 汇总经营数据，生成报表 |
| [商品标题](skills/douyin-product-seo) 与 [直播](skills/douyin-local-live-control) | 分析标题与商品状态，整理直播场次和问答 |
| [小红书笔记](skills/xiaohongshu-monitor) 与 [发布单](skills/xiaohongshu-publisher) | 整理选题、草稿、素材和审核清单 |

## 测试与开发

运行 `npm test`，在临时目录中执行 12 组模块测试。测试通过 Electron 自带的 Node.js 加载 SQLite，AI 相关场景使用模拟响应。另有 `npx electron test-full.js` 可打开窗口检查 IPC、插件、存储和连接器，结果写入系统临时目录的 `jili-full-result.txt`。

- [主进程](src/main) 负责插件加载、事件总线、存储和 AI 配置。
- [预加载脚本](src/preload) 向[界面](src/renderer)提供进程间调用接口。
- [业务模块](skills)按目录组织。新增模块可参考[示例插件](src/plugins/hello-plugin)和 [AI 调用规范](docs/底盘AI调用规范.md)。

## 数据和权限

- 只接入自己有权管理的账号，遵守对应平台规则。先用测试数据验证，发送消息或发布内容前人工核对。
- AI 功能可选。配置后，请求可能把消息和知识库内容传给所选服务商并产生费用。当前配置保存在本地 SQLite 中，密钥未加密。请勿提交数据库、缓存或真实凭据。
- 商品分析默认不绑定商户或群聊，飞书通知默认关闭。启用后需要另行接入监听 `feishu:send` 的发送插件。
- 插件在主进程中执行，主窗口未开启 Chromium 沙箱。只安装经过审查的插件，只打开可信网页。
- 美团模块的 Python 巡航脚本是可选演示，需要另配 DrissionPage 和浏览器调试环境，返回的数据为模拟示例。

## 许可证

项目源码使用 [ISC 许可证](LICENSE)。第三方依赖沿用各自的许可。平台名称仅用于说明适配对象。
