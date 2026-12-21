# CodeBuddy Code 现场采集

在 skill-eval 根目录执行，使用 Node.js 24 和已登录的 CodeBuddy Code 2.185.0。Windows 下已验证。安装依赖不消耗模型额度。

~~~powershell
npm ci --prefix integrations/codebuddy --omit=optional --ignore-scripts
node integrations/codebuddy/node_modules/@tencent-ai/codebuddy-code/bin/codebuddy --version
~~~

首次登录请在空测试目录用上面入口的绝对路径启动交互模式，按提示完成登录后退出。可设置 SKILL_EVAL_CODEBUDDY_HOME 指向另一个可信安装根目录，其中应有 node_modules/@tencent-ai/codebuddy-code。请移除额外的 API 密钥环境变量，使用现有账户。

## 选择一种运行方式

每题新建工作副本，串行调用一次 CLI。以下两条命令分别会使用两题和一题的额度。每个进程内可能有多轮模型调用。没有自动重试。

~~~powershell
node cli.cjs pf live uw-p11 17,23 suites/uw/candidates/V6.2.1-external --provider codebuddy --model hy4flash
node cli.cjs pf live examples/codebuddy/cases.json all suites/uw/candidates/V6.2.1-external --provider codebuddy --model hy4flash --project examples/codebuddy/project
~~~

- 默认只开放读取和技能调用。只复制 SKILL.md、可选 PROMPT.md 及 references 直属 Markdown。只发送题面和 fixture 文本。自动判据和 expected 留在评测器。技能命中按成功的原生 Skill 事件判定。
- 实作只接受可信的双文件样例。solution.cjs 是唯一可改文件，test.cjs 是固定验收脚本。执行前检查限制编辑路径及命令 node test.cjs，结束后比对文件并独立运行测试。测试代码对模型可见。模型执行的命令和本地文件副本不提供操作系统级隔离，请勿载入不可信文件、敏感数据或生产项目。
- `pf live` 禁用子 Agent 和外部 MCP。多角色实作用下面的 `pf team`，P2.1 的逐步文件快照仍在实验脚本内。
- 不传 --provider 时沿用 Codex SDK。CodeBuddy 使用原生事件流和同一份题库计划，支持 equals、contains、not-contains、regex、skill-used、not-skill-used。不会启动 Promptfoo 进程。pf study 和版本门禁仍限定原有计划。

## 看结果

首行是运行目录。退出码 0 表示自动检查通过，1 含失分或未测，2 表示执行或输入错误。失败时检查 error.json 和已完成题目的事件摘要。登录失败、没有最终结果、会话重复均按执行错误处理。

| 文件 | 用途 |
|---|---|
| execution.md / execution.json | 两种采集来源共用的报告和执行证据，含请求模型、可观测模型、命令、退出码和外部验证 |
| codebuddy-N.json | 每题保留筛选后的工具事件、模型返回、用量和文件哈希，不保留完整工具输出 |
| metrics.json / metrics.csv | 逐题判据与基础统计 |
| answers.json | 可复用的答卷 |
| result.json | 总计、阶段和证据哈希 |

自动通过率分母仅含可判定的题目。缺少断言时保留未测。只读题遇到工具错误或意外改写时不可通过。实作以最终外部测试和答案断言为准，中间工具错误保留在 evidenceFailures。外部测试通过不代表所有步骤都合规。重复命令按题内命令字符串完全相同计数。CodeBuddy 耗时统计从进程启动至结果返回，实作包含最终复验，engineMs 单列引擎耗时。Codex 沿用 Promptfoo 逐题延迟，跨端对比需先校准。

输入已含缓存，总 Token = 输入 + 输出。模型明细能与总输入核对时优先使用其缓存和，有子任务且无法核对时缓存缺测。用量缺失不补零。多种模型标识同时出现时，actualModel 留空，查看 reportedModels。正式结论仍需语义复核。

## 离线复核

~~~powershell
node cli.cjs pf rescore <CodeBuddy现场目录>
node cli.cjs pf pair <CodeBuddy现场目录> <同题基线答卷.json> <现场目录或复核目录>
node cli.cjs pf grade <配对目录> --review <第一份评分> <第二份评分>
~~~

rescore 校验原有计划、答卷、指标和每题证据的哈希，再用当前规则评分，输出到新目录。它不会重跑模型或测试。配对沿用原题和盲评规则，传入的基线答卷须由使用者确认题面和环境一致。

## 多角色开发对照

先用单题确认账号和环境。前两条命令各启动一个主任务，并允许模型按需调用子角色。第三条只读本地证据，在新的运行目录输出 report.md 和 pairs.json。

~~~powershell
$a = (node cli.cjs pf team examples/team/tasks.json copy - --model hy4flash)[0]
$b = (node cli.cjs pf team examples/team/tasks.json copy suites/uw/candidates/V6.2.1-external --model hy4flash)[0]
node cli.cjs pf team-compare $a $b
~~~

用逗号分隔题号，或用 all 选择五题。两组应使用同一题库、相同选题和同一模型。也可将逐题的全部运行目录一次传入 team-compare。只有状态为 live 的团队运行目录能配对。退出 1 表示有检查未通过，仍然保留答卷。退出 2 时先看 error.json，缺失题不可作为零分或成功计入。

| 题号 | 级别 | 外部检查重点 |
|---|---|---|
| copy | L1 | 局部文案、事件、权限与相邻按钮 |
| import | L2 | 空邮箱、行号、成功行、原序及输入不变 |
| refactor | L2 | 接口兼容、空值、格式函数调用 |
| expiry | L3 | 锁后时间、重放、异身份和异载荷、并发 |
| modules | L3 | 两个消费端复用权限策略、越权、空身份、零值 |

每组每题最多一次 builder、一次 reviewer，L3 另有一次 adversary。前台调用、角色限额和工具边界由进程级 PreToolUse 检查。角色申请次数、已占用名额、返回成功、运行过验收命令分别统计。占用名额后即使失败也不自动补发。按全部角色都调用计算，内置五题跑两组最多 34 个主子任务。模型内部推理轮数另计。

题库只用可信本地文件。files、setup 和 smoke 组成样例，checks 是独立运行的 JavaScript 断言。每条在新 Node 进程运行，需退出 0 且只输出 CHECK_OK。项目内 test.cjs 允许补充，外部检查不放到模型工作目录。检查器能读取候选代码。工具限制和 Node 权限参数不等同于系统隔离，请勿使用含凭据的环境或不可信代码。

质量按外部检查全部通过且无越界改动判断。耗时取 CLI 进程实测，外部检查时间不计入。缺用量时整组对应字段留空。任务上下文中公开了角色和级别，结果只说明这些条件下的表现。角色回包和测试日志均不能单独证明独立验收的充分性或真实上下文隔离。

## 多轮成本分析

每轮保留默认组、技能组各自的现场目录。例如用 `expiry,modules` 作为题号，按上节命令采集 A、B，再交换顺序采集下一轮。以下命令只做离线统计。每个变量代表一个 pf team 运行目录，单题分开跑时可在同一轮列出多个目录。

~~~powershell
node cli.cjs pf team-study $a1 $b1 --round $b2 $a2 --round $a3 $b3
~~~

report.md 汇总成本，groups.json 按题、轮次拆分，pairs.json 提供原始目录和角色明细。每轮题目集合必须一致。复核时会检查模型、技能快照、初始代码、会话唯一性和候选哈希。

| 字段 | 含义 |
|---|---|
| main、builder、reviewer、adversary | 按父工具调用 ID 归属的输入加输出 Token，与最终输入、输出分别核对一致才报告。各角色已包含在总量内 |
| turns、mainTurns | 有非零用量的响应记录数，分全部角色和仅主会话两种口径 |
| cacheMiss | 总输入扣掉已报缓存读取 |
| sentChars、replyChars | 成功派工的任务描述与回包长度，单位为 UTF-16 代码单元。回包可能包含工具包装 |
| docChars | Skill 及参考文档回包长度，不含 tasks.md，无法直接折算成 Token |
| mainRepeat、sameActor、independent | 相同代码和测试此前已绿时，分别统计主会话首次复核、同角色再跑、验收角色首次复验，不能一律当作浪费 |
| denials、reasons | 执行前拦截次数及工具错误分类。前者来自 decisions.ndjson，后者还包含工具本身的错误，二者可能重叠 |

每题 case-N/decisions.ndjson 记录工具名、调用 ID、拒绝原因或候选指纹。权限检查区分越界、命令、角色、重复派工、后台派工和模型变更。主、子会话均明确获知项目目录。不同维度不能相加，旧记录缺少的字段保留未测。
