// 仅供既有异常处理测试隔离基础设施；真实数据库业务另由 acceptance 脚本验收。
export const databaseFixture = { $queryRaw: async () => [{ value: 1 }] };
