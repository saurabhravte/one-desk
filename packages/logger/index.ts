import winston from "winston";
import type Transport from "winston-transport";
import { env } from "./env";
import { redact, redactString } from "./redact";

export type LoggerLevel = "error" | "warn" | "info" | "debug";

const DEFAULT_LEVEL: Record<typeof env.NODE_ENV, LoggerLevel> = {
  development: "debug",
  test: "error",
  production: "info",
};

/** Runs first on every log line: redacts the message and all metadata. */
const redactFormat = winston.format((info) => {
  const clean = redact(info);
  if (typeof clean.message === "string") clean.message = redactString(clean.message);
  return clean;
});

export type LoggerOptions = {
  level?: LoggerLevel;
  /** JSON lines (production) or colourised text (development). */
  json?: boolean;
  /** Override transports (tests capture output). */
  transports?: Transport[];
};

export function buildLogger(options: LoggerOptions = {}): winston.Logger {
  const json = options.json ?? env.NODE_ENV !== "development";
  const format = json
    ? winston.format.combine(redactFormat(), winston.format.timestamp(), winston.format.json())
    : winston.format.combine(
        redactFormat(),
        winston.format.colorize(),
        winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
        winston.format.printf(({ timestamp, level, message, ...meta }) => {
          const metaString = Object.keys(meta).length ? `\n${JSON.stringify(meta, null, 2)}` : "";
          return `${String(timestamp)} [${level}]: ${String(message)}${metaString}`;
        }),
      );

  return winston.createLogger({
    level: options.level ?? env.LOGGER_LEVEL ?? DEFAULT_LEVEL[env.NODE_ENV],
    format,
    transports: options.transports ?? [new winston.transports.Console()],
  });
}

export const logger = buildLogger();

export { redact, redactString, REDACTED } from "./redact";
