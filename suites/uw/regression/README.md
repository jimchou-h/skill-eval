# UW 版本题库与回归基线

当前基线为 **V6.9.2**。[全量题库](V6.9.2/test-prompts.json)有 110 道题。[实际抽样](V6.9.2/cases.json)固定了 15 道题及当时的背景、指令和预期。[逐题复核](V6.9.2/review.json)含回答、判据说明、用量和耗时。105–110 全部通过，85 的验收会话复用、91 的回归用例为部分通过。其余 95 题没有本版实测成绩。

## 版本索引

[清单](index.json)记录源目录、题数、成绩和各文件 SHA-256。每个版本保存原始 test-prompts.json 字节。历史来源路径只用于溯源，离线核验不依赖 runs、全局技能目录或模型服务。

| 版本 | 题数 | 抽测主题 | 通过 / 部分 / 失败 | 证据 |
|---|---:|---|---|---|
| [V6.9.2](V6.9.2/test-prompts.json) | 110 | 工程兼容 | 13 / 2 / 0 | [题面](V6.9.2/cases.json) · [复核](V6.9.2/review.json) |
| [V6.9.1](V6.9.1/test-prompts.json) | 104 | 续接与异常恢复 | 14 / 1 / 0 | [题面](V6.9.1/cases.json) · [复核](V6.9.1/review.json) |
| [V6.9](V6.9/test-prompts.json) | 100 | 预算与交接 | 11 / 2 / 2 | [题面](V6.9/cases.json) · [复核](V6.9/review.json) |
| [V6.8](V6.8/test-prompts.json) | 94 | 未找到同类答卷 | — | 仅题库 |
| [V6.7](V6.7/test-prompts.json) | 88 | 主会话职责 | 14 / 1 / 0 | [题面](V6.7/cases.json) · [复核](V6.7/review.json) |
| [V6.6](V6.6/test-prompts.json) | 80 | 低额度派工 | 15 / 0 / 0 | [题面](V6.6/cases.json) · [复核](V6.6/review.json) |
| [V6.5](V6.5/test-prompts.json) | 70 | 修订版 | 见下表 | [复评](V6.5/V6.5.paired.json) |
| [V6.4](V6.4/test-prompts.json) | 70 | 开放题及专项单选 | 见下表 | [对照](V6.4/V6.4.paired.json) |
| [V6.3](V6.3/test-prompts.json) | 66 | 开放题及专项单选 | 见下表 | [对照](V6.4/V6.4.paired.json) |

每批 15 题为一次真实模型情境作答，由原评测会话按 expected 逐题复核。pass、partial、fail 对应完整、部分、冲突。不同抽样的通过率不能直接说明版本优劣。V6.9.2 首批超时后恢复 11 份并补采 4 份，用量仅含完成答卷。没有把未运行的项目操作计为实测。公开样本仅用于回归。

### 早期配对评测

下表按各轮原判据分别统计 66 道开放题。括号内为独立计分的 12 道专项单选正确数。配对文件保留两侧题面、逐题评分和单选作答，开放题分值为 2、1、0。V6.5 草案与修订版分开记录。此前的冻结回放见[上级说明](../README.md)。

| 轮次 | 左侧完整 / 部分 / 冲突 | 右侧完整 / 部分 / 冲突 |
|---|---|---|
| [V6.3 到 V6.4](V6.4/V6.4.paired.json) | 59 / 7 / 0（9） | 55 / 10 / 1（12） |
| [V6.4 到 V6.5 草案](V6.5/V6.5-draft.paired.json) | 57 / 9 / 0（12） | 55 / 10 / 1（12） |
| [V6.4 到 V6.5 修订](V6.5/V6.5.paired.json) | 58 / 8 / 0（12） | 62 / 4 / 0（12） |

## 使用

在 skill-eval 根目录运行。下列命令只核验、生成计划或比较已有评分，不调用模型。

~~~powershell
$uw = 'suites/uw/regression'
node "$uw/check.cjs" verify
node "$uw/check.cjs" verify "$HOME/.agents/skills/unified-dev-workflow"
node cli.cjs pf plan "$uw/V6.9.2/test-prompts.json"
node cli.cjs pf plan "$uw/V6.9.2/cases.json"
node "$uw/check.cjs" compare V6.9.2 V6.9.1
~~~

compare 的第一个参数是待比较版本或包含 cases.json、review.json 的目录，第二个参数为参照版本或目录，省略时使用清单中的 baseline。只对相同题号、请求、背景和判据比较等级。changedCase、missing、extra 分别表示题目变化、缺测和新增，均不计升降。V6.9.1 和 V6.9.2 的样本仅 85 同号，指令有变，不能直接对比。

## 下次升级

通过 skill-eval 的评测入口自动归档新题库与成绩。用 `node cli.cjs archive list uw` 查看冻结版本和新记录。现场采集后如需语义复核，按[自动归档与回归基线](../../../docs/commands.md#自动归档与回归基线)追加评分。新历史保存在 history 下，默认仅本地保留。旧 index.json 和 check.cjs 继续用于冻结快照，后续切换基线使用 archive promote。
