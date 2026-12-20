import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");

const sourcePath = path.join(repoRoot, "schema/protocol-v1.schema.json");
const pyTargetPath = path.join(repoRoot, "python/src/tidaltolabs/agent_protocol/_schema.json");
const tsTargetPath = path.join(repoRoot, "ts/src/_schema.generated.ts");

const fixturesSourceDir = path.join(repoRoot, "fixtures/protocol-v1");
const pyFixturesDir = path.join(repoRoot, "python/src/tidaltolabs/agent_protocol/_fixtures");
const tsFixturesDir = path.join(repoRoot, "ts/fixtures");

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

/**
 * 读取并校验 `fixtures/protocol-v1/*.json` 源文件集合。
 *
 * @returns {Array<{name: string, content: string}>} 按文件名排序的夹具列表
 */
function loadSourceFixtures() {
  if (!existsSync(fixturesSourceDir)) {
    throw new Error(`缺失黄金夹具源目录: ${fixturesSourceDir}`);
  }
  const names = readdirSync(fixturesSourceDir)
    .filter((name) => name.endsWith(".json"))
    .sort();
  return names.map((name) => {
    const fullPath = path.join(fixturesSourceDir, name);
    const content = readFileSync(fullPath, "utf8");
    // 校验 JSON 语法合法，保留原文以与总仓夹具字节级一致
    JSON.parse(content);
    return { name, content };
  });
}

/**
 * 校验某个目标夹具目录与源夹具列表完全一致（缺失、内容漂移及多余文件）。
 *
 * @param {string} label - 目标标签
 * @param {string} targetDir - 目标目录路径
 * @param {Array<{name: string, content: string}>} fixtures - 源夹具列表
 * @param {string[]} diffs - 差异收集数组
 */
function checkFixturesDir(label, targetDir, fixtures, diffs) {
  if (!existsSync(targetDir)) {
    diffs.push(`缺失 ${label} 夹具目录: ${targetDir}`);
    return;
  }
  const expectedNames = new Set(fixtures.map((item) => item.name));
  for (const item of fixtures) {
    const targetFile = path.join(targetDir, item.name);
    if (!existsSync(targetFile)) {
      diffs.push(`缺失 ${label} 夹具文件: ${targetFile}`);
      continue;
    }
    const actual = readFileSync(targetFile, "utf8");
    if (actual !== item.content) {
      diffs.push(`${label} 夹具漂移 (${targetFile}): ${describeFirstDiff(item.content, actual)}`);
    }
  }
  const existingJsonFiles = readdirSync(targetDir).filter((name) => name.endsWith(".json")).sort();
  for (const name of existingJsonFiles) {
    if (!expectedNames.has(name)) {
      diffs.push(`${label} 夹具目录存在未在源目录登记的多余文件: ${path.join(targetDir, name)}`);
    }
  }
}

const rawSource = readFileSync(sourcePath, "utf8");
// 先校验源 JSON 语法合法并统一尾随单个换行
const canonicalJson = `${JSON.stringify(JSON.parse(rawSource), null, 2)}\n`;
const expectedTs = buildTsSchemaModule(canonicalJson);
const sourceFixtures = loadSourceFixtures();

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
  checkFixturesDir("Python", pyFixturesDir, sourceFixtures, diffs);
  checkFixturesDir("TypeScript", tsFixturesDir, sourceFixtures, diffs);
  if (diffs.length > 0) {
    console.error("Schema / Fixtures 投影校验失败，请运行 `node scripts/sync-schema.mjs` 同步：");
    for (const item of diffs) {
      console.error(`- ${item}`);
    }
    process.exit(1);
  }
  console.log(
    `Schema 与 ${sourceFixtures.length} 个 Golden Fixtures 校验通过：Python 与 TypeScript 投影均与单一事实源一致。`
  );
  process.exit(0);
}

mkdirSync(path.dirname(pyTargetPath), { recursive: true });
mkdirSync(path.dirname(tsTargetPath), { recursive: true });
writeFileSync(pyTargetPath, canonicalJson, "utf8");
writeFileSync(tsTargetPath, expectedTs, "utf8");

mkdirSync(pyFixturesDir, { recursive: true });
mkdirSync(tsFixturesDir, { recursive: true });
for (const item of sourceFixtures) {
  writeFileSync(path.join(pyFixturesDir, item.name), item.content, "utf8");
  writeFileSync(path.join(tsFixturesDir, item.name), item.content, "utf8");
}

console.log("已同步 Schema 与 Golden Fixtures 投影文件：");
console.log(`- ${pyTargetPath}`);
console.log(`- ${tsTargetPath}`);
for (const item of sourceFixtures) {
  console.log(`- ${path.join(pyFixturesDir, item.name)}`);
  console.log(`- ${path.join(tsFixturesDir, item.name)}`);
}
