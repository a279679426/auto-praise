# 阶段 G · NFC Link 与 Windows 部署

2026-11-18，Asia/Shanghai。Android 正式签名、实体卡连续循环和长稳验收仍待完成。

## 使用手册

1. Windows 安装 PowerShell 7，解压完整服务包，在部署根目录配置 `.env`。已有安装更新前保留原 `.env`、版本包和数据库备份。
2. 双击 `start.bat`。启动会检查 PostgreSQL、按需安装锁定依赖、按需创建业务库、执行 Prisma 增量迁移并初始化缺失的管理员。就绪后 CMD 可退出，后台进程继续运行。失败时 CMD 保留错误信息。自动化调用可使用 `--no-pause`。
3. 访问 `http://localhost:11177/admin/login`。部署在其他机器时，由受信任的 HTTPS 反向代理转发到配置的后端端口，并把 `APP_BASE_URL` 设置为对外站点地址。双击 `stop.bat` 可停用该安装目录启动的后台。
4. 手机上使用配对终端开启检测，贴卡后读取 UID。在后台「NFC 写卡 → 卡片记录」查看连接状态。保持贴卡，选择授权门店并提交 HTTPS 网址及覆盖原因。到「写卡任务」核对真实读回结果，再移开卡。
5. 批次写卡时，在手机开始写卡后逐张贴卡。只有上一张的结果获得确认且移卡成功时才继续领取；出现失败、未知结果或无法确认移除时，按后台提示核对原卡。
6. 升级前保留旧版安装包和可恢复的数据库备份。若需回退，先备份升级后新增数据，再在隔离环境验证旧程序兼容性。涉及旧程序无法读取新卡片数据的场景，安排停机恢复或使用兼容修复版。

## 验收记录

| 项目 | 状态与证据 |
| --- | --- |
| 卡号、台账与授权 | √ 隔离 PostgreSQL 验证了 UID 归一化去重、换卡断开、断线拒绝提交、商家隔离、幂等提交、专用领取和读回后断开。见 `test/reports/nfc-stage-g.json`。 |
| 本机数据库与服务 | √ 已备份并核验归档可读，增量迁移执行两次，原用户、设备、检测证据和任务记录数量一致。本机 11177 的就绪检查和登录页均返回 HTTP 200。 |
| Windows 升级包 | √ 对最终 0.1.26 ZIP 解包核对 2304 个文件的哈希。实际调用 BAT 验证空库初次启动、重复增量初始化、失败窗口、后台脱离 CMD、无关 PID 保护及停用。见 `test/reports/stage-g-windows-package.json`。 |
| 卡片页视觉和交互 | √ Edge 真实渲染通过。模拟终端在弹窗打开时断开，三个编辑字段和提交按钮自动锁定。实测截图见 `test/reports/ui-after/semi-nfc-card-connected.png` 和 `test/reports/ui-after/semi-nfc-card-disconnected.png`。 |
| nova 9 调试版升级 | √ Android 接受同签名覆盖升级，最终 versionCode 16。升级前后的 31 条本地操作、9 条远程尝试与结果队列均一致。32 项 Android 单测及 Lint 通过。见 `test/reports/android-stage-g/final-version16/upgrade.json`。 |
| nova 9 实体卡 | √ 两张实卡的真实芯片 UID 分别入隔离库，每个 UID 仅一条。见 `test/reports/android-stage-g/physical-read.json`。 |
| 实体卡修改 | √ nova 9 持续贴住同一张测试卡后，完成一次授权写入并实时读回 `https://example.org/g/live-card`。后台在写入完成后显示未连接，收到移卡事件后释放终端执行槽。此前移卡取消也已验证，未发放许可或触发写入。见 `test/reports/android-stage-g/physical-write-continue.json` 和 `test/reports/android-stage-g/physical-write.json`。 |
| 实体卡连续写入与长稳 | ❌ 50／100 次实体写卡及 24／72 小时长稳待验收。 |
| 正式 Android APK | ❌ 按用户选择本轮优先验证调试版。正式签名覆盖升级、可信 HTTPS 发布与 APP 版本发现仍待实施或验收。 |

## 交付校验

### 正式门店碰卡验证（2026-11-21）

同一台 nova 9 分两个阶段使用。开发阶段可用 ADB 安装、调试和操作独立写卡验收版。顾客验收阶段先退出写卡工作台，从手机桌面用实体卡触发系统流程，ADB 仅用于读取界面和保存证据。是否需要点击系统提示按真实顾客操作记录。

使用 nova 9 独立验收版向一张获准覆盖的实体测试卡写入「共享区店」二维码对应的正式 HTTPS 地址，写入后实时读回一致。退出验收版并回到手机桌面后，用同一张卡重新碰卡，用户点击系统的「发现一个 NFC 链接」提示。随后通过 ADB 核对华为浏览器打开了相同地址，显示「共享区店」及美团、大众点评入口。此次验收通过的是碰卡后经系统确认到达正式门店网页。

[写入读回截图](../test/reports/android-stage-g/production-tap/write-verified.png) · [正式网页截图](../test/reports/android-stage-g/production-tap/nfc-system-prompt.png)

用户用另一台手机碰卡，反馈可直接打开网页。该手机的型号、系统版本和截图待补充。现有结果显示顾客手机可直接打开，也可能要求点击系统提示。下一轮在顾客模式下分别核对「共享区店」页点击美团、大众点评后，装有对应 App 的手机能否唤起平台并落在后台配置的店铺。

| 文件 | SHA-256 |
| --- | --- |
| `exe/releases/auto-praise/0.1.26/windows-x64/auto-praise-server-0.1.26.zip` | `6690497f348b85e8955b8cfd4a83f414ac9f930423544093d7aac67aeff9b2c3` |
| `exe/releases/auto-praise/0.1.27/windows-x64/auto-praise-server-0.1.27.zip` | `03677bb5c7c5b1c538a75b860def63c4a1d62b941355283a2a51e5cabd649a1d` |
| `exe/releases/nfc-writer/0.4.0/android-universal/nfc-link-0.4.0-validation.apk` | `6db1e562c32e3e26f19951bf6eb6d3796a04fab941b10d6fd153d7f2002ad598` |

√ Windows x64 0.1.27 已按当前工作区重新构建。压缩包内 2304 个文件与清单一致，包含启停脚本和卡片台账迁移，模板端口为 11177。按用户要求跳过剩余验收，本次交付完成构建和包完整性校验。

UX 通过芯片 UID 和实时连接状态减少手工编号与误改卡片。DX 复用现有写入许可、审计和启动迁移流程。AX 可通过 UID、会话、任务和读回证据定位每次修改。此次范围为 NFC、后台卡片交互和部署。
