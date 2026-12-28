# 阶段 B：Android NFC 核心实施与验收记录

日期：2026-11-17  
状态：核心实现、构建及指定手机／样品主链路通过；扩展故障、整批与长稳尚未验收，不标记阶段 B 全量关闭。

## 1. 代码与交付

- 工程：[apps/nfc-writer-android](../apps/nfc-writer-android/README.md)。
- Kotlin JVM core：独立 NFC 策略、串行读写编排、写后验证和只读恢复。
- Android app：Compose／Material 3、NFC-A Reader Mode、实时 NDEF 适配、Room 本地记录、生命周期暂停和标签移除等待。
- 工具脚本：`scripts/prepare-android.ps1`、`scripts/build-android.ps1`，工具及缓存位于项目 `.tooling/`。
- 构建产物归档到 `exe/releases/nfc-writer/`；与原 Windows 服务版本分别管理，未改动服务端发布版本。

当前交付为 `0.1.3-stage-b`／versionCode 4，已在用户手机覆盖安装。APK：[阶段 B 验证包](../exe/releases/nfc-writer/0.1.3-stage-b/android/auto-praise-nfc-writer-0.1.3-stage-b-validation.apk)。SHA-256：`ba0cb17343790b478276ff5c09fd799e8884e6607b864c2a42f77ef518e9abe1`，大小 27,026,603 字节。

本工程是正式产品分层实现的阶段 B 验证版本，不是远程写卡功能已经全部完成的发行版。服务端配对、写入许可、网络补传、批次和正式签名仍属于后续阶段。

debug 的本地单卡验证使用独立 `.validation` applicationId 和调试签名；release 默认关闭 LOCAL_VALIDATION。后台未实现的远程许可不会被本地确认冒充。

## 2. 自动化与构建证据

| 验证 | 结果 | 范围 |
| --- | --- | --- |
| core JUnit | 25 项通过 | 默认拒绝覆盖、容量、写前落库、写后实际读取、结构／URL 核对、暂停、未知结果、原卡只读恢复 |
| Android／Room Robolectric | 3 项通过 | 标准 URI 编码、UTF-8 容量、数据库重新打开后保留写入意图 |
| 只读刷新回归 | 1 项通过 | 读取过程中不清空旧结果，相同结果不重复插入历史 |
| APK 构建 | 通过 | minSdk 29、target／compileSdk 35 |
| Android lint | 无 Error | Warning 单独记录，不能称为零警告 |
| APK 签名校验 | 通过 | Android Debug 证书，非正式 Release 证书 |

lint 保留 3 项 Warning：DataExtractionRules、KaptUsageInsteadOfKsp、MissingApplicationIcon。未将零 Error 描述成零警告；正式图标、数据导出策略及注解工具改进在后续发布准备核对。

本地证据：`test/reports/android-stage-b/summary.json`、`read-refresh-red.xml`、`read-refresh-green.xml`，JUnit 详细结果在各模块 build/test-results。摘要中的物理结果随实测补充，不将模拟测试当真机结果。

## 3. 真机登记

| 项目 | 实读／实测结果 |
| --- | --- |
| 手机 | HUAWEI NAM-AL00／nova 9 |
| 系统 build | NAM-AL00 4.2.0.190(C00E182R2P5) |
| SDK_INT | 31，满足当前 minSdk 29 |
| NFC | 硬件存在，mState=on |
| USB | 用户开启 USB 调试并授权后连接成功 |
| 安装与启动 | 实际安装并启动，记录保留的覆盖更新成功 |
| 首张标签 | NfcA、Ndef、org.nfcforum.ndef.type2 |
| 最大 NDEF 消息容量 | 137 字节；不能误写成“可用 144 字节网址” |
| 只读结果 | 可写、EMPTY，未修改标签 |

只证明已检测样品的实际能力，不证明整批标签为原厂 NTAG213，也不表示 20 张全部通过。

## 4. 实物测试状态

| 场景 | 当前结果 |
| --- | --- |
| 独立只读检测 | 已通过，用户及 adb 界面证据一致 |
| 写卡前读取能力与现有内容 | 已通过；EMPTY_ONLY 写前 EMPTY，覆盖写前 NONEMPTY，有 Room 证据 |
| 单张空卡写入及真实读回 | 已通过；https://example.com，VERIFIED，单 URI Record |
| 已有内容默认拒绝 | 已通过；TAG_NONEMPTY，未覆盖 |
| 明确授权覆盖 | 已通过；改写为 https://example.org 并实时读回一致 |
| 容量不足拒绝 | 已通过；150 字符测试 URL 实际消息 147 字节，超过 137 字节，被 TAG_CAPACITY 拒绝 |
| 精确容量边界 | 已验证 140 字符 URL 编码为 137 字节，容量检查通过后被已有内容策略拒绝；不是边界物理写入成功 |
| 移除与再次接近 | 已验证停留禁用准备按钮、移除后可准备下一次并再次执行；未冒充自动批次连续写卡已完成 |
| NFC 关闭／恢复 | 真机关闭 NFC 后工作台暂停，恢复开启后不自动恢复会话；原开关状态已恢复为 on |
| 应用重启／覆盖更新 | 已 force-stop 本应用并覆盖安装 0.1.3，6 条写卡操作 ID 全量保留，冷启动工作台暂停 |
| 中途移卡、未知结果恢复 | 单元测试通过，实物故障注入待测 |
| 整批样品、长稳、正式升级 | 未验收；不以首次读卡替代 |

实物证据：`test/reports/android-stage-b/physical-write-proof.json`、`lifecycle-proof.json`、只读前后 UI XML／截图及本应用私有数据库快照。共 6 条本地验证任务：2 次 VERIFIED、3 次 TAG_NONEMPTY、1 次 TAG_CAPACITY；观察 UID 去重为 1，不代表 6 张不同卡。拒绝操作时仍观察到原卡为 https://example.org，无未知结果遗留。

核心物理写入及容量测试在 0.1.2 上完成；0.1.3 仅增加按钮旁的禁用原因提示，未改动读写引擎。0.1.3 构建、29 项自动化、安装、记录保留、冷启动及 NFC 开关恢复已验证。

## 5. 真机发现问题及处理

### 5.1 读完后页面抖动

实物读卡触发重复回调时，旧代码将 result 清空，并插入／移除进度条，造成结果区高度变化；相同结果还重复写历史。

已先用实际 ViewModel + 假 NFC Port 的重复回调测试复现断言失败，再修复为保留上次结果、固定状态／进度空间、合并相同结果。回归转绿；0.1.1 覆盖安装后，用户确认“不再抖动”。

### 5.2 首次唤起键盘

0.1.1 上出现输入框已启用且有焦点、输入法服务报告已显示但画面不显示的情况；用户确认其他应用可用，切换应用后本应用也能唤起。不能仅据此断定输入法根因。

0.1.2 增加 URI 键盘类型、Done 行为、焦点／恢复后的显示请求和 adjustResize。用户确认“能输入”，实际界面读到 `https://example.com`。这不是所有输入法／首次安装场景的全量兼容结论。

### 5.3 写入准备按钮禁用

实际读到按钮父节点 enabled=false，样品输入框可编辑、NFC 开启，属于等待当前标签移除的保护。用户随后确认标签仍在手机背面或附近。此时不应绕过移除检查强行写入。

操作流程应明确：先移开标签 → 填网址及确认策略 → 授权单次写入 → 出现等待提示后再贴卡。界面需要在按钮旁明确禁用原因，避免把保护误认为失效。

0.1.3 已补按钮旁提示：等待移除、正在处理、存在不确定结果、已进入等待及网址为空分别说明原因，不绕过保护。

## 6. 当前边界

- 本阶段只写明确授权的单张样品；默认空卡策略，不能自动覆盖或锁卡。
- 网络、系统权限、NFC 数据格式及容量都不从商品标题推断。
- 已完成指定样品主流程，不将其扩大为全部异常、全部型号或整批通过。阶段 B 的完整异常验收仍需中途移卡、真实只读／非 NDEF 样品及写入中杀进程等；在该验收清单关闭前，不宣称 B 全量完成或进入 F 正式验收。
- 阶段 C 前端迁移可独立启动，但本轮未修改既有 Vue／Element Plus 或业务 API。
- 设备数据导出限于本项目 App 自身的数据库与界面，未修改其他 App、切换键盘或修改 USB 设置；调试授权由用户完成。仅在已告知的测试中短暂关闭／开启 NFC，并已恢复原 on 状态。
