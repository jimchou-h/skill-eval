## ADDED Requirements
### Requirement: 新旧断言
系统 SHALL 默认应用五题 P1 规则，允许复用 P0。
#### Scenario: 对照
- **WHEN** 选择任一版本
- **THEN** 仅五题文本断言可变，保留原题及加载要求，正反例可回归
### Requirement: 配对复测
系统 SHALL 在独立轮次的相同回答上复算两个版本，分别报告准确性和稳定性。
#### Scenario: 有效评测
- **WHEN** 多轮答卷、语义分与加载证据齐全
- **THEN** 输出双版本逐题、逐轮、总体指标与跨轮一致率
#### Scenario: 无效输入
- **WHEN** 重复轮次、缺评、答卷变化或错题
- **THEN** 拒绝统计
