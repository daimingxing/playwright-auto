# Domain Docs

本仓库是单一领域上下文。工程技能探索代码时按以下方式读取领域文档。

## 探索前先读这些

- 仓库根目录的 **`GLOSSARY.md`**
- **`docs/adr/`**：读取与当前工作相关的 ADR

这些文件不存在时静默继续，不要提示缺失，也不要提前建议创建。`/domain-modeling`（经 `/grill-with-docs` 和 `/improve-codebase-architecture` 进入）会在术语或决策真正落地时再懒创建。

## 文件结构

```text
/
├── GLOSSARY.md
├── docs/adr/
│   ├── 0001-example-decision.md
│   └── 0002-example-decision.md
└── ...
```

## 使用 glossary 中的词汇

Issue 标题、设计提议、假设、测试名称等输出中的领域概念，使用 `GLOSSARY.md` 中的术语，不要改用 glossary 明确避免的同义词。

概念还不在 glossary 里时：要么是项目不用的说法（重新考虑），要么是真实缺口（记给 `/domain-modeling`）。

## 标出与 ADR 的冲突

输出与现有 ADR 冲突时，明确指出，不要静默覆盖：

> _与 ADR-0007 冲突，但值得重开，因为…_
