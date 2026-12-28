# 碰一碰 · NFC 与二维码门店系统

**简体中文** · [English](README.en.md) · [项目详情](https://a279679426.github.io/auto-praise.html)

## 多家门店怎么检查 NFC 标签和二维码有没有指错店？

为每家门店分配可追踪的二维码或 NFC 入口。管理员管理商家和门店，现场人员可以核对标签指向以及入口是否启用。

```mermaid
flowchart LR
  A["商家"] --> B["门店"] --> C["入口地址"] --> D["二维码或 NFC"] --> E["扫码页"]
```

## 快速开始

使用 Node.js 24.12+ 和 npm。先构建后台的静态预览，查看页面与导航。

```sh
npm run test:engineering
npm run setup
npm run check
npm run build
npm run preview:admin
```

按终端地址打开后台。先区分商家、门店和二维码三层，再检查 `apps/nfc-writer-android` 中的写卡端。

## 使用说明

5 项静态预览测试通过，管理后台构建成功。构建提示缺少 dianping.jpg，尚未联调真实门店、扫码和 NFC 标签。

真实登录与扫码业务依赖 NestJS、PostgreSQL 和本地 `.env`。手机验收还需要可访问的 `APP_BASE_URL`。测试请使用独立数据库和测试标签。

## 相关文件

[apps/admin](apps/admin) · [apps/server](apps/server) · [apps/nfc-writer-android](apps/nfc-writer-android) · [.env.example](.env.example) · [详细使用说明](GUIDE.zh-CN.md)
