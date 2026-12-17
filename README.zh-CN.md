# Folio

[English](README.md)

Folio 是一款本地 Windows 论文工作台，支持 PDF 阅读与批注、分章节撰写、稿件审阅和文献订阅。

[下载 Windows x64 桌面版](https://github.com/hozumiovo/folio/releases/latest)

首次启动默认显示英文。在 **Settings → Language** 中选择 **简体中文** 即可切换。切回英文时，在 **数据与设置 → 界面语言** 中选择 **English**。桌面版与各浏览器分别记住语言偏好。切换不改变已有论文、笔记、草稿及自定义模板。

## Windows 上使用

1. 在发布页的 **Assets** 中下载文件名以 `windows-x64.zip` 结尾的桌面版压缩包，完整解压到本机文件夹。
2. 双击 `Folio.exe`。Folio 会在独立窗口中打开。再次双击会切回已打开的窗口。关闭窗口会退出应用。
3. 从旧版升级时，先关闭旧版的启动窗口。Folio 会读取原来的本地工作区和在线 AI 配置。浏览器里选过的主题可在 Folio 的「数据与设置 → 外观」重新选择。

桌面版使用 Windows 的 Microsoft Edge WebView2 Runtime。当前电脑已安装时可以直接离线启动。其他电脑如果提示缺少运行时，可从 [微软 WebView2 页面](https://developer.microsoft.com/microsoft-edge/webview2/) 获取 Evergreen Standalone Installer。

Windows 默认数据目录是 `%LOCALAPPDATA%\PaperWorkbench`。数据与设置中的「备份全部数据」可把论文、PDF、批注、稿件、审阅记录和订阅保存成 ZIP。在另一工作区选择 ZIP、检查预览并确认恢复。恢复会替换目标工作区的内容。AI 密钥由使用者在目标电脑单独配置。

在「数据与设置 → 在线 AI」中填写兼容 Chat Completions 的完整接口地址、服务商提供的模型名和访问密钥，然后点「保存并测试连接」。如果用 OpenAI，接口地址填 `https://api.openai.com/v1/chat/completions`，模型填你的 API 项目可用的模型 ID，访问密钥从 API 控制台获取。看到「在线 AI 连接成功」后，可返回原页面提交导读、翻译、提问或修改建议。

在阅读页的原文工具栏选择「上下滚动」或「左右翻页」。两种方式均可用「跳到第」输入页码并按 Enter。查看已导入的 PDF 和继续编辑已有稿件可以离线完成。

公开文献由 arXiv 与 Crossref 提供。可以从预设研究方向选择，也可以订阅期刊，例如 Icarus。其他期刊可用 ISSN 添加。

## 从源码运行

需要 Node.js 24 和 pnpm 11。请在项目目录运行以下命令。

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

构建和验收入口如下。浏览器测试默认运行 Chrome，可在安装 Edge 的电脑上将 `PAPER_BROWSER_CHANNEL` 设为 `msedge`。

```powershell
pnpm typecheck
pnpm build
pnpm test
pnpm package:windows
pnpm test:e2e
```

浏览器用例包含文献源和 AI 的真实网络请求，只提交测试生成的样本。公共测试 AI 有请求间隔。可提供 `PAPER_LIVE_AI_URL`、`PAPER_LIVE_AI_MODEL` 和可选的 `PAPER_LIVE_AI_KEY` 测试自己的服务。Windows 桌面包输出到 `release/`。打包会验证来自 Node.js 和 Microsoft 官方发布渠道的依赖，并使用 Windows .NET Framework 编译器生成桌面程序。
