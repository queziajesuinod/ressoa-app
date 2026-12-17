<p align="center">
  <img src="public/icons/reacut.png" width="80" height="80" alt="ReaCut 图标" />
</p>
<h1 align="center">ReaCut · 映刻</h1>
<p align="center"><strong>借助 REA 构建的开源 AI 视频剪辑器，可作为 CapCut 的替代选择。</strong><br />
在本机剪视频、导出成片，也能在 Mac 上一边和 Codex 对话，一边剪片。</p>
<p align="center">
  <strong>
    <a href="https://github.com/Xiangyu-CAS/ReaCut/releases/download/v0.9.0/ReaCut-0.9.0-arm64.dmg">下载 Mac 版（Apple 芯片）</a> ·
    <a href="https://github.com/Xiangyu-CAS/ReaCut/releases/download/v0.9.1/ReaCut-0.9.1-x64-Setup.exe">下载 Windows 版（x64）</a>
  </strong><br />
  <a href="#下载安装">安装步骤</a> ·
  <a href="#在-chatgpt-中使用-reacut">ChatGPT / Codex 插件</a> ·
  <a href="https://github.com/Xiangyu-CAS/ReaCut/contribute">参与贡献</a> ·
  <a href="README.md">English</a>
</p>
<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/source_license-MIT-45d6c0" alt="源码许可：MIT" /></a>
  <img src="https://img.shields.io/badge/status-early_development-orange" alt="状态：早期开发" />
  <img src="https://img.shields.io/badge/verified-Windows_x64_%2B_macOS_arm64-333333" alt="已验证平台：Windows x64 和 macOS arm64" /><br />
  <a href="https://madewithrea.com/builds/reacut-open-source-video-editor-rebuilt-from-rea-assisted-jianying-cap"><img src="https://madewithrea.com/badges/featured.svg" alt="Featured on Made with REA" height="20" /></a>
  <a href="https://github.com/reacher-z/Awesome-REA"><img src="https://raw.githubusercontent.com/reacher-z/Awesome-REA/main/assets/featured-by-awesome-rea-inline.svg" alt="Featured by Awesome REA" width="184" height="20" /></a>
</p>

![ReaCut 桌面版的剪辑 Agent 与时间线上的可编辑英文字幕](docs/screenshots/agent-english-subtitles.png)

## ReaCut 能做什么

### CapCut 风格的离线剪辑

在多轨时间线上剪片、加转场和特效、用关键帧做动画，也能曲线变速、混音和复用工程模板。剪辑和 MP4 / MOV 导出都在本机完成。

- **语音转字幕。** 在搭载 Apple 芯片的 Mac 上下载并配置 Whisper 模型，就能离线识别语音，生成可逐句编辑的字幕。
- **文字转语音（TTS）。** 用 macOS 自带的声音，或在系统设置下载喜欢的音色，再离线把文字变成配音音轨。 [本地语音设置](docs/LOCAL_SPEECH.md)

### 和 AI Agent 对话剪片

在 Mac 桌面版选择 **登录 ChatGPT** 来连接 Codex。告诉 Agent 要裁剪或移动哪些片段、添加或翻译字幕，也可以让它把选中的配乐放进时间线并调整音量。可以先预览再应用，整批剪辑能一步撤销。 [剪辑 Agent 指南](docs/ASSISTANT.md)

用当前源码构建的版本还可以在对话里找配乐，试听后把选中的曲目加到时间线。 [在线配乐](docs/ONLINE_MUSIC.md)

你也可以从 ChatGPT 桌面版的本地 Codex 对话发出剪辑指令，在右侧的 ReaCut 里看到时间线更新。 [ChatGPT / Codex 插件](#在-chatgpt-中使用-reacut)

## 下载安装

- **Mac（Apple 芯片）· v0.9.0。** 打开下载的 DMG，把 ReaCut 拖进「应用程序」，然后打开 ReaCut。
- **Windows 10/11 x64 · v0.9.1。** 双击下载的 EXE，按提示完成安装。

当前提供预览版。Windows 安装包未签名，macOS 首次打开时可能会出现安全提示。 [全部版本和校验值](https://github.com/Xiangyu-CAS/ReaCut/releases)

## 在 ChatGPT 中使用 ReaCut

**ReaCut 插件**可以把播放器、素材库和时间线打开在 Codex 对话右侧。你可以自己剪，也可以选中片段后告诉 Codex「把这段开头两秒剪掉，先给我预览」。

![ChatGPT 桌面版左边是本地 Codex 对话，右边打开了 ReaCut 剪辑器](docs/screenshots/reacut-chatgpt-sidebar.png)

在搭载 Apple 芯片的 Mac 上，打开 **ChatGPT 桌面版的本地 Codex 对话**，复制并发送下面这段。

```text
请安装 ReaCut 并在右侧打开剪辑器。
安装指南见 https://github.com/Xiangyu-CAS/ReaCut/blob/main/docs/CODEX_PLUGIN.md
```

截图里的侧栏需要 **ReaCut 0.9.1 或更新版本**。如果下载的是 Mac v0.9.0 预览版，请按指南构建新版 Mac 应用。 [插件安装指南](docs/CODEX_PLUGIN.md)

## 更多

[官网和视频演示](https://reacut.app/zh-cn/) · [使用指南](docs/USER_GUIDE.md) · [功能清单](docs/FEATURE_MATRIX.md) · [开发与贡献](CONTRIBUTING.md)

ReaCut 自行编写的代码采用 [MIT 许可证](LICENSE)。 [第三方组件许可](THIRD_PARTY_NOTICES.md)
