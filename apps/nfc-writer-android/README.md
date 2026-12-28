# NFC 读写工作台 Android 工程

阶段 B：正式分层工程中的 NFC 核心和单卡样品验证。不是已接通远程任务的最终发行版。

## 工程组成

- `core`：无 Android 依赖的读前检查、写入编排、验证、只读恢复及错误语义。
- `app/nfc`：Android Reader Mode 对应的 NDEF 适配，实时读取而非缓存。
- `app/data`：Room 数据库，写前意图和写后结果持久化。
- `WriterViewModel`：串行执行、生命周期授权、移除等待和检测结果合并。
- `app/ui`：Compose／Material 3 工作台；默认只读，单次写入需明确确认。

## 本期行为

1. 开启只读检测后，读取 NFC-A 标签技术、NDEF 类型、最大消息容量、可写性和现有 URI／文本预览。
2. 读取失败或非 NDEF 不按空卡处理，不格式化、不锁卡、不改密码。
3. 检测结果刷新保留上次内容；相同结果合并，避免页面抖动及历史记录堆积。
4. 单卡验证仅在 debug 的 LOCAL_VALIDATION 模式开放。填写 HTTPS、确认样品和策略后，下一张卡只处理一次，处理后撤销授权。
5. 默认 EMPTY_ONLY；OVERWRITE 需要显式选择和确认。已确认的写入目标在会话中保持固定。
6. 写前提交 Room 意图，写后调用实际 NDEF 读取，只有一个标准 URI Record 且完整网址一致才判定成功。
7. 写入开始后的异常、读回失败或落库失败均保留 UNKNOWN_RESULT，不直接重写。
8. 重启后存在 WRITING／UNKNOWN_RESULT 时禁止新写入，可明确确认原卡后只读核对；UID 仅辅助，不是身份保证。
9. 真实移除回调到达前保持执行占用。移除不能确认时暂停，不用固定延时假装标签已离开。
10. 记录可通过系统文件选择器导出 JSON，可能包含标签内容，只在应用私有目录存储，禁用备份，不请求网络或存储权限。

尚未接入：服务端配对、写入许可、WSS、网络 Outbox、远程批次、正式 Release 签名及升级。这些属于 D／E／F／G，不能将本地样品确认冒充服务端许可。

## Windows 构建

在项目根目录用 PowerShell 7 执行：

```powershell
./scripts/prepare-android.ps1 -InstallSdk
./scripts/build-android.ps1 -Tasks ':core:test',':app:testDebugUnitTest',':app:assembleDebug',':app:lintDebug'
```

脚本把 SDK、Gradle、缓存和调试签名放在根目录 `.tooling/`。现有本机 JDK 路径为 `D:\Java\JDK17` 与 `D:\Java\JDK21`，换电脑需调整脚本或配置工具链；不提交 local.properties、私钥及缓存。

工具链：Gradle 8.11.1、AGP 8.9.2、Kotlin 2.1.20、Compose BOM 2025.04.01、Room 2.7.1、compile／target SDK 35、min SDK 29。仓库带官方 Gradle wrapper 和发行包校验和。

当前验证版本为 `NFC Link 0.4.0`，versionCode 16。调试包 `com.autopraise.nfcwriter.validation` 使用验证证书。发布包 `com.autopraise.nfcwriter` 使用产品自己的发布证书，关闭本地验证写卡。

### 卡片检测和修改

1. 配对后在检测页点击「开始检测」，将标签靠近手机。页面显示读出的芯片 UID。
2. 后台进入「NFC 写卡 → 卡片记录」。同一 UID 对应一条卡片记录。保持贴卡时可修改可写卡的网址。
3. 选择终端授权门店，填写 HTTPS 网址和覆盖原因，提交后继续保持贴卡。到「写卡任务」确认结果，收到读回一致后移开标签。
4. 移开标签、切换到另一张标签、停止检测或写入结束后，原卡的编辑会话结束。遇到未知结果时，保留原卡并按照后台核对流程处理。

### 发布签名

在本机受保护的发布环境提供 `NFC_SIGNING_STORE_FILE`、`NFC_SIGNING_STORE_PASSWORD`、`NFC_SIGNING_KEY_ALIAS`、`NFC_SIGNING_KEY_PASSWORD`，使用项目的 PowerShell 7 构建入口执行 `:app:assembleRelease`。用 Android SDK 的 `apksigner verify --print-certs` 核对签名和已有正式包，再用同签名及更高 versionCode 做覆盖安装。通过验收的包放入 `exe/releases/nfc-writer/<版本>/android-universal/` 并计算 SHA-256。

隐私政策默认地址为 `https://nfccard.hxd.red/admin/nfc-link-privacy.html`。服务器将 `apps/admin/public/nfc-link-privacy.html` 随后台静态构建发布，也可将该文件直接复制到现有服务器的 `apps/admin/dist/`。上线后确认匿名访问可读取正文，并在应用市场填写同一个网址。其他部署可用 `NFC_PRIVACY_POLICY_URL` 指定公开的 HTTPS 地址。首次使用和旧版升级均需主动同意。撤回同意会停止工作台、连接与待处理上传，保留已配对终端及本地操作记录。

需要配置顾客评价入口时，可在写卡 App 顶部打开「评价链接」，粘贴美团或大众点评的餐饮店铺分享链接，生成并复制评价页直达链接。美团 `dpurl.cn` 短链接需要网络。生成的地址应在已安装对应平台 App 的手机验证店铺一致，再填写后台「评价设置」并提交审核。

## 真机测试

- 首台手机：nova 9／NAM-AL00，用户系统 HarmonyOS 4.2.0；adb 实测 SDK 31、build `NAM-AL00 4.2.0.190(C00E182R2P5)`，NFC 开启。
- USB 调试安装默认不修改标签；先独立只读检测，再用明确空白样品测试。
- 首轮只读样品的 NDEF 类型为 `org.nfcforum.ndef.type2`、容量 137 字节、可写、当时为空白。这个是 NDEF 消息容量，不等于型号标注的 144 字节用户存储。
- 已完成同一测试卡的空卡写入、已有内容拒绝、授权覆盖及超容量拒绝；2 次写入均真实读回一致。测试后卡内为 `https://example.org`，不是最终门店入口。
- 已验证关闭 NFC 暂停、恢复后不自动继续，以及本应用重启／覆盖更新后记录保留。中途移卡、只读／非 NDEF 实物样品和整批／长稳未全部验收。
- 一次测试成功不能代表整批、全部系统或长稳通过；具体结果见 `plan/阶段B-Android核心实施与验收记录.md`。

完整业务契约见 `plan/stage-a/`。物理真机结果和模拟测试在报告中分别标记。

## 阶段 C UI

常规工具布局：检测、写入、记录三个页签，主操作固定底部。两个输入框使用原生 Android EditText，修复 nova 9／微信输入法只显示候选区的问题。完整记录与待测项见 `plan/阶段C-前端迁移与安卓UI验收记录.md`。
