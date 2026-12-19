import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");

const sourcePath = path.join(repoRoot, "schema/protocol-v1.schema.json");
const pyTargetPath = path.join(repoRoot, "python/src/tidaltolabs/agent_protocol/_schema.json");
const tsTargetPath = path.join(repoRoot, "ts/src/_schema.generated.ts");

const checkOnly = process.argv.includes("--check");

/**
 * 格式化并生成浏览器兼容的 TypeScript Schema 常量模块文本。
 *
 * @param {string} rawSchemaJson - 源 JSON Schema 文本
 * @returns {string} 生成的 TypeScript 模块源码
 */
function buildTsSchemaModule(rawSchemaJson) {
  const parsed = JSON.parse(rawSchemaJson);
  const formatted = JSON.stringify(parsed, null, 2);
  return [
    "// 本文件由 scripts/sync-schema.mjs 从 schema/protocol-v1.schema.json 自动生成，严禁手工修改。",
    `export const PROTOCOL_SCHEMA = ${formatted} as const;`,
    ""
  ].join("\n");
}

/**
 * 找出两段文本首个存在差异的行号，便于快速定位漂移。
 *
 * @param {string} expected - 期望内容
 * @param {string} actual - 实际内容
 * @returns {string} 简短差异说明
 */
function describeFirstDiff(expected, actual) {
  const expLines = expected.split("\n");
  const actLines = actual.split("\n");
  const maxLen = Math.max(expLines.length, actLines.length);
  for (let i = 0; i < maxLen; i += 1) {
    if (expLines[i] !== actLines[i]) {
      return `第 ${i + 1} 行不一致\n  期望: ${expLines[i] ?? "<EOF>"}\n  实际: ${actLines[i] ?? "<EOF>"}`;
    }
  }
  return "内容完全一致";
}

const rawSource = readFileSync(sourcePath, "utf8");
// 先校验源 JSON 语法合法并统一尾随单个换行
const canonicalJson = `${JSON.stringify(JSON.parse(rawSource), null, 2)}\n`;
const expectedTs = buildTsSchemaModule(canonicalJson);

if (checkOnly) {
  const diffs = [];
  if (!existsSync(pyTargetPath)) {
    diffs.push(`缺失 Python Schema 投影文件: ${pyTargetPath}`);
  } else {
    const actualPy = readFileSync(pyTargetPath, "utf8");
    if (actualPy !== canonicalJson) {
      diffs.push(`Python Schema 投影漂移 (${pyTargetPath}): ${describeFirstDiff(canonicalJson, actualPy)}`);
    }
  }
  if (!existsSync(tsTargetPath)) {
    diffs.push(`缺失 TypeScript Schema 投影文件: ${tsTargetPath}`);
  } else {
    const actualTs = readFileSync(tsTargetPath, "utf8");
    if (actualTs !== expectedTs) {
      diffs.push(`TypeScript Schema 投影漂移 (${tsTargetPath}): ${describeFirstDiff(expectedTs, actualTs)}`);
    }
  }
  if (diffs.length > 0) {
    console.error("Schema 投影校验失败，请运行 `node scripts/sync-schema.mjs` 同步：");
    for (const item of diffs) {
      console.error(`- ${item}`);
    }
    process.exit(1);
  }
  console.log("Schema 投影校验通过：Python 与 TypeScript 投影均与单一事实源一致。");
  process.exit(0);
}

mkdirSync(path.dirname(pyTargetPath), { recursive: true });
mkdirSync(path.dirname(tsTargetPath), { recursive: true });
writeFileSync(pyTargetPath, canonicalJson, "utf8");
writeFileSync(tsTargetPath, expectedTs, "utf8");
console.log("已同步 Schema 投影文件：");
console.log(`- ${pyTargetPath}`);
console.log(`- ${tsTargetPath}`);
