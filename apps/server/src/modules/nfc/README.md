# NFC 服务端

管理端 `/api/admin/nfc/**` 使用原后台登录；终端 `/api/nfc-terminal/**` 使用独立 Bearer 凭证。WebSocket `/ws/nfc/terminal` 用 Authorization 头，连接后先发送 `{"protocolVersion":"1.0"}`。

接口及载荷以 `plan/stage-a/nfc-openapi.json` 为准；状态与实施细节见 `plan/阶段D-NFC服务端实施与验收记录.md`。修改 Schema 后运行 `python scripts/generate-nfc-contract.py`，同步运行时校验和线类型；测试会核对 Schema 一致性。

```powershell
npm --prefix apps/server run build
npm run test:nfc
```

先备份、恢复到隔离库并通过验收，再使用增量迁移。不要使用 `db push`、`migrate reset` 或清空任务／事件来处理物理结果未知。

后台使用 `GET /api/admin/nfc/detections` 分页读取商家 UID 卡片台账，以及 `GET /api/admin/nfc/tasks/:taskId/recovery-options` 读取当前待核对任务的原卡证据。两者均限管理员并校验商家授权。无正式 APK 发布信息时版本接口返回 null。

终端使用 `POST /api/nfc-terminal/cards/presence` 开启、续约和关闭贴卡会话。开启需要实际检测报告，续约只对当前有效会话生效。最后一次续约后 8 秒失效。每个 UID 全局唯一，同终端开启另一张卡时关闭前一张卡的会话。已读卡的离线补传仅更新台账。

后台管理员通过 `POST /api/admin/nfc/cards/:uid/write` 为当前会话提交一次网址改写，终端通过 `POST /api/nfc-terminal/cards/:sessionId/claim` 领取。服务端在发放写入许可时重新核对卡号、会话有效期和门店权限。任务只在芯片实际读回一致后报告成功，执行槽按原协议在确认移卡后释放。
