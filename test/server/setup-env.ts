// 测试仅使用虚构连接与密钥，基础模块测试不连接数据库。
process.env.NODE_ENV = "test";
process.env.DATABASE_URL =
  "postgresql://fixture:fixture@127.0.0.1:5432/fixture";
process.env.JWT_SECRET = "test-only-secret-with-at-least-32-characters";
process.env.LOG_LEVEL = "error";

process.env.AI_PROVIDER = "agnes";
process.env.AI_MODEL = "agnes-3.0-flash";
process.env.AI_API_KEY = "";
process.env.AI_BASE_URL = "https://apihub.agnes-ai.com/v1";
