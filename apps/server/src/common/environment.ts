import Joi from 'joi';

const duration = Joi.string().pattern(/^[1-9]\d*(s|m|h|d)$/);
const schema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().integer().min(1).max(65535).default(11177),
  APP_NAME: Joi.string().default('auto-praise'),
  APP_BASE_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .default('http://localhost:11177'),
  PUBLIC_RATE_LIMIT_PER_MINUTE: Joi.number()
    .integer()
    .min(1)
    .max(6000)
    .default(60),
  API_PREFIX: Joi.string()
    .pattern(/^\/?[a-zA-Z0-9/_-]+$/)
    .default('/api'),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgresql', 'postgres'] })
    .required(),
  REDIS_HOST: Joi.string().default('localhost'),
  REDIS_PORT: Joi.number().integer().min(1).max(65535).default(6379),
  REDIS_DB: Joi.number().integer().min(0).default(0),
  JWT_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TTL: duration.default('15m'),
  JWT_REFRESH_TTL: duration.default('7d'),
  AUTH_LOGIN_LIMIT: Joi.number().integer().min(1).max(1000).default(10),
  AUTH_IP_LIMIT: Joi.number().integer().min(1).max(10000).default(60),
  AI_PROVIDER: Joi.string().valid('agnes').default('agnes'),
  AI_BASE_URL: Joi.string()
    .uri({ scheme: ['https', 'http'] })
    .default('https://apihub.agnes-ai.com/v1'),
  AI_API_KEY: Joi.string().allow('').default(''),
  AI_MODEL: Joi.string()
    .valid('agnes-3.0-flash', 'agnes-2.5-flash')
    .default('agnes-3.0-flash'),
  AI_TIMEOUT_MS: Joi.number().integer().min(1000).max(120000).default(30000),
  AI_WAIT_TIMEOUT_MS: Joi.number()
    .integer()
    .min(1000)
    .max(120000)
    .default(30000),
  AI_CONCURRENCY: Joi.number().integer().min(1).max(20).default(3),
  AI_QUEUE_LIMIT: Joi.number().integer().min(0).max(200).default(20),
  AI_REQUESTS_PER_MINUTE: Joi.number().integer().min(1).max(1000).default(15),
  AI_RATE_LIMIT_PER_MERCHANT_PER_DAY: Joi.number()
    .integer()
    .min(1)
    .max(100000)
    .default(50),
  LOG_LEVEL: Joi.string()
    .valid('error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly')
    .default('info'),
  CORS_ORIGINS: Joi.string().allow('').default(''),
  TRUST_PROXY: Joi.string().default('1'),
}).unknown(true);

export function validateEnvironment(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const { value, error } = schema.validate(input, { abortEarly: false });
  if (error) {
    // Joi 原始错误可能包含配置值，只报告失败的字段名。
    const fields = [
      ...new Set(error.details.map((detail) => detail.path.join('.'))),
    ];
    throw new Error(`配置校验失败：${fields.join('、')}`);
  }
  if (
    value.NODE_ENV === 'production' &&
    /change-me|test-only|example/i.test(value.JWT_SECRET)
  ) {
    throw new Error('配置校验失败：JWT_SECRET 不得使用示例密钥');
  }
  const base = new URL(value.APP_BASE_URL);
  const ai = new URL(value.AI_BASE_URL);
  const official =
    ai.hostname === 'apihub.agnes-ai.com' &&
    ai.protocol === 'https:' &&
    ai.pathname.replace(/\/+$/, '') === '/v1';
  const simulator =
    value.NODE_ENV === 'test' &&
    ['127.0.0.1', 'localhost'].includes(ai.hostname) &&
    ai.protocol === 'http:' &&
    ai.pathname === '/v1';
  if (
    ai.username ||
    ai.password ||
    ai.search ||
    ai.hash ||
    (!official && !simulator)
  ) {
    throw new Error(
      '配置校验失败：AI_BASE_URL 必须为Agnes官方接口，测试仅允许本机协议模拟器',
    );
  }
  if (
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== '/' ||
    (value.NODE_ENV === 'production' && base.protocol !== 'https:')
  ) {
    throw new Error(
      '配置校验失败：APP_BASE_URL 必须为无凭据的站点地址，生产环境须使用 HTTPS',
    );
  }
  return value;
}
