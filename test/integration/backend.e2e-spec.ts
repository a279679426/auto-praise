import { GenerationRunner } from "../../apps/server/src/modules/generation/generation-runner.service.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  INestApplication,
  Post,
} from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { IsString } from "class-validator";
import request from "supertest";
import { AppModule } from "../../apps/server/src/app.module.js";
import { configureApplication } from "../../apps/server/src/configure-app.js";
import { PrismaService } from "../../apps/server/src/common/prisma.service.js";
import { Public } from "../../apps/server/src/modules/auth/auth.decorators.js";
import { databaseFixture } from "../server/database-fixture.js";

class Input {
  @IsString() name!: string;
}
@Controller("regression")
@Public()
class RegressionController {
  @Get("error") fail() {
    throw new Error("password=do-not-expose");
  }
  @Get("bad") bad() {
    throw new BadRequestException({
      code: "BUSINESS_ERROR",
      message: "业务输入有误",
    });
  }
  @Post("validate") validate(@Body() value: Input) {
    return value;
  }
}

describe("真实应用配置、追踪与异常处理", () => {
  let app: INestApplication;
  beforeEach(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [RegressionController],
    })
      .overrideProvider(PrismaService)
      .useValue(databaseFixture)
      .overrideProvider(GenerationRunner)
      .useValue({})
      .compile();
    app = module.createNestApplication();
    configureApplication(app);
    await app.init();
  });
  afterEach(async () => {
    await app?.close();
  });
  it("健康接口可用并回传合法追踪编号", async () => {
    const result = await request(app.getHttpServer())
      .get("/health")
      .set("x-trace-id", "regression-001")
      .expect(200);
    expect(result.body.status).toBe("ok");
    expect(result.headers["x-trace-id"]).toBe("regression-001");
    expect(result.headers["x-content-type-options"]).toBe("nosniff");
  });
  it("内部错误只返回中文通用信息，正文和响应头追踪一致", async () => {
    const result = await request(app.getHttpServer())
      .get("/api/regression/error")
      .expect(500);
    expect(result.body.message).toBe("服务器内部错误，请稍后重试");
    expect(JSON.stringify(result.body)).not.toContain("do-not-expose");
    expect(result.body.trace_id).toBe(result.headers["x-trace-id"]);
  });
  it("拒绝非法追踪编号，404 返回中文错误", async () => {
    const result = await request(app.getHttpServer())
      .get("/api/absent?token=private")
      .set("x-trace-id", "invalid trace")
      .expect(404);
    expect(result.headers["x-trace-id"]).not.toBe("invalid trace");
    expect(result.body.message).toBe("请求的资源不存在");
  });
  it("保留明确的业务错误码和中文提示", async () => {
    const result = await request(app.getHttpServer())
      .get("/api/regression/bad")
      .expect(400);
    expect(result.body.code).toBe("BUSINESS_ERROR");
    expect(result.body.message).toBe("业务输入有误");
  });
  it("真实管道拒绝字段类型错误和额外字段", async () => {
    for (const body of [{ name: 12 }, { name: "测试", extra: "forbidden" }]) {
      const result = await request(app.getHttpServer())
        .post("/api/regression/validate")
        .send(body)
        .expect(400);
      expect(result.body.code).toBe("VALIDATION_ERROR");
    }
    await request(app.getHttpServer())
      .post("/api/regression/validate")
      .send({ name: "测试" })
      .expect(201);
  });
  it("不合法 JSON 返回中文 400，并携带可追踪编号", async () => {
    const result = await request(app.getHttpServer())
      .post("/api/regression/validate")
      .set("Content-Type", "application/json")
      .send("{invalid")
      .expect(400);
    expect(result.body.message).toBe("请求参数不符合要求");
    expect(result.body.trace_id).toBe(result.headers["x-trace-id"]);
  });
  it("数据库就绪探测失败时返回 503，不泄露底层信息", async () => {
    const spy = vi
      .spyOn(databaseFixture, "$queryRaw")
      .mockRejectedValueOnce(new Error("password=private-database-value"));
    try {
      const result = await request(app.getHttpServer())
        .get("/health/ready")
        .expect(503);
      expect(result.body.code).toBe("SERVICE_UNAVAILABLE");
      expect(result.body.message).toBe("服务暂不可用，请稍后重试");
      expect(JSON.stringify(result.body)).not.toContain(
        "private-database-value",
      );
    } finally {
      spy.mockRestore();
    }
  });
});
