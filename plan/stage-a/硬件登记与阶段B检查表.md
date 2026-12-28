# 写卡硬件登记与阶段 B 检查表

登记日期：2026-11-17。未知项明确写待测，不能由截图或型号推断实测通过。

## 1. 首台写卡手机

| 字段 | 当前登记 | 依据 |
| --- | --- | --- |
| 品牌／机型 | 华为 nova 9 | 用户确认 |
| 型号代码 | NAM-AL00 | 用户确认 |
| 系统版本 | HarmonyOS 4.2.0，实读 NAM-AL00 4.2.0.190(C00E182R2P5) | 用户确认及阶段 B adb 实读 |
| NFC 硬件 | 官方资料确认 NAM-AL00 具备 NFC，当前手机状态待测 | 华为产品重要信息 |
| APK 安装与 Android API 兼容 | 作为首台 APK 兼容终端验证，不视作已通过 | 用户说明与本项目目标 |
| SDK_INT | 31，满足当前 minSdk 29 | 阶段 B adb 实读 |
| NFC 是否开启／能否读卡 | 已开启；NfcA／Ndef 只读检测成功 | 阶段 B 实物检测 |
| 读卡天线位置／保护壳影响 | 待测 | B 实物检测 |
| Reader Mode／NDEF 实时读取／移除回调 | 待测 | B 测试 App |

不能将“Android 专用写卡 App”误解成拒绝该手机。本项目按其 APK 及 NFC API 实际能力验收；不因用户说明而宣称 HarmonyOS 4.2 与任意 Android 环境完全相同，也不将结果外推到鸿蒙 NEXT／5+ 写卡。

## 2. 首批标签

| 字段 | 当前登记 |
| --- | --- |
| 采购标注 | 手机可用 NFC213，25mm 湿 inlay |
| 截图数量 | 20 件 |
| 实物是否已拿到／实际数量 | 用户确认标签在手边；整批数量与逐张检测待核对 |
| 实际技术列表／NDEF 类型 | 首张实测 NfcA、Ndef，org.nfcforum.ndef.type2 |
| 实际 maxSize／可写状态／已有内容 | 首张 137 字节、可写、EMPTY；不外推到整批 |
| 芯片原厂身份 | 未确认，不以商品标题鉴定 |

## 3. 检测记录模板

每张标签分配人工样品编号 T001～T020；UID 仅辅助，不替代样品编号。记录：手机 build、SDK_INT、App 版本、样品编号、检测时间、techList、NDEF type、maxSizeBytes、isWritable、读取结果、记录类型及脱敏内容摘要、失败原因。原始个人数据不进入普通日志。

## 4. 阶段 B 的执行顺序

1. APK 可安装运行，诊断输出 SDK_INT、NFC 是否存在与开关状态。
2. 独立只读模式逐张检测，确认未执行任何写入或格式化。
3. 获取一个受控测试 HTTPS 地址，先写一张明确空白的样品。
4. 实时重新读取并比较单 URI Record 和完整目标网址。
5. 标签停留时不消费下一任务；移除后才恢复等待。
6. 已有内容默认拒绝，覆盖须显式授权；非 NDEF、只读、容量不足均拒绝。
7. 写前、写入中、验证中移开标签，核对失败与 UNKNOWN_RESULT。
8. 前后台、锁屏、关闭 NFC、断网、杀进程后的行为均有明确记录。

本阶段不通过强行锁定标签制造只读样品；使用已有只读样品或在故障模拟中验证分支，报告区分真实和模拟。

若 `ignore()` 或移除回调在 NAM-AL00 不可靠，先停用自动连续模式，保留单卡检测／写入；查明并通过实物复测后再开放连续写卡，不用定时器假装移除成功。

## 5. 依赖登记

- Android 工具链／adb：阶段 B 已安装项目本地 `.tooling/android-sdk` 与 Gradle，用户授权 USB 调试后连接成功，详情见[阶段 B 记录](../阶段B-Android核心实施与验收记录.md)。
- 网络：正式域名、TLS、测试手机可达地址待确认；不在 NFC 中写 localhost 作为交付入口。
- 正式 APK 包名、签名负责人：发布前确定；不影响 A 的设计交付。
- 现有平台密钥／账号：A 不需要读取，也不记录在本表。

## 6. 官方参考

- [华为 nova 9 产品重要信息](https://consumer.huawei.com/cn/support/content/zh-cn15844298/)：列出 NAM-AL00 及 NFC 能力；该页面自身适用版本不代表本机 HarmonyOS 4.2 已实测。
- [华为 NFC 天线位置说明](https://consumer.huawei.com/cn/support/content/zh-cn16077465/)：查找 nova 9 对应感应区域，仍需实际定位。
- [Android NfcAdapter](https://developer.android.com/reference/android/nfc/NfcAdapter)：前台 Reader Mode 与移除回调。
