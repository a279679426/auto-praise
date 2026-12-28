# 当前界面规范（阶段 C，2026-11-17）

管理后台使用 React + Semi Design；主结构是侧栏、账号栏、业务列表。表单使用标准输入框、开关与弹窗，窄屏保留操作并允许列表内部滚动。颜色以 Semi 默认蓝、白色和中性灰为主，无渐变、装饰卡片、统计占位和大段引导文案。

Android 使用 Material 3 原生工具布局，检测／写入／记录页签；表单使用原生 EditText 保证设备输入法兼容。必要状态直接显示，详情按需展开，操作按钮固定底部。

以下为旧版视觉记录，仅供追溯，不作为当前组件技术选型。

---
name: 便捷评价后台界面基线
description: 以清晰操作、真实状态和可读列表为核心的商家工作台
colors:
  primary: "#2563eb"
  primary-dark: "#1d4ed8"
  primary-soft: "#eff6ff"
  background: "#f3f6fa"
  surface: "#ffffff"
  soft: "#f7f9fc"
  border: "#d5dce7"
  input-border: "#7a8798"
  text: "#111827"
  secondary: "#526174"
  danger: "#b42318"
  danger-soft: "#fff1f0"
  success: "#116149"
  success-soft: "#ecfdf3"
  badge-text: "#43536b"
  badge-bg: "#e9eff7"
  active-text: "#176344"
  active-bg: "#eaf5ef"
  disabled-bg: "#e7edf5"
  disabled-border: "#b7c2d1"
  disabled-text: "#68778b"
typography:
  headline:
    fontFamily: "'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 650
    lineHeight: "32px"
  title:
    fontFamily: "'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
  body:
    fontFamily: "'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 550
    lineHeight: 1.6
  helper:
    fontFamily: "'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"
    fontSize: "13px"
  badge:
    fontFamily: "'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 550
rounded:
  badge: "5px"
  text-button: "6px"
  control: "8px"
  mobile-record: "10px"
  container: "12px"
  login: "14px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  field: "20px"
  section: "24px"
  workspace: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
    typography: "{typography.label}"
  button-primary-hover:
    backgroundColor: "{colors.primary-dark}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  button-text:
    textColor: "{colors.primary}"
    rounded: "{rounded.text-button}"
    padding: "10px 12px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "10px 12px"
  navigation-active:
    backgroundColor: "{colors.primary-soft}"
    textColor: "{colors.primary}"
    rounded: "{rounded.control}"
    padding: "13px 16px"
  badge-active:
    backgroundColor: "{colors.active-bg}"
    textColor: "{colors.active-text}"
    rounded: "{rounded.badge}"
    padding: "3px 9px"
    typography: "{typography.badge}"
  record-container:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.container}"
  login-panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.login}"
    padding: "36px"
  dialog:
    rounded: "{rounded.container}"
    padding: "24px"
---

# 后台界面基线

2026-11-17 技术迁移说明：本文件描述现有界面事实与样式基线，现有代码仍为 Vue／Element Plus。下一版目标改为 React + Semi Design，采用真正的 Semi 组件并映射现有颜色、排版、焦点和响应式要求。具体页面迁移、任务工作台及验收见 [专项方案](SemiDesign迁移与Android远程NFC写卡-详细开发方案.md)；本轮未改动 UI 实现或宣称迁移完成。

## Overview

**Creative North Star: "清晰的商家工作台"**

沿用已确认的操作型 Web 界面与 UIUX-Demo-Design 基线，以凭据表单、业务导航、真实数据列表和必要弹层组织工作。蓝色强调操作与当前位置，浅色背景、白色表面和清晰边界区分区域。系统中文字体服务于操作界面的可读性，不定义展示型字体角色。

本次为经授权的合并回写，依据已实现样式和组件提取，修正旧文档中未与实现一致的细节。公开入口承接相同基础色与字体；页面策略、产品能力和开发进度分别以 PRODUCT.md、实施方案及验收记录为准。

**Key Characteristics:**

- 单一蓝色操作强调，状态文字同时表达结果。
- 桌面工作区利用剩余宽度，小屏按任务改变布局。
- 清晰焦点、可恢复的错误反馈、真实二维码内容。

## Colors

前置令牌是规范数值来源，颜色按操作、状态及中性表面分工，不额外引入品牌辅色。

### Primary

主蓝用于主要按钮、链接、光标与焦点。深蓝用于悬停和通知文字，浅蓝用于当前导航、通知及文字按钮悬停背景。

### Neutral

背景灰用于页面底，白色用于表单、列表和导航。浅灰表面用于表头及次要按钮悬停；常规边界用于容器分隔，较深输入边界用于识别可填写区域。正文深色用于主要内容，次要文字用于账号角色、门店上下文及辅助说明。

错误使用危险色与浅红底；成功消息和启用徽标使用各自已实现的绿色组合。禁用按钮采用禁用底色、边界与次要文字，停用徽标保持中性灰蓝。

**The 操作与状态分工 Rule.** 主蓝标记操作或当前位置；错误、启用、停用仍以中文文字明确说明，不能只靠颜色传达。

## Typography

全界面采用前置令牌中的系统中文字体栈，无独立展示字体或等宽字体。登录主标题使用 headline；弹层标题使用 title；正文使用 body；字段标签、按钮与导航使用中等字重。辅助说明使用 helper，徽标和账号角色使用较小字号。标题与正文按既有组件层级区分，不添加装饰性小标题。

## Layout

桌面应用外壳为两列网格：导航宽度（216px），工作区为 `minmax(0, 1fr)`；整体最小高度为（100dvh）。导航是网格列，未采用视口固定定位。主内容内边距（32px），顶部账号栏最小高度（76px）。工作区不受全局最大宽度约束。

视口宽度不大于（900px）时变为单列，网格行明确为 `auto 1fr`，导航行按内容高度占位。导航横向排列并换行；不把旧文档的横向滚动描述保留为规范。主内容内边距降为（24px），顶部账号栏最小高度（64px）。不大于（480px）时左右内容边距为（16px），账号信息可换行。

列表在不大于（760px）时由桌面表格转为行卡片：卡片间距（12px），卡片内边距（16px），名称和上下文占整行，状态与操作位于后续行。表头视觉隐藏但保留表格语义，长内容允许断行。

登录页居中单列表单，面板最大宽度（420px），页面左右留白（16px）；面板常规内边距（36px），不大于（480px）时为（28px 24px）。相关间距沿用（8／12／16px），区域间距沿用（24／32px）；字段分隔另使用（20px）。

**The 内容占位 Rule.** 小屏导航按内容高度占位，剩余空间交给工作区；数据列表不能被全局最大宽度压成窄列。

## Elevation & Depth

常规表面通过底色、细边框和间距分层，不新增卡片阴影。弹层复用 Element Plus，遮罩为 `rgba(17, 24, 39, 0.35)`；库自身的默认弹层阴影不扩展为自定义阴影令牌。现有焦点使用外轮廓而非装饰性发光。

## Shapes

输入框、按钮、通知采用 control 圆角；记录容器和对话框采用 container 圆角；登录面板略大，移动记录卡片略小。徽标与文字按钮采用各自较小圆角。容器和输入边界均为（1px）实线；不把记录表格内部裁切当作全页面隐藏溢出的方案。

## Components

### 按钮

主要按钮为蓝底白字，次要按钮为白底深色文字和输入边界，文字按钮为透明底蓝字。操作按钮最小高度（44px）。主要按钮悬停转深蓝，次要按钮转浅灰底，文字按钮转浅蓝底。禁用有明确外观和不可用光标，提交中替换为中文进行时文字。

### 字段

可见标签置于字段上方，普通输入最小高度（46px），行高（24px）。焦点为主蓝（2px）轮廓，输入外偏移（2px）；通用键盘焦点外偏移（3px）。密码复用组合字段与显示切换按钮，图标来自现有图标库，点击区至少（44px）。

### 导航与列表

导航项最小高度（46px），默认次要文字，悬停浅灰底，当前项浅蓝底与主蓝文字。桌面列表单元格内边距（16px 20px），浅灰表头、白底数据行、行间细分隔；操作靠右并允许换行。徽标是文字状态，不作为可点击筛选器。

### 登录容器与弹层

登录容器为白底细边框，不添加营销内容或无业务依据的侧栏。弹层沿用 Element Plus 对话框，最大宽度与高度均比视口少（32px），内容可纵向滚动，关闭按钮点击区（44px）。键盘焦点与 Escape 行为沿用组件。

二维码预览弹层设定宽度（440px），真实二维码图片最大宽度（240px），窄屏随容器收缩。读取中、失败重试、地址范围、停用和配置未完成均明确显示；复制与下载按内容换行。二维码必须来自真实编码结果，不能用装饰图代替。

### 状态与动态

错误和成功消息为带中文内容的色块，长内容可断行；重要失败保留在页面或弹层内。空、加载、禁止操作、未配置和会话到期都有明确反馈。减少动态效果偏好将动画和过渡时长降为（0.01ms），滚动改为自动。

## Do's and Don'ts

### Do:

- Do 沿用既有操作蓝、中性表面和系统中文字体。
- Do 保留可见焦点、明确状态文字、错误恢复和提交中反馈。
- Do 让桌面列表占据工作区，并按已实现断点切换导航与行卡片。
- Do 使用真实二维码、现有图标库和精确几何品牌标识。

### Don't:

- Don't 添加假插画、装饰图表、空卡片或无业务依据的营销区。
- Don't 通过全局隐藏溢出来掩盖布局缺陷。
- Don't 把尚未完成的产品能力或单次验收结论写成视觉令牌。

提取依据：tokens.css、main.css、AppShell、LoginView、RecordList、QrPreviewDialog；补充组件与字形来源为 BrandMark。真实运行证据为 `test/reports/ui-onboarding.json` 和 `test/reports/ui-roles.json`，两份报告状态为 PASS；本次记录未另行启动浏览器。机器可读扩展位于同目录 `design-tokens.json`，前置令牌拥有基础令牌，扩展仅记录边界、焦点、预览组件和叙事。
