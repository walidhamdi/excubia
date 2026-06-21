import { ConsoleLogger, LoggerService, LogLevel } from '@nestjs/common';

const LEVELS_BY_THRESHOLD: Record<string, LogLevel[]> = {
  error: ['error', 'fatal'],
  warn: ['error', 'fatal', 'warn'],
  log: ['error', 'fatal', 'warn', 'log'],
  debug: ['error', 'fatal', 'warn', 'log', 'debug'],
  verbose: ['error', 'fatal', 'warn', 'log', 'debug', 'verbose'],
};

export const buildAppLogger = (level: string): LoggerService => {
  const logger = new ConsoleLogger({ timestamp: true });
  logger.setLogLevels(LEVELS_BY_THRESHOLD[level] ?? LEVELS_BY_THRESHOLD.log);
  return logger;
};
