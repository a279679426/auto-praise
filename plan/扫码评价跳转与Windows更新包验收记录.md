# 2026-11-05 扫码评价跳转与 Windows 更新包

- 已完成门店美团/大众点评 HTTPS 评价链接设置，服务端仅允许白名单域名并校验租户/门店范围，修改写入审计日志。
- 公开入口返回经过服务端校验的平台按钮，默认平台排序优先；链接未配置时不显示跳转按钮。
- 文案生成成功后，顾客可编辑当前正文并点击“复制并前往平台评价”；剪贴板失败保留编辑框并提示手动复制，打开失败时可单独打开链接。没有自动评分或代客发布。
- 已增加 `Store.meituanReviewUrl`、`Store.dianpingReviewUrl` nullable columns，迁移 `20261105060450_store_review_links` 已对本地开发库执行。更新包采用 Prisma `migrate deploy` 前向迁移。
- 后端/前端类型检查通过；工程 5 项、后端单测 32 项、E2E 8 项、真实隔离数据库与认证验收20组通过。新增链接校验专项8项通过。真实开发服务返回公开入口的两平台按钮，并验证默认排序；测试行已清理。
- Windows 包含便携 Node、前后端构建、Prisma CLI/客户端、Prisma migrations、Windows PowerShell 启停/检查/更新脚本与 pg 工具。更新会停服、备份数据库、迁移并启动；PID 和服务日志在包目录下。
- 更新包路径：`exe/releases/auto-praise/auto-praise-server-0.1.0-20261105064652.zip`。解包验证文件结构、无 `.env`、环境检测以及离线迁移状态。此开发机上验证了隐藏脱离进程启动、HTTP ready、status、stop；关闭调用终端后服务保持运行。
- 环境检测验证通过（仅对本机 PostgreSQL/Node/Windows 运行条件成立）。用户服务器尚未提供，故未在目标服务器执行实际部署、TLS/DNS/防火墙、AI 真实调用或手机扫码测试。API_BASE_URL、AI key 与商家链接需由部署者在服务器配置。
- 部署说明在包内 `README.txt`。首装：解压到稳定目录，复制 `.env.example` 为 `.env` 并配置，运行 `check-env.bat`，再 `start.bat`。更新使用 `update.bat`；它需目标机安装/可达 PostgreSQL 并能使用包内 `pg_dump.exe`。
