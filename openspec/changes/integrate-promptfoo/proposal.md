# Proposal
## Why

十题试验发现自动断言与语义复核只有五题一致。需要正式采集可追溯的回答，同时保留语义盲评独立性和旧基线。

## What Changes

- 通过 skill-eval 新增可选的 Promptfoo 与 Codex SDK 评测入口，支持从 UW 或普通用例生成配置、显式运行和离线导入。
- 给同题答卷独立盲评，在本地合并客观检查与语义结论，保留冲突和异常。
- 不改变 UW 规则、历史快照与现有离线命令。不涉及真实开发派工、发布与归档。

## Capabilities

### New Capabilities
- `skill-evaluation` — 题库转换、运行取证及分开评分后对照。

### Modified Capabilities

## Impact

CLI、评测模块、独立可选依赖、测试、文档。真实运行仅发送指定合成题面与允许的 Skill 上下文。
