# 阶段 C：前端迁移与 Android UI

日期：2026-11-17。范围：React + Semi Design 迁移，原业务回归，Android 原生工具界面调整。阶段 D 的终端配对、远程任务和网络通信不在本轮范围。

## 实现

### 商家后台

- `apps/admin` 已从 Vue／Element Plus 切换为 React 18.3.1、Semi Design 2.105.0、React Router、Vite。沿用 NestJS、数据库及 `/api`。
- 保留 `/admin/login`、`codes`、`stores`、`merchants`、`/t/:entryCode`，以及既有三级角色和门店范围。
- 迁移登录恢复、内存令牌、HttpOnly Cookie 续期、退出、防迟到响应；不持久化 access token。
- 迁移商家／门店建档、门店评价链接、默认平台、二维码预览／PNG 下载／复制／启停、商品及套餐文案配置。
- 顾客端保留生成任务幂等、轮询、取消、限时恢复、草稿编辑及复制。复制失败不跳走；发布仍由顾客在平台操作。
- 采用常规侧栏、列表和表单，无统计概览、占位菜单、装饰卡片或引导长文。窄屏表格在自身区域横向滚动，支持键盘。
- 按需导入 Semi 组件，顾客页独立分包；去除未使用的 Form 全量控件依赖，构建不再包含 Markdown／Lottie 的动态求值模块。

### Android

- 检测、写入、记录三个页签；主操作固定底部，设备信息放入对话框。
- 检测页显示协议、NDEF 容量、可写性、内容、UID 和网址；写入页仅编号、网址、覆盖开关、必要结果；记录页显示编号、时间、结果，详情按需查看。
- 删除长说明、装饰卡片、重复进度和技术方案描述。异常代码留在记录详情，主界面显示简短中文。
- 保留只读检测、写前读卡、单次确认、默认禁止覆盖、容量检查、实际读回、移除等待、不确定状态核对和导出。
- NFC 引擎、数据库结构及本地写入授权规则保持原实现。本轮不写实物标签。

## 输入法问题

nova 9 + 微信输入法在 Compose 文本框聚焦时，系统报告 `mInputShown=true`，但输入法有效区域仅 1 像素，不能作为键盘正常展开的证据。

用原生 `EditText` 替换两个输入框，保留 Compose 页面及状态，取消主动显示键盘的生命周期时序逻辑。相同手机及输入法对照检查实际键盘高度 838 像素，屏幕可见完整按键。

复验命令（应用网址框已聚焦时）：

```powershell
python scripts/check-android-ime.py ime-native
```

报告只保存输入法区域大小及输入连接类型，不保存输入内容。2026-11-17 用户已手动确认：网址输入、键盘弹出与收起、收起后“准备写入”按钮均正常；此次未贴卡写入。

## 验证与交付

当前状态：阶段 C 范围内的开发、自动化及浏览器验收完成；安卓 0.2.1 原生输入框与准备写入按钮已获用户真机确认。

| 检查 | 结果 |
| --- | --- |
| 前后端类型检查／前端 ESLint | 通过；新锁文件 `npm ci` 干净重装后构建通过 |
| 工程／后端单测／后端 E2E／React 测试 | 5 + 25 + 8 + 8 = 46 项通过 |
| Android 核心／平台／刷新回归 | 25 + 3 + 1 = 29 项通过 |
| Android lint | 0 Error，2 Warning（DataExtractionRules、KaptUsageInsteadOfKsp） |
| 浏览器 onboarding／edges／roles | 全通过；26 张截图，7 档视口；所执行 axe 检查无违规，未处理脚本异常为 0 |
| 二维码／浏览器认证／数据隔离 | 15 组通过；下载 PNG 实际解码一致 |
| 生成任务协议、本地模型响应服务 | 15 组通过，非付费模型调用 |
| 阶段 A 契约复验 | 341 项静态检查通过 |
| Windows 包清单 | 2219 文件 SHA-256 一致；无私有 `.env`、server node_modules、Android SDK 或备份 |
| 新包与旧备份静态入口 | `/admin/login`、`/admin/codes`、`/t/...` 及脚本资源均通过；不是外部服务器部署 |
| 安卓真机 | 新 UI 安装、三页签、历史保留通过；键盘实际展开 838 像素；用户确认键盘、网址输入及收起后的准备写入按钮均正常 |

Android 交付：`exe/releases/nfc-writer/0.2.1-stage-c/android/auto-praise-nfc-writer-0.2.1-stage-c-validation.apk`，versionCode 6，V2 签名验证通过，已在同一包名上覆盖安装。

APK SHA-256：`b189865dc0ed671bec2728fe6a8bd6464def07435ed6a840f3daa131d7e7d9f0`。

Windows 更新包：`exe/releases/auto-praise/auto-praise-server-0.1.22.zip`，SHA-256：`d7da89f6c7f1953ce16749e65a04fd0c78aa5d2f86ce7803c8e565150bfc95ed`。本轮只生成包，不执行部署。

原始报告位于 `test/reports/`，真实手机截图及键盘前后对照位于 `test/reports/android-stage-c/`。不能将浏览器模拟生成响应视为第三方模型或平台发布验证。开发数据库启动后先新建只读备份，验收使用随机命名的隔离恢复库，不写现有商家业务数据。临时业务测试进程已关闭，隔离库保留供追溯。

## 回退

迁移前完整前端保存在 `backup/2026-11-17-stage-c/admin-vue-workspace/`，另有首次编辑前的源码及配置快照。需要回退时先停止本地预览／开发进程，保存当前 `apps/admin`，再恢复该目录并构建；后端接口和数据库未为 UI 迁移新增破坏性改动。

安卓继续使用原 `.validation` 包名与调试证书，递增 versionCode，可覆盖更新并保留记录。不卸载应用回退，不清除本地数据库；旧包直接降级可能被系统拒绝，应以新 versionCode 构建回退 UI。

本轮未部署外部服务器。阶段 B 未完成的异常实物、整批及长稳检查仍须继续，不因 UI 完成而视为通过。
