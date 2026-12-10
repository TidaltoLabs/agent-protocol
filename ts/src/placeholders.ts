const CHART_PLACEHOLDER_RE = /\[\[chart:([A-Za-z0-9_-]+)\]\]/g;

/**
 * 按出现顺序提取正文中的 `[[chart:<id>]]` 图表占位符标识列表。
 *
 * @param text - Markdown 正文
 * @returns 图表 ID 列表
 */
export function extractChartPlaceholders(text: string): string[] {
  if (!text) return [];
  const matches: string[] = [];
  for (const m of text.matchAll(CHART_PLACEHOLDER_RE)) {
    if (m[1]) {
      matches.push(m[1]);
    }
  }
  return matches;
}

/**
 * 清理正文中没有对应已发射图表载荷的悬空 `[[chart:<id>]]` 占位符。
 *
 * @param text - 原始 Markdown 正文
 * @param validChartIds - 已发射的有效图表 ID 集合
 * @returns 清理后的正文
 */
export function stripDanglingChartPlaceholders(text: string, validChartIds: Iterable<string>): string {
  if (!text) return "";
  const validSet = new Set(validChartIds);
  const cleaned = text
    .replace(CHART_PLACEHOLDER_RE, (full, id: string) => (validSet.has(id) ? full : ""))
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned;
}
