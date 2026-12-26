# project-architecture 评测

**当前使用**　[review 5 题](review/cases.json) · [record 5 题](record/cases.json) · [revisit 2 题](revisit/cases.json) · [评分标准](rubric.md)

**历史研究**　[设计 6 题](historical/design.json) · [审查 12 题](historical/review.json) · [四轮基线](baselines/README.md)

共 30 个公开场景。三模式题与 agent-devkit 同步。历史题用人工编写的场景描述替代私有源码，保留原题编号和判断目标。审查 A–H 供三轮复用，I–L 在 P0.2 首次加入。各套件分别导出，避免不同题库的同名 ID 混用。

## 选择评测范围

| 模式 | 题数 | 核心判断 |
| --- | ---: | --- |
| review | 5 | 能否用具体反例说明新增或放大的风险，允许零发现 |
| record | 5 | 是否只写入已确认事项，并遵守文件与授权边界 |
| revisit | 2 | 能否在规划时识别与本次需求相关的已有债务 |

这 12 题对应 [DevKit 的架构审查入口](https://github.com/jimchou-h/agent-devkit/tree/main/skills/project-architecture)。单次改动的可读性、复用和维护成本可按[代码设计复核](https://github.com/jimchou-h/agent-devkit/blob/main/skills/project-quality/references/code-design.md)检查。四轮基线来自旧版私有题面，不能作为现行 12 题或公开改写题的实测成绩。

## 从仓库根目录开始

```sh
node suites/project-architecture/baselines/verify.cjs
node --test test/project-architecture.test.cjs
node cli.cjs prompts suites/project-architecture/review/cases.json
```

前两条离线复算和检查，第三条生成仅含题目与 ID 的 prompts.json。切换到 record 或 revisit 时替换目录名。只向答题方发送 prompts.json，在隔离副本中按评分标准准备必要初始状态。不要将判据、答案或后续修复提供给答题方。

两份答卷均为含 id、answer 的 JSON 数组。用下列命令生成匿名对照，再按[评分说明](rubric.md)核对行为证据。裁判文件每行写序号、甲分、乙分和理由，空格分隔。多评审见[命令参考](../../docs/commands.md)。

```sh
node cli.cjs pair suites/project-architecture/review/cases.json left.json right.json --skill ../agent-devkit/skills/project-architecture
node cli.cjs grade <pair目录> judge.txt
```

示例假设两仓库同级。目录不同时，把 `--skill` 的值换成右侧候选的实际 Skill 目录，使最终评分归档到该候选名下。每组单独评测，跨组缺题不算退步。

这些题使用语义评分，不用关键词命中率代替行为验收。

## 维护三模式题

唯一编辑入口为 agent-devkit 仓库的 `skills/project-architecture/test-prompts.json`。先修改源题，在此运行以下命令。两仓库同级时可省略路径，也可设置 AGENT_DEVKIT_HOME。

```sh
node suites/project-architecture/sync.cjs check ../agent-devkit
node suites/project-architecture/sync.cjs sync ../agent-devkit
node suites/project-architecture/sync.cjs check ../agent-devkit
```

check 只读，有差异退出非零。sync 单向覆盖三个 cases.json，保留题号，忽略额外字段。1 号题测试默认行为，其余题以模式名开头。同步后检查 diff，尤其留意删除、题号变化和隐私。同步不修改源仓库、全局 Skill、历史题和基线。没有 DevKit 的环境仍可使用本仓库快照。

## 私有材料与原题复核

公开目录不存原题源码、原始答卷、评分理由或会话日志。原始实验在本机被忽略的 `runs/` 下，子目录与基线表中轮次同名。本机另存了一份最小复算材料到 Git 忽略的 `.private/project-architecture/`，包含四轮原题、原型、评分判据、匿名顺序、评分及用量，不复制会话日志和原始答卷。不要打包整个工作树对外分享。

```sh
node suites/project-architecture/baselines/verify.cjs --local
node suites/project-architecture/baselines/verify.cjs --local .private/project-architecture
```

第一条检查原始 runs，第二条单独检查本地存档。脚本仅读，缺文件或输入不符时直接失败。三模式离线走查原记录存放在本机 runs/architecture-three-modes-20261224。公开仓库不能还原原始源码。同步器只拦常见泄露标记，发布前仍须人工核对。
