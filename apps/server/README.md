# 业务后端

NestJS + TypeScript，采用 ESM。产品架构见 [开发计划](../../plan/NFC与二维码便捷评价系统-开发计划.md)，统一命令见 [根目录 README](../../README.md)。

## 运行命令

推荐从项目根目录执行：

```powershell
npm --prefix apps/server ci
npm --prefix apps/server run type-check
npm --prefix apps/server run build
npm start
```

也可以在本目录执行 `npm run build`、`npm start`。启动入口先检查最近一次构建状态，再加载 `dist/main.js`。编译失败时拒绝启动部分产物。构建状态保存在 `test/reports/server-build.json`；构建与该状态文件应配套保留。

原有 18 个构建诊断已修复，构建和统一启动入口已验证通过。详见 [最新验收记录](../../plan/后端基础能力-编译与运行验收.md)。构建前和安装依赖后自动生成 Prisma 客户端，不执行迁移。

## 配置与调试

`npm start`、`start:prod` 统一加载环境：系统环境变量 > 根目录 `.env` > 本目录历史 `.env`。已有配置不被改写，也不输出配置值。配置校验、Prisma CLI 配置统一、JSON 脱敏日志、追踪与异常处理已接入。数据库与后台认证已接入并完成本批后端验收，实时生成尚未实现。2026-11-05 已确认采用单后端有限异步并发；原 Redis/BullMQ 接入计划撤销，旧依赖和配置尚待后续清理。

本目录的 `npm run start:dev` 使用 NestJS 编译与监听，`start:debug` 使用 NestJS 调试监听；两者通过 Node 的 env-file 参数加载相同配置来源，不使用 Vite。统一验收启动请使用 `npm run build` 后 `npm start`。

默认端口为 11177，可用 `PORT` 调整；当前根路径重定向至 `/admin/`，`/health` 只检查进程响应，数据库和会话表就绪使用 `/health/ready`；两者都不代表实时生成业务已经就绪。

## 测试

```powershell
npm --prefix apps/server test
npm --prefix apps/server run test:e2e
```

后端单元测试 8 项、基础 E2E 8 项；另有根目录 `npm run test:business` 的 20 组真实数据库与权限验收。根目录 `npm test` 为子命令设置超时并生成结构化结果。基础异常测试使用显式数据库替身；数据库与权限结论只引用真实隔离库验收。

## 局部规范

遵循本目录 `AGENTS.md`。本批没有安装或配置外部监控，也未验证生产遥测。Prisma 开发按实际安装版本选择本目录 Skills，不能根据 Skill 默认值擅自升级大版本。

数据库客户端保持 Prisma 7.10.1，PG 适配器同版本。安装钩子只生成客户端，不再自动同步 Skills；需要时手动选择并加载项目 Skills。

当前后端范围与权限接口见[数据库与登录权限验收](../../plan/数据库与后台登录权限-验收记录.md)。根 .env 保存首次管理员初始化凭据；不写入报告，不提交到 Git。

## 后台同源托管与二维码

已托管 `/admin/` 页面和 `/t/:entryCode`；根入口重定向后台，健康检查仍为 `/health`、`/health/ready`。后台新增商家／门店创建以及 `/api/admin/devices` 的二维码创建、读取、PNG和状态接口；公开入口只返回可公开的门店名与真实配置状态，并限制请求频率。

浏览器登录模式通过 `X-Client-Type: browser` 启用HttpOnly刷新Cookie并校验Origin，原显式refreshToken接口继续兼容。生产APP_BASE_URL必须是HTTPS站点地址，Cookie使用Secure。同源API当前采用默认 `/api` 前缀；前端路由在 `/admin`，不能仅改变服务端前缀而不调整前端构建配置。

本批没有结构迁移；新建测试数据只进入随机命名隔离库。完整状态、依赖许可证和未完成范围见[验收记录](../../plan/后台登录与二维码-验收记录.md)。
