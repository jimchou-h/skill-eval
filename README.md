# Skill Eval

[自动归档与回归基线](docs/commands.md#自动归档与回归基线)按技能和版本保留每次评测。使用 `node cli.cjs archive list <技能名>` 查看历史。生成的答卷默认仅保存在本地。

[快速开始](#第一次评分) · [命令参考](docs/commands.md) · [Agent DevKit](https://github.com/jimchou-h/agent-devkit) · [MIT](LICENSE)

改了一版 Skill，怎么知道它有没有变好？Skill Eval 用同一组任务比较两个版本，帮你找出**哪些题退步了、交付一次要多久、用了多少 Token**。

可以直接用已有答卷离线评分，也可以接入模型采集新答卷。先跑下面的示例，无需模型账号。

## 在新会话评测 UW

安装[当前入口](skills/skill-eval/SKILL.md)后，直接说“评测一下 UW”。先核对版本、题库和回归基线，再确认题数、模型及外发范围。仅查看方案不调用评测模型。

[UW V6.9.2](suites/uw/regression/README.md) 收录 110 道题，当前固定样本为 15 题，13 题通过、2 题部分通过。离线查看方案可运行 `node cli.cjs --stdout propose "<UW 目录>"`。

## 离线复盘真实开发

用 `node cli.cjs --stdout p3 behavior --recent` 选择 Codex 主线程，再用 `node cli.cjs p3 behavior <主线程ID> --to <交付时间ISO>` 查看各角色用量、短等待、重复调用和续办成本。只读已有日志，不消耗模型额度。详见[范围与统计口径](docs/commands.md#离线分析-codex-长任务)。

## 第一次评分

准备 Node.js 24 或更高版本。在仓库根目录执行以下命令。

```sh
npm ci --ignore-scripts
node cli.cjs eval examples/labels/cases.json examples/labels/a.json
node cli.cjs eval examples/labels/cases.json examples/labels/b.json
```

[示例题库](examples/labels/cases.json) 有两条工单。修复登录页错位应归类为 `bug`，新增导出入口应归类为 `feature`。

| 答卷 | 得分 | 怎么看结果 |
| --- | --- | --- |
| [A](examples/labels/a.json) | 1/2 | 新增导出入口一题答错，退出码 1 符合预期 |
| [B](examples/labels/b.json) | 2/2 | 两题都答对，退出码 0 |

每次评分的第一行输出是结果目录。打开 `assertions.json` 查哪道题没通过，打开 `result.json` 看总分。只想拿到 JSON 时，在子命令前加 `--stdout`，例如 `node cli.cjs --stdout eval examples/labels/cases.json examples/labels/b.json`。

## 评测自己的 Skill

1. **检查文件。** 把示例目录换成你的 Skill 目录，检查 `SKILL.md` 的声明和文档链接。
2. **准备题目。** 复制示例题库，每题写上 `id`、`prompt` 和自动评分条件 `checks`。导出的 `prompts.json` 会隐藏评分条件。
3. **收集回答。** 让加载了目标 Skill 的独立会话回答题目。按示例答卷的格式保存每题的 `id` 和 `answer`，再运行评分。

```sh
node cli.cjs check examples/labels/skill
node cli.cjs prompts examples/labels/cases.json
node cli.cjs eval examples/labels/cases.json examples/labels/b.json
```

自动断言适合检查明确的输出要求。判断方案是否合理，可以用[匿名双评](docs/commands.md#接入另一个-skill)。判断开发任务是否真的完成，可以用[多角色开发对照](integrations/codebuddy/README.md#多角色开发对照)，检查实际改动和外部测试结果。

## 比较两个版本

试着回放开发流程 Skill `unified-dev-workflow`（UW）的一次历史评测。这里复用仓库内的记录，不请求模型。

```sh
node cli.cjs compare uw V6.2.1 V6.2.2
```

这组对比预期返回 **1**。现行规则 P2 阻止升级，试算规则 P3 建议人工复核。先读 `report.md` 看整体差异，再查 `decisions.csv` 的逐题理由和 `gate.json` 的判定依据。[查看支持的版本组合](docs/commands.md#一键版本对比)。

**为什么要同时看质量和成本？** 在 [Skill Eval 自身的评测](suites/skill-eval/baselines/README.md)中，10 个任务各跑 3 次。从 v1 到 v2，完整交付次数从 27/30 提升到 30/30，每次完整交付的 Token 从 144,594 降到 133,733，但总 Token 增加了约 3%，P90 耗时也上升了。这组结果只代表该次自评。

| 指标 | v1 | v2 |
| --- | ---: | ---: |
| 三轮都通过的任务 | 7/10 | 10/10 |
| 耗时中位数 | 87.9 秒 | 87.7 秒 |
| P90 耗时 | 119.8 秒 | 156.0 秒 |

## 接入模型或开发工具

| 目标 | 从这里开始 |
| --- | --- |
| 采集新答卷、做盲评 | [Promptfoo + Codex SDK](integrations/promptfoo/README.md) |
| 用 CodeBuddy CLI 比较有无 Skill 的开发结果 | [CodeBuddy 配置与示例](integrations/codebuddy/README.md) |
| 复测评测工具本身 | [10 道任务的三轮评测](suites/skill-eval/README.md) |
| 评测 Web 应用迁移 | [通用版 18 道场景题与门禁回归验证](suites/web-code-move-gated/README.md) |
| 评测架构审查与技术债管理 | [12 道三模式回归题](suites/project-architecture/README.md) · [18 道历史场景与四轮基线](suites/project-architecture/baselines/README.md) |
| 理解成本与质量门槛 | [交付成本](docs/p3.md) · [错误分级](docs/evaluation-principles.md) |

现场采集会消耗模型额度。运行目录 `runs/` 可能包含私有题面和回答，分享前请检查内容。

### 在 Codex 里用自然语言发起评测

本仓库维护[日常入口](skills/skill-eval/SKILL.md)。运行 `node scripts/install-skill.cjs --current` 可单独安装，也可通过 `agent-devkit` 统一安装。把两个仓库放在同一父目录，在本仓库先装好依赖，再到 DevKit 执行 `npm run doctor` 和 `npm run install:skills`。分开放置时，先在评测仓库根目录用 PowerShell 执行 `$env:SKILL_EVAL_HOME = (Get-Location).Path`，再从同一终端切换目录。

在新会话试试这句话。

```text
$skill-eval 回放 UW V6.2.1 和 V6.2.2 的对比，告诉我哪些任务退步了，是否值得升级。
```

<details>
<summary>只使用本仓库，或复现旧版入口</summary>

运行 `node scripts/install-skill.cjs` 安装[冻结的 v2 入口](suites/skill-eval/baselines/v2.md)。它绑定当前仓库，默认安装到 `~/.codex/skills/skill-eval`，支持 `CODEX_HOME`。已有不同内容时会停止。两种安装方式选一个即可。

旧版可用 `node scripts/switch-skill.cjs status` 查询，使用参数 `v1` 回退或 `v2` 恢复。切换器会拒绝覆盖日常入口或本地改动。更新后请新开会话。

</details>

## 开发与排错

运行 `npm test` 执行离线回归。退出码 0 表示通过，1 表示评测完成但有失分、待复核或阻断项，2 表示输入或执行错误。写盘模式出错时查看 `error.json`。

[命令参考](docs/commands.md) · [UW 历史快照](suites/uw/README.md) · [评测原则](docs/evaluation-principles.md)
