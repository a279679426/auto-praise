# 商家后台

React 18 + TypeScript + Semi Design 2.105.0，使用 React Router；构建入口仍为 `apps/admin`。后端、路由、登录 Cookie 和业务接口保持兼容。

```powershell
npm --prefix apps/admin ci
npm --prefix apps/admin run type-check
npm --prefix apps/admin run lint
npm --prefix apps/admin test
npm --prefix apps/admin run build
npm start
```

通过后端同源访问 `/admin/login`。`npm run preview:admin` 仅提供静态预览，不提供登录或数据库接口。

- 二维码入口：列表、分页、创建入口引导、预览、复制链接、下载 PNG、启用／停用、文案配置。
- 门店：角色范围内列表、建档、评价链接及默认平台设置、创建二维码。
- 商家：仅平台管理员可访问，支持建档及添加门店。
- 顾客入口 `/t/:entryCode`：读取门店、生成及恢复任务、轮询／取消、编辑草稿、复制并前往平台。

Access token 仅在内存；Refresh token 使用 HttpOnly Cookie。续期单次合并，跨标签页使用 Navigator Locks，过期与网络中断分开处理。不在 localStorage 保存登录令牌。

生成凭证在当前标签页限时恢复；StrictMode 重挂载复用 requestId。卸载中止轮询，迟到响应不覆盖当前任务。复制失败保留草稿并关闭预开的空白窗口。

回归：`npm test` 包含前端测试；`npm run test:ui` 在隔离 PostgreSQL 上运行真实浏览器验收。生成接口浏览器测试使用明确标记的响应夹具；任务协议使用 `npm run test:generation` 的本地模型服务验证，不产生付费请求。

迁移前完整 Vue 工作区保存在 `backup/2026-11-17-stage-c/admin-vue-workspace/`，不混入现行构建。详见 `plan/阶段C-前端迁移与安卓UI验收记录.md`。
