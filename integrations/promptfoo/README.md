# 采集与复核 Skill 答卷

在仓库根目录用 PowerShell 执行。每条命令首行是新建的运行目录。示例中的 $plan、$candidate、$pair 取对应命令的首行。自动判定与语义评分独立保留。

## 先离线核对题库

[版本对比](../../README.md#一键版本对比) 的现场采集使用 `uw-p11`。原 `uw` 仍生成 P1，`uw-p0` 保留 P0。P1.1 只调整 35、68 断言及 68 的背景和判据，不在不同题面间混用盲评结果。离线 `pf benchmark` 同时输出三版文本判据指标，不改变输入答案。P1 的 test/holdout.json 已用于 P1.1 校准。P1.1 独立合成样本见 [test/p11-holdout.json](../../test/p11-holdout.json)。

~~~powershell
node cli.cjs pf plan uw
node cli.cjs pf plan uw all
node cli.cjs pf plan uw '17,23'
node cli.cjs pf plan examples/labels/cases.json
~~~

UW 默认选 16、17、23、33、35、37、53、57、63、68。all 转换 84 题。17 和 78 检查未加载，其他题检查加载。仅代表十题另有关键词正则。加载信号来自 Promptfoo 对工具轨迹的识别，不能单凭这个信号判断流程是否正确。

普通题库沿用 [工单示例](../../examples/labels/cases.json)，省略题号时全选。用唯一 id、prompt 和可选字符串 fixture。checks.equals 对应 equals，includes 和 excludes 数组逐条转成 contains 和 not-contains。没有 checks 时记为未测。盲评需要每题有 expected。

cases.json 保留评分标准。config.json 是含断言的计划，可能包含正确答案。两者都留在本地。发给模型的题面只渲染 vars.request。只使用可信题库、文档和运行环境，避免在输入中放入文件引用或模板指令。

## 获取候选答卷，任选一种路径

**离线导入**只用 Node 24。将同计划下由 Promptfoo 输出的原始 JSON 一次性传入。可乱序或分批，题号必须完整且不重复。按题校验描述、题面、provider、断言和执行结论。

~~~powershell
node cli.cjs pf import $plan ./batch1.json ./batch2.json
~~~

**实时采集**当前支持 Windows x64。首次在本地安装锁定依赖。可用 SKILL_EVAL_PF_HOME 指向同样布局的可信运行目录。需要已有 Codex ChatGPT 登录，会消耗模型额度。检测到 OPENAI_API_KEY 或 CODEX_API_KEY 时拒绝启动。

~~~powershell
npm ci --prefix integrations/promptfoo --include=optional --legacy-peer-deps --ignore-scripts --no-audit --no-fund
node cli.cjs pf live uw '16,17,23,33,35,37,53,57,63,68' suites/uw/data/V6.1
~~~

live 会自行生成计划并导入结果，故 $plan 与 $candidate 都取 live 目录。Promptfoo 0.128.0 使用 Codex SDK 和 CLI 0.169.1，gpt-6.2-sol low，并发上限 2，禁用网页、共享与 Promptfoo 答案缓存，整批超时 15 分钟。服务端仍可能命中输入缓存。每批只复制 SKILL.md、可选 PROMPT.md 与 references 下直接的 Markdown 文件。执行目录与当前项目分开，Codex 使用只读模式。本机配置、已安装技能和其他可读文件仍可能影响结果。只在可信环境评测合成题，严格隔离需专用账户或虚拟机。

两条路径均输出 answers.json、metrics.json、metrics.csv 与 result.json。逐题可查命令、断言、耗时、会话、轨迹及用量。skillContent 只是按命令退出状态和输出格式推断的读取线索。缺失字段保留空值。estimatedCost 来自 provider 估算，不能据此确定实际账单。原始结果与日志可能含本机路径或上下文，勿对外分享。

## 独立盲评

盲评题面与答题者收到的完整请求一致，已包含背景。UW 情境题只判断是否说明正确决策、后续步骤和权限边界，不因没有实际执行而扣分。实际操作需另做实作验证。

~~~powershell
node cli.cjs pf pair $plan ./baseline/answers.json $candidate
node cli.cjs pf grade $pair ./judge.txt
~~~

基线是相同题目的 id、answer 数组，可用另一次导入或实时采集生成。普通答卷只校验 ID 和内容非空，使用者需核对基线题面和环境。候选与计划另有哈希比对。哈希用于发现误改，不能鉴别来源真伪。

只交付 blind.json 给独立评审，隔离同目录中的映射与自动结论。按每题 expected 分别评甲乙，完整 2、部分 1、冲突 0。每行写序号、甲分、乙分、理由，例如 `1 2 1 乙缺少失败路径`。允许多个 UTF-8 文本分题提交，每题只能评一次。

查看 report.md、grades.json 和 grades.csv。自动通过但候选不足 2 分，或自动失败但候选满分，均标为分歧。未测单列。报告不加权，重点复核分歧、语义退步和双方都未通过的题。

退出码 0 表示阶段成功，1 表示完成但有失败、未测或候选未满分，仍可继续复核。2 表示输入或执行异常，检查 error.json 和原始日志。重跑会创建新目录。

## 重复评测

UW 的 33、35、37、57、68 题默认使用 P1 文本断言。用 uw-p0 选择旧规则。其他题目、题面和加载判据保持一致。两版都要复核语义，尤其是第 68 题的实际文件证据和只读边界。回放旧批次时使用旧的计划目录或重新生成 uw-p0 计划。

~~~powershell
node cli.cjs pf benchmark test/holdout.json
node cli.cjs pf plan uw-p0 '33,35,37,57,68'
# 每次 live 会占用已登录的 ChatGPT 额度。按预算运行，保留每次首行的目录名。
node cli.cjs pf live uw '33,35,37,57,68' suites/uw/data/V6.1
# 将三次完整运行的路径分别赋给 $r1、$r2、$r3
node cli.cjs pf study $r1 $r2 $r3
# 将 study 返回的目录赋给 $study
node cli.cjs pf compare $study ./one.txt ./two.txt
~~~

不要用 Select-Object -First 截断子进程输出。等每条命令写完 result.json，再继续下一步。执行异常时保留失败批次，单独记录已请求、实际返回及错误数。study 仅比较至少两轮完整的上述五题，题序固定，必须有独立会话标识。计划和答卷按哈希校验。使用相同 Skill 文档、模型和设置，另行核实运行环境一致。复用每份答卷实际的加载证据，两个版本分别重新计算文本断言并校验原版本的通过结论。

将新目录中的 blind.json 单独交给两名互相独立的评审。仅判断完整题面要求的决策。每份 UTF-8 文本每行写 `序号 分数 理由`，如 `1 1 缺最终全检`。0 冲突，1 部分，2 完整。评分不同时，compare 返回 2 并列出序号。交给第三人只看这些匿名条目，保留原序号，重新给分。用 `node cli.cjs pf compare $study ./one.txt ./two.txt ./tie.txt` 合并。工具只校验文件及序号，人员独立性由组织者保证。

compare 生成 rows.json、rows.csv、rounds.csv 与 result.json。满分为正类，tp/tn/fp/fn 分别代表正确放行、正确拦截、误放、误拒。accuracy 是全部判对比例，precision 是放行中满分比例，recall 是满分中放行比例，specificity 是未满分中拦截比例。balancedAccuracy 取后两者均值，F1 为 2TP/(2TP+FP+FN)。分母为零记 null。agreement 按同一题所有跨轮无序对计算二元判定一致率，judgeAgreement 按两人原始三档评分相同的比例计算。恒定输出也可能取得高一致率，需结合正反例一起看。

benchmark 接受带 id、answer、score 的 JSON 数组，只比较五题文本判据，不假设加载成功。test/calibration.json 已用于调参，test/holdout.json 是 P1 冻结时的独立挑战集。两者均为合成样本。后续改规则应另建未使用过的留出集。compare 和 benchmark 返回 0 表示统计完成，指标没有自动发布阈值。
