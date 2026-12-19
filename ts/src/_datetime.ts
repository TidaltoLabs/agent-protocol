import { PROTOCOL_SCHEMA } from "./_schema.generated.js";
import { ProtocolValidationError } from "./errors.js";

const ISO_DATETIME_RE = new RegExp(PROTOCOL_SCHEMA["x-isoDateTimePattern"]);

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) {
    return 30;
  }
  return 31;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * 按单一事实源正则执行纯数学公历/闰年校验，并将 ISO-8601 时间字符串规范化为与 Python
 * `datetime.isoformat()` 去微秒尾零且 `+00:00`/`-00:00` 输出 `Z` 字节级等价的形式。
 *
 * @param raw - 待校验的原始输入
 * @param context - 字段上下文路径（用于报错定位）
 * @returns 规范化后的 ISO-8601 字符串
 */
export function normalizeIsoDateTime(raw: unknown, context: string): string {
  if (typeof raw !== "string") {
    throw new ProtocolValidationError(
      "INVALID_JSON_PAYLOAD",
      `${context} 必须为 ISO-8601 日期时间字符串，收到: ${typeof raw}`
    );
  }
  if (raw.includes("\n") || raw.includes("\r")) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 禁止包含换行符: ${raw}`);
  }
  const match = ISO_DATETIME_RE.exec(raw);
  if (!match) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 必须为合法 ISO-8601 时间字符串: ${raw}`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9999) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 年份超出 0001~9999 范围: ${raw}`);
  }
  if (month < 1 || month > 12) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 月份超出 1~12 范围: ${raw}`);
  }
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 日期在真实公历中不存在: ${raw}`);
  }

  const datePart = `${match[1]}-${match[2]}-${match[3]}`;
  const hourStr = match[4];
  const minuteStr = match[5];
  if (hourStr === undefined || minuteStr === undefined) {
    return `${datePart}T00:00:00`;
  }

  const hour = Number(hourStr);
  const minute = Number(minuteStr);
  const second = match[6] !== undefined ? Number(match[6]) : 0;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 时分秒超出合法范围: ${raw}`);
  }

  let fracPart = "";
  const rawFrac = match[7];
  if (rawFrac !== undefined) {
    // 对齐 Python Pydantic v2：超过 6 位小数直接截断至微秒精度，再去除尾随零
    const micro = rawFrac.padEnd(6, "0").slice(0, 6).replace(/0+$/, "");
    if (micro.length > 0) {
      fracPart = `.${micro}`;
    }
  }

  let tzPart = "";
  const tzSign = match[8];
  const tzHourStr = match[9];
  const tzMinStr = match[10];
  if (tzSign !== undefined && tzHourStr !== undefined && tzMinStr !== undefined) {
    const tzHour = Number(tzHourStr);
    const tzMin = Number(tzMinStr);
    if (tzHour < 0 || tzHour > 23 || tzMin < 0 || tzMin > 59) {
      throw new ProtocolValidationError("INVALID_JSON_PAYLOAD", `${context} 时区偏移超出合法范围: ${raw}`);
    }
    tzPart = tzHour === 0 && tzMin === 0 ? "Z" : `${tzSign}${pad2(tzHour)}:${pad2(tzMin)}`;
  } else if (raw.endsWith("Z")) {
    tzPart = "Z";
  }

  return `${datePart}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}${fracPart}${tzPart}`;
}
