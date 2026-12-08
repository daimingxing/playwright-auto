# Issue tracker: Local Markdown

本仓库的任务与规格以 markdown 文件形式放在 `.scratch/`。

## 约定

- 一个功能一个目录：`.scratch/<feature-slug>/`
- 规格文件是 `.scratch/<feature-slug>/spec.md`
- 实现任务按票拆文件：`.scratch/<feature-slug>/issues/<NN>-<slug>.md`，从 `01` 编号；不要合成一个 tickets 文件
- triage 状态写在每个 issue 文件顶部附近的 `Status:` 行（角色字符串见 `triage-labels.md`）
- 评论和讨论追加在文件末尾的 `## Comments` 标题下

## 当技能说「发布到 issue tracker」

在 `.scratch/<feature-slug>/` 下新建文件（目录不存在则创建）。

## 当技能说「读取相关 ticket」

读取所给路径上的文件。用户通常会直接给出路径或编号。

## Wayfinding 操作

供 `/wayfinder` 使用。**map** 是一份文件，每张 **child** ticket 各一份文件。

- **Map**：`.scratch/<effort>/map.md`（Notes / Decisions-so-far / Fog 正文）。
- **Child ticket**：`.scratch/<effort>/issues/NN-<slug>.md`，从 `01` 编号，问题写在正文。`Type:` 记录类型（`research` / `prototype` / `grilling` / `task`）；`Status:` 记录 `claimed` / `resolved`。
- **Blocking**：文件顶部附近的 `Blocked by: NN, NN`。所列文件都为 `resolved` 后，该票才算 unblock。
- **Frontier**：扫描 `.scratch/<effort>/issues/`，取仍开放、未阻塞、未认领的文件；编号最小的优先。
- **Claim**：开工前先把 `Status:` 设为 `claimed` 并保存。
- **Resolve**：在 `## Answer` 下追加答案，把 `Status:` 设为 `resolved`，再把上下文指针（摘要 + 链接）追加到 `map.md` 的 Decisions-so-far。
