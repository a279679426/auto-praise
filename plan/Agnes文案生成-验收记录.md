# Agnes文案生成验收记录

日期：2026-11-05。当前实现为单进程NestJS+PostgreSQL+有界异步并发，无Redis/BullMQ运行依赖。

## 交付行为

后台二维码列表新增「生成设置」：可保存已确认门店事实、文案要求及生成开关，校验和权限在服务端执行。顾客公开入口自动发起独立任务，显示等待/生成/成功/失败，正文可编辑后复制。不会自动评分或发布。

默认模型agnes-3.0-flash，官方接口https://apihub.agnes-ai.com/v1/chat/completions。仅允许3.0/2.5 Flash，无Pro自动回退。API Key只由服务器.env加载，不入前端、任务正文或Git。

## 真实厂商验证

用户配置Key后，2026-11-05显式一次请求真实Agnes，模型agnes-3.0-flash成功返回167字中文，耗时12745ms。证据：test/reports/agnes-live.json；未保存密钥、原始响应及生成正文。此项是实际厂商响应，不是模拟器。未读取账号套餐或账单，billingVerified=false，不能据此承诺实际零计费。官方价格页当前Flash试用价为零，默认用户资格及优惠期限以账号/厂商为准，Agent Plan按列表价计费。

## 自动化证据

| 验证 | 结果 | 本地证据 |
| --- | --- | --- |
| 前后端类型检查与生产构建 | 通过 | test/reports/check.json、build.json |
| 基础回归 | 30项通过（工程5、单元17、E2E8） | test/reports/test.json |
| 数据库/登录/权限原验收 | 20组通过 | test/reports/db-auth-acceptance.json |
| 原二维码与UI回归 | 15组通过、36张截图 | test/reports/ui-qr-acceptance.json |
| 新生成专项 | 16组通过 | test/reports/generation-acceptance.json |
| 新真实浏览器 | 9张截图、七档视口、无axe/脚本错误、无横向溢出 | test/reports/ui-generation.json及ui-after/generation-* |
| 本地当前业务库启动 | ready/login/二维码读取均200 | test/reports/agnes-runtime.json |

专项测试恢复随机隔离库，验证追加迁移/重复迁移/无模型漂移、配置鉴权和跨商家拒绝、缺Key零调用、同一请求并发防重、任务凭证隔离、队列容量、并发上限、超时和取消、迟到响应、认证失败/异常响应、运行任务重启中断且不重发、等待任务重启恢复、RPM及商家日配额、入口停用。此专项上游为本机HTTP协议模拟器，不替代上述真实厂商验证。

真实浏览器验证配置保存、生成成功、刷新恢复同一任务、修改后复制当前正文、剪贴板内容及响应式布局。截图已人工查看桌面设置和390px结果页；桌面三操作排列为单行。正式手机、外网域名及平台跳转不在此验收范围。

## 数据与运行

迁移前再次备份：backup/2026-11-05-database-6ebd66d1-aaa4-4166-ad28-4c591d548395/database.dump，SHA256=9c6189b66281202bdcfb2372ff29c2cab9ace6e0981c96cdba3ab7f2da557cd9。全部3个迁移已应用，状态最新。迁移仅追加Device配置字段和GenerationTask，原二维码默认不启用生成。没有向当前业务库灌入测试商家、门店或二维码。

服务重启时已核实旧进程身份，仅停止本项目既有服务，再隐藏启动；新PID记录test/reports/server-runtime.pid。数据库连接关闭移到应用关闭阶段，调度器先停止派发、等待派发收尾、标记中断并中止请求，再断开数据库。未知外部执行结果不自动重发；本地取消不保证厂商停止处理或撤销费用。

当前默认参数：并发3、额外等待20、等待/调用各30秒、全局RPM15、商家日配额50。公开任务只用随机凭证访问，数据库存摘要，凭证放请求头，当前标签页sessionStorage保存1小时以恢复请求；不保存草稿或AI密钥。真实生产入口须HTTPS。

## 复现与后续

npm run check / npm run build / npm test；npm run test:generation可配GENERATION_UI=1运行浏览器。Windows设置PG_RESTORE_PATH指向pg_restore.exe，专项依赖一份有效备份与可创建隔离库的数据库账号。npm run test:ai:live每次真实发送一次请求，应以账号权益为准。

本地打开http://localhost:3000/admin/login，凭据在根.env的BOOTSTRAP_ADMIN_USERNAME/BOOTSTRAP_ADMIN_PASSWORD。先建立商家、门店及二维码，再在生成设置填写真实信息并启用保存，然后预览入口。NFC、平台跳转、真机扫码、正式HTTPS部署、备用内容审核与发布版本仍待后续。

代码经代理提交结果另记下方；本地文档、.env、报告、截图及备份均不纳入代码提交。

- √ 代码提交 adb7c07973168abceab68cc53e3212d326917096 已经代理推送至 origin/main，远端与本地SHA一致。30个代码/迁移/测试文件，实际凭据扫描通过；文档、.env、备份、截图与报告保留本地。
