## ADDED Requirements
### Requirement: 候选比较
系统 SHALL 校验独立候选与 V6.1，按原门禁合并同题盲评和实作证据。
#### Scenario: 新旧同题
- **WHEN** 比较 V6.1 和 V6.2
- **THEN** 84 题及实作按版本配对，分别报告重测、入口、文档和现场 token
#### Scenario: 候选变化
- **WHEN** 评测后文档发生变化
- **THEN** 拒绝沿用旧报告
