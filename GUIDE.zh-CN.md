# 碰一碰 · NFC 与二维码门店系统 · 开发与使用说明

[返回项目首页](README.md)



## 环境与依赖

- Node.js：`^22.18.0 || >=24.12.0`；本批实测 v24.18.0、npm 11.16.0。
- Windows 使用 PowerShell 7 或更高版本；项目路径含空格，命令参数中的路径应加引号。
- 当前数据库依赖为 PostgreSQL 17；Redis/BullMQ 不再列为当前运行必需项。多人 AI 请求使用单后端有限异步并发，相关实现与业务验收尚未完成。
- 根目录 package.json 只提供命令编排，不是 npm workspace。子工程依赖各自管理。

在项目根目录执行：

```powershell
node --version
npm --version
npm run setup
```

`setup` 按现有锁文件分别执行前后端 `npm ci`。它会重建相应 `node_modules`，不修改锁定版本。已安装依赖时无需重复执行。完整 `setup` 已验证通过，前后端依赖均按锁文件重装并通过后续构建及测试。

## 配置

运行配置首选项目根目录 `.env`。首次使用时，仅在文件不存在时复制模板：

```powershell
if (-not (Test-Path -LiteralPath '.env')) {
    Copy-Item -LiteralPath '.env.example' -Destination '.env'
}
```

在本地填写连接信息及密钥，不提交 `.env`，不将其内容复制到日志或报告。

通过统一启动入口运行时，优先级为：系统环境变量 > 根目录 `.env` > 历史 `apps/server/.env`。历史文件仅补充缺失项，启动脚本不会改写已有值。

Prisma CLI 同样优先加载根目录 `.env`，历史后端配置只补充缺失项。CLI 的配置加载不会触发业务迁移；构建阶段只生成客户端。

主要配置项：

| 配置 | 用途 |
| --- | --- |
| `PORT` | 后端端口，默认 11177 |
| `DATABASE_URL` | PostgreSQL 连接；仅服务端使用 |
| `REDIS_HOST`、`REDIS_PORT` | 历史预留配置，已不属于当前方案必需项；本次文档修订未删除代码中的旧配置 |
| `JWT_SECRET`、`JWT_ACCESS_TTL`、`JWT_REFRESH_TTL` | 后续认证配置 |
| `AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL` | 后续模型接入；密钥不下发浏览器 |
| `ADMIN_PREVIEW_PORT` | 本地静态预览端口，默认 4173，可在 `.env` 中自行添加 |

模板值仅为开发示例；生产环境须配置独立凭据。启动时校验端口、数据库 URL、密钥、TTL 和日志级别；生产模式拒绝已知示例密钥。

## 检查、构建与测试

```powershell
npm run check
npm run build
npm test
```

| 命令 | 实际行为 |
| --- | --- |
| `npm run check` | 顺序执行前后端类型检查，不修改源代码 |
| `npm run build` | 顺序构建后端、前端；任一失败时整体非零退出 |
| `npm test` | 工程脚本测试 + 后端单测／E2E + React 前端测试 |
| `npm run test:engineering` | 仅运行本批静态预览测试 |

命令编排有超时及结构化结果，记录于 `test/reports/check.json`、`build.json`、`test.json`。普通检查／构建／测试的单个子命令超时为 120 秒，依赖安装为 600 秒。工程测试文件超时为 15 秒，HTTP 请求超时为 3 秒。

基础回归共30项；另有真实PostgreSQL／权限、二维码UI及16组生成专项验收。手机完整链路和正式部署尚未完成。

最新结果见[数据库与后台登录权限验收](plan/数据库与后台登录权限-验收记录.md)：构建、类型、静态检查及本批数据库／认证验收通过。

## 本地运行

前端：先构建，再启动原生 Node.js 静态服务。

```powershell
npm --prefix apps/admin run build
npm run preview:admin
```

访问 `http://127.0.0.1:4173`。修改前端后需重新构建；不提供热更新。该服务只监听本机，仅展示静态页面，不代理 `/api`。后续阶段 0.5 再接入 NestJS 静态托管和业务联调。

前端子工程的 `npm run dev` 和 `npm run preview` 也使用上述静态服务，不调用 Vite 开发／预览服务。Vite 仅用于正式构建；Vitest 作为已选测试工具使用。

后端：

```powershell
npm --prefix apps/server run build
npm start
```

启动入口读取最近一次后端构建状态，拒绝启动失败编译留下的部分 JS。最近一次构建失败时 `npm start` 明确失败；当前构建与实际启动已验证通过。`/health` 仅表示进程可响应；`/health/ready` 实际检查 PostgreSQL 与会话表，不代表 AI 或二维码手机业务已完成。

长驻服务按 `Ctrl+C` 结束；自动测试自行退出。不要关闭其他任务创建的进程。

## 目录与交付

`apps/server` 为后端，`apps/admin` 为后台，`packages/shared` 为共享类型。`plan/` 存放正式文档，`test/` 存放测试和验证结果，`backup/` 存放只增不删的回滚副本。

各子工程 `dist/` 只作为本地构建与调试中间产物。正式发布包进入 `exe/releases/<项目>/<版本>/<平台-架构>/`，镜像归档进入 `exe/docker/`。本批没有正式发布或安装包交付。

## 数据库与后台登录（2026-11-05）

```powershell
npm run db:status
npm run db:migrate
npm run seed:admin
npm run test:business
```

执行迁移前先使用 `npm run db:backup` 备份。Windows 如工具未在 PATH，设置 `PG_DUMP_PATH`、`PG_RESTORE_PATH` 为本机 PostgreSQL 对应可执行文件路径。真实业务测试从备份恢复随机命名的隔离库，需要当前角色有创建测试库权限；不会向当前业务库写合成测试账号，也不自动删除隔离库。

首次管理员的用户名与随机密码已保存在根目录 `.env` 的 `BOOTSTRAP_ADMIN_USERNAME`、`BOOTSTRAP_ADMIN_PASSWORD`；不要提交或复制到日志。初始化命令只创建缺失账号，不重置已有密码或权限。API 登录入口为 `POST /api/admin/auth/login`，当前用户、刷新和退出见最新验收记录。前端登录页面现已接入，访问 `/admin/login`。

## 后台登录与二维码（2026-11-05）

构建后运行 `npm start`，访问 `http://localhost:11177/admin/login`。根路径会跳转后台。首次管理员凭据仍在本地根 `.env` 的初始化字段，不输出到日志或Git。

平台管理员可在界面中建立商家、添加门店，再创建二维码。商家管理员只能操作自己的商家，门店操作员只能使用授权门店。二维码支持预览、复制、PNG下载和启停；公开扫码页读取真实状态，但AI评价服务未配置时只显示真实未配置提示。

`APP_BASE_URL` 决定二维码稳定地址和正式浏览器来源；目前默认localhost仅供本机访问。生产要求独立HTTPS站点地址，不含路径、查询或凭据。外网域名确定后再做手机扫码验收，不能将本机二维码当成正式手机交付。

`npm run test:ui` 使用隔离PostgreSQL、Python Playwright、OpenCV、本机Edge以及本地axe-core执行真实业务和视觉检查，需要可用的PG备份及恢复程序；测试环境和边界见[后台登录与二维码验收](plan/后台登录与二维码-验收记录.md)。前端静态独立预览仍仅展示页面，真实登录与业务操作请使用NestJS同源入口。


## Agnes 文案生成（2026-11-05）

默认 Agnes 3.0 Flash（agnes-3.0-flash），Base URL=https://apihub.agnes-ai.com/v1。用户在根 .env 填写 AI_API_KEY 后重启；密钥仅供服务端使用。当前用户Key真实请求通过，但免费资格及实际费用以Agnes账号和账单为准，不自动回退Pro。

后台「二维码入口→生成设置」填写已确认事实和要求，勾选启用并保存。顾客入口自动请求草稿，支持编辑后复制，不自动评分或发布。缺Key或未启用时如实显示未配置。

默认并发3、等待容量20、等待/调用各30秒、RPM15、商家日配额50，可通过 .env 同名 AI_* 参数调整。架构仍为单后端+PostgreSQL，不需要Redis/BullMQ；当前调度器不得多实例运行。

测试命令：npm run test:generation（添加环境 GENERATION_UI=1 可连浏览器验收），npm run test:ai:live（显式发送一次真实API请求）。专项测试使用隔离数据库和本地协议模拟器；真实厂商验证单独记录。详见[验收记录](plan/Agnes文案生成-验收记录.md)。
