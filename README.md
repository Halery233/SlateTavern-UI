# SlateTavern UI

面向 **SillyTavern** 与 **TauriTavern** 的现代实色界面扩展。

## 特性

- **双导轨实色布局**：左侧功能导轨 + 可拖拽调节宽度的导航面板 + 圆角主工作区，采用纯色表面层级与 1px 细边框，不使用高开销的全局毛玻璃模糊。
- **四套配色预设**：内置冷调（Linear 深色 / 浅色）与暖调（Claude 暖炭 / 暖纸）两套色系，支持跟随系统明暗切换与多强调色自定义。
- **独立字体与排版控制**：内置精简 WOFF2 字体（Inter、Anthropic Serif/Mono、更纱黑体 Sarasa UI SC），支持界面字体与正文字体独立切换、自定义本地字体，以及界面字号、正文字号、阅读栏宽与侧栏宽度调节。
- **原生页面与扩展兼容**：
  - 自动隔离当前 SillyTavern 主题的 `custom_css` 避免冲突，关闭外壳后自动恢复。
  - 自动发现第三方扩展注册在顶栏的入口并归置到功能导轨与设置侧栏。
  - 优化世界书、生成参数、提示词管理、扩展管理与右侧检视器的布局与控件一致性。
  - 兼容悬浮面板共存及扩展渲染的嵌入式 iframe。
- **安全可逆**：不修改原生表单结构与数据文件；地址栏附加 `?classic` 或在扩展管理中取消勾选即可退回原生界面。

## 安装

### 方式一：通过扩展管理直接安装（推荐）

在 SillyTavern / TauriTavern 中打开 **扩展管理 → 安装扩展**，填入仓库地址：

```text
https://github.com/Halery233/SlateTavern-UI
```

安装完成后刷新页面即可生效，无需手动导入主题 JSON。

### 方式二：手动放入目录

1. 将本仓库放入第三方扩展目录：
   - SillyTavern：`public/scripts/extensions/third-party/SlateTavern-UI`
   - TauriTavern：`data/extensions/third-party/SlateTavern-UI`
2. 刷新页面即可生效。

## 快捷键

- `Ctrl/⌘ + K`：命令面板（搜索对话、角色、群组、设置页与操作）
- `Ctrl/⌘ + \`：展开 / 收起左侧导航栏
- `Ctrl/⌘ + .`：展开 / 收起右侧检视器
- `Esc`：逐层关闭菜单、命令面板、设置窗口或检视器
