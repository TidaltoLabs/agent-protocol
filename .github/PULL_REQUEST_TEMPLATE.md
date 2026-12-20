## 变更摘要

<!-- 简要说明本 PR 的改动目标与关联里程碑/议题 -->

## 强制门禁自检（PR Checklist）

- [ ] **`O6` 存量兼容开关成对约束**：凡是在 `agent-runtime-sqlalchemy` 新增 `allow_legacy_*` 等存量表兼容开关，已同步在 `agent-runtime.testing` 对应 `verify_*_contract` 提供配对选项并新增集成单测。
- [ ] **极简依赖与 PEP 420 红线**：零新增重型运行时依赖，`src/tidaltolabs/` 下无 `__init__.py`。
- [ ] **语种与方言 Profile 对齐**：新增默认文案或 SQL 方言参数支持 `LocaleProfile` / `SafeSqlProfile` / `PromptCatalog`，不破坏显式配置优先级。
- [ ] **向后兼容与文档同步**：遵守 `1.x` 向后兼容纪律，已更新 `CHANGELOG.md` 与对应契约单测。

## 验证证据

<!-- 粘贴测试/lint/类型检查命令与结果 -->
