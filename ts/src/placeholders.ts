const CHART_PLACEHOLDER_RE = /\[\[chart:([A-Za-z0-9_-]+)\]\]/g;
const ARTIFACT_PLACEHOLDER_RE = /\[\[artifact:([A-Za-z0-9_-]+):([A-Za-z0-9_.-]+)(?:\|[^\]\r\n]*)?\]\]/g;

export interface ArtifactPlaceholder {
  artifactType: string;
  artifactId: string;
}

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

/**
 * 按出现顺序提取正文中的 `[[artifact:<type>:<id>]]` 自定义交付物锚点列表。
 *
 * @param text - Markdown 正文
 * @returns 交付物锚点对象列表
 */
export function extractArtifactPlaceholders(text: string): ArtifactPlaceholder[] {
  if (!text) return [];
  const items: ArtifactPlaceholder[] = [];
  for (const m of text.matchAll(ARTIFACT_PLACEHOLDER_RE)) {
    if (m[1] && m[2]) {
      items.push({ artifactType: m[1], artifactId: m[2] });
    }
  }
  return items;
}

/**
 * 移除正文中未对应有效已发射交付物（支持 `<type>:<id>` 或 `<id>`）的悬空 `[[artifact:...]]` 锚点。
 *
 * @param text - 原始 Markdown 正文
 * @param validArtifacts - 有效交付物 ID 或 `type:id` 集合
 * @returns 清理后的正文
 */
export function stripDanglingArtifactPlaceholders(text: string, validArtifacts: Iterable<string>): string {
  if (!text) return "";
  const validSet = new Set(validArtifacts);
  const cleaned = text
    .replace(ARTIFACT_PLACEHOLDER_RE, (full, artifactType: string, artifactId: string) =>
      validSet.has(`${artifactType}:${artifactId}`) || validSet.has(artifactId) ? full : ""
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned;
}
