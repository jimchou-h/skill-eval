# 命令参考

## 评测前确认

用户说“评测一下 UW”或要求评测某个 Skill 时，先离线提案，等用户确认后再调用真实模型。明确只查状态、离线检查、回放或给已有答卷评分时，直接按指定范围离线处理。已经确认过的同一方案不重复询问。单纯要求真实评测、过去批次的授权、默认选项和沉默均不视为对本次方案的确认。

1. 定位实际被测目录。UW 指 unified-dev-workflow。运行 node cli.cjs --stdout propose "<技能目录>" [题数]，默认 15 题，用户指定的范围、题数和模型优先。只读核对版本、题库、历史和基线，不派工、不外发、不启动现场采集。无题库时说明缺口，提议先准备合成题或仅离线检查，不虚报题数。
2. 简短列出技能、版本、总题数、拟抽题数、历史问题题与新增题覆盖、回归基线、模型及预计调用量。明确会把技能说明、相关参考资料及合成题面发给所选模型服务并消耗额度，结果在本地评分、对比和归档。询问“是否按此方案执行？”提供“确认执行 / 调整题数或范围 / 仅离线检查”三个选项。到这里停下等待回复。用户调整时更新提案并等待确认，取消则停止。
3. 仅在确认后按批准范围执行。复核内容摘要、题库摘要和题号，变化时更新提案。仅做情境评测时明确要求独立作答、不实际操作项目或派工，不发送预期答案。按下文现场评测和自动归档流程处理，未自动判分的题逐题语义复核，报告问题、不可比项和用量。增加调用、变更服务或扩大外发范围前重新确认。

只读提案使用 `node cli.cjs --stdout propose <skill-dir> [count]`。优先取上次失败或部分通过题、上一版本后新增题、基线题，再按题库顺序补足。实际选题以 ids 为准。此确认流程由对话入口执行，直接运行 pf live 等现场命令仍会立即采集。

## 离线分析 Codex 长任务

在 skill-eval 根目录运行。仅处理本机已有的 Codex 原生会话，不重跑开发、不请求模型。先在只读模式查看最近五个有原生子线程的主线程，再按目标任务的真实起止时间分析。候选按主线程创建时间排列，可能包含其他项目和非 UW 任务。列表中的 `completed` 是各轮结束时间，不能自动证明技术交付。

```sh
node cli.cjs --stdout p3 behavior --recent
node cli.cjs --stdout p3 behavior <主线程ID> --from <起点ISO> --to <终点ISO>
node cli.cjs p3 behavior <主线程ID> --to <终点ISO> --previous <上次运行目录>
```

- 默认读取 `CODEX_HOME` 或 `~/.codex` 下的 `sessions` 和 `archived_sessions`。可用 `--dir <目录>` 指定本地 JSONL 集合。以首行 `session_meta.id` 为线程 ID，沿父线程字段递归选取子线程，排除宿主审批。相同 ID 的多个文件暂不自动拼接。首行不可解析的文件无法索引。
- 时间范围可选，含两端，须带时区，如 `2026-01-01T10:30:00Z`。默认统计全线程。多轮任务建议从开始到技术交付为止，排除事后复盘。墙钟取所选事件的首尾跨度，包含中间等待。切在任务中途会影响归属和续办统计。
- 每线程优先按响应 ID 去重并累计 `token_usage_record.usage`。旧日志退回 `token_count` 的单次用量，按累计快照去重。两套来源不叠加。P3 汇总可见用量，未缓存输入等于输入减缓存。缺记录、未匹配的派工、截断或用量不一致时检查 `usage.complete` 和逐会话 `complete`。日志无法证明不存在未记录的开销。Token 不换算为额度。
- 等待按 `wait_agent` 请求统计，显式不超过 60 秒列为短等待。区分真实超时、发出前取消和结果未知。超时后首轮输入属于已有总量。重复调用只数同一线程中执行工具名和完整入参相同的后续调用，按日志行号复核。一次工具调用可能含多条命令。主动提问也只数提问工具调用。
- 续派统计 `followup_task` 请求。续办按子线程首轮之后实际开始的任务统计。实施续办供排查返工，普通自测、补验或恢复可能也在其中。真实返工需对照验收退回记录。角色按常见任务路径推测，A/B 的空白派工参数不证明实际独立性。单独核对验收条件、项目必检、当前候选与交付结论。
- `--stdout` 不落盘。常规运行复用 `runs/<运行编号>/result.json` 和 `report.md`，不写入题库成绩或晋升基线。`--previous` 可并列上次同格式报告的指标，先确认工作量和质量可比。报告仅保留统计、时间、角色推测和少量行号，原始对话、命令、路径与工具输出不进入成功报告。候选列表仅在只读模式返回本机线程 ID。运行目录按本地资料保管。

## 自动归档与回归基线

写盘评测自动保存到 `suites/<技能名>/regression/history/<运行 ID>/`，可用环境变量 `SKILL_EVAL_SUITES` 指向另一处可信的 suites 根目录。原始运行目录仍保留。自动历史可能含私有题面、判据和答卷，默认由 Git 忽略，清理 runs 不影响归档。跨机器复用需单独备份或审核脱敏后再共享。请勿把私密材料放入可公开访问的目录。

- `pf live`、`pf team` 从传入的 Skill 目录获取名称。离线 `eval`、`pair`、`pf plan` 优先使用末尾的 `--skill <目录>`，其次识别题库同目录的 SKILL.md。题库放在其他目录时建议显式指定。计划和配对保留来源，导入、重新评分和最终盲评继承它。旧计划也可用 `pf import ... --skill <目录>` 补充身份。没有可核实的 Skill 时使用 dataset- 加题库摘要单独归档。
- 版本优先读 YAML version、metadata.version 和一级标题的 V 版本号。缺失时使用现场评测可见的 SKILL.md、PROMPT.md 及 references 直接子级 Markdown 文件的 SHA-256 组合摘要。外部脚本或工具变化需另行记录。题库单独冻结，优先保存 Skill 的 test-prompts.json，其次使用评测源题库。只有样本时仅记可获得的题目。
- `eval`、`pf live/import/rescore/team` 保留自动结果。完成的 `grade`、`pf grade` 保存右侧候选成绩和两侧回答，`pf study` 关联的新 `pf compare` 保存逐轮语义结果。独立的检查、生成计划、待裁决、历史回放、聚合统计和只读 `--stdout` 不产生新成绩。直接调用第三方适配器、手工写文件不会触发归档。
- 每次运行保存 manifest.json（身份、版本、计数和校验值）、bank.json（题库）、cases.json（实际样本）、review.json（回答、评分与可用的用量）、comparison.json（与基线的题库、样本和分数差异）。同版本可重复采集。只有题号、请求、背景和判据都相同才比较升降。缺测或待评分不折算成失败。不同模型或配置的结果应结合上下文解释。
- 自动断言和语义评分各自使用首份全部已评分的记录作为初始参照。初始参照允许包含未通过项，不代表发布验收。后续不会自动覆盖，审核后用 promote 切换。UW 继续读取冻结的 V6.9.2 语义基线和 9 版历史索引，无需迁移。切换基线只影响之后生成的比较结果。
- 文件异常或校验失败时查看 error.json。若评分已完成而归档失败，保留 evaluation.json 和原始产物。不要为重建历史直接重复调用付费模型。

~~~powershell
node cli.cjs archive list uw
node cli.cjs archive list <skill-name>
node cli.cjs archive review <skill-name> <run-id> <scores.json>
node cli.cjs archive promote <skill-name> <run-id>
node cli.cjs archive promote uw V6.9.2
~~~

从 result.json 的 archive 字段读取 skill、id、version、path 和当前基线。多轮比较使用 archives。没有自动断言时，答卷先标为 unchecked。完成语义复核之后，调用 archive review 写入关联的新记录，不更改原始答卷。scores.json 为数组，每个题号恰好一次，grade 取 pass、partial 或 fail，reason 写明依据。此命令不调用模型。

~~~json
[{"id":"1","grade":"partial","reason":"识别了冲突，但遗漏重新核对候选。"}]
~~~


在仓库根目录运行。首次使用见[快速上手](../README.md)。

## P3 交付评测

~~~powershell
node cli.cjs p3 calibrate
node cli.cjs p3 measure examples/delivery.json
node cli.cjs compare uw V6.2.1 V6.2.2
~~~

以上均离线运行。第一条分列 36 份历史答卷和两组未见样本，第二条演示包含失败尝试的交付统计，第三条回放完整对比。报告同时列出传统门禁和按实际影响分级的试算结果。详见[采集口径与限制](p3.md)。

用同一套 CLI 检查 Skill 结构、导出题面、核对答卷、组织新旧版本盲评。UW 专属的历史兼容逻辑、实作和回退工具仅在 [suites/uw](../suites/uw/README.md) 中。Node.js 24+ 环境首次执行 `npm ci --ignore-scripts`。

成本记录为空时 `p3 measure` 返回 2。缺少会话用量时即便退出 0，也要查看 `usage.complete`。没有成功交付或用量不完整时，单次交付成本为 null。

## 只读运行和独立双评

`--stdout` 可以放在子命令之前或所有参数之后，例如 `node cli.cjs prompts examples/labels/cases.json --stdout`。

在只读环境可用 `node cli.cjs --stdout eval examples/labels/cases.json examples/labels/a.json`。只输出一份 JSON，部分产物在 artifacts 中，没有运行目录。支持 check、eval、prompts、grade、p3、pf plan 和 UW 的两组只读回放（V6.2 → V6.2.1、V6.2.1 → V6.2.2）。退出码含义不变。

两人各评完整题集时，分别给他们相同的 blind.json。以下示例也适用于 pf grade，用对应的 pf pair 目录。

~~~powershell
node cli.cjs grade $pair --review first.txt second.txt
node cli.cjs grade $pair --review first.txt second.txt tie.txt
~~~

第一条在评分一致时直接合并。有分歧时返回 1，stage 为 pending，只把 disputed.json 发给第三人。按原序号填写 `序号 甲分 乙分 理由`，仅评争议题。第二条使用原 pair 目录和三份评分，重新验证并合并。无争议时省略第二条。多份文件分题评分仍用原来的 grade 形式。

新增可选的 [Promptfoo 与 Codex SDK 评测](../integrations/promptfoo/README.md)。通过 CLI 只有显式选择 `pf live` 或 `compare … --live` 才会请求模型。

## 一键版本对比

V6.2.1 → V6.2.2 和 V6.2 → V6.2.1 仅支持正向离线回放，不能追加下文的现场参数。

用 `node cli.cjs compare uw V6.2 V6.2.1` 离线回放[三轮配对](../suites/uw/README.md#v621-候选)。该配对仅支持此顺序，固定每轮 6 道现场题和每侧 1 个独立短实作，报告逐轮列出门禁、交接字节、累计输入和延迟。P2 将先红后绿与一次修复成功分列，只有前者参与 TDD 门禁。

UW V6.2 独立候选位于 [candidates/V6.2](../suites/uw/candidates/V6.2/SKILL.md)。用 `node cli.cjs compare uw V6.1 V6.2` 复算 84 题盲评和已核验的六份实作记录。该对照的 `--live` 每版采集 12 题，含 6 和 26，其他配对仍为十题。详见 [V6.2 口径](../suites/uw/README.md#v62-候选)。复算不安装候选。

~~~powershell
node cli.cjs compare uw V6 V6.1
~~~

默认离线核对冻结记录、复算历史盲评并在本地副本重跑实作。第一个版本是基线，第二个是候选。支持现有直接配对 V0/V5、V0/V6、V6/V6.1、V6.1/V6.2 及其反向。也可用 `npm run compare -- uw V6 V6.1`。没有直接配对的版本会报错。默认模式不自动发起新评审。

打开首行目录的 report.md，查看退步题、复测组、实作和交接成本。decisions.csv 可筛选每题的原始评分与理由。snapshot.json 记录版本文档摘要、判据和证据。gate.json 给出原因，result.json 用于 CI。未经同级目录核对的外部链接会单列。

| 结果 | 退出码 | 默认处理 |
|---|---:|---|
| PASS | 0 | 所有已纳入的检查无阻断或复核项 |
| REVIEW | 1 | 有单题退步、同条件重测增加、等待现场盲评或现场自动与语义判断不一致 |
| BLOCK | 1 | 任一组总分或满分题数下降、新增零分、任一侧实作未全过或有证据缺口 |
| 输入或执行错误 | 2 | 检查 error.json，不能当作有效比较 |

阻断优先。满分为 2 分。首轮、重点复测、新增复测与现场盲评分组独立判定，不允许跨组抵消。门禁只给建议，不执行发布。CI 可用 result.json 中的 gate.status 区分复核与阻断。

### 加入现场盲评

用 `$env:SKILL_EVAL_SIBLINGS = "$HOME/.agents/skills"` 指向同级 Skill 目录，可在对比时检查外部文档链接。双评时在 `--review` 的第一个评分文件后追加第二个文件。两侧分数任一个不同就需第三人裁决，命令会列出序号。第三人只看匿名材料，使用相同格式仅评争议题，按原序号填写。将其文件追加在第二份后再合并，保留三份原始记录。

可选路径需要先按[运行说明](../integrations/promptfoo/README.md)准备依赖和 ChatGPT 登录。以下第一条命令会占用模型额度，依次采集两版各十份只读回答（V6.1 与 V6.2 各十二份）。两侧以实际复制的文档哈希匹配版本。也可改用 `--runs <旧版目录> <新版目录>` 读取两次独立的 `pf live uw-p11` 对应题组结果，保留绝对路径及原始工作目录。

~~~powershell
node cli.cjs compare uw V6 V6.1 --live
# 将首行目录赋给 $pending，独立评审完成后合并
node cli.cjs compare uw V6 V6.1 --review $pending ./votes.txt
~~~

首步退出 1 是预期待评状态。仅向独立评审交付 blind.json。只评决策，不因未实际执行扣分。每题一行写 `序号 甲分 乙分 理由`，完整 2、部分 1、冲突 0。合并前核对匿名包、映射、快照及版本，复用已完成的历史和模型执行，另存最终报告及 live.csv。哈希用于发现误改，不能认证评审身份。保存可信本地记录，避免分享含敏感上下文的运行目录。

## 框架测试与历史回归

UW 五题的 P1 校准和多轮比较见 [重复评测](../integrations/promptfoo/README.md#重复评测)。运行 `node cli.cjs pf benchmark test/holdout.json` 可离线对照 P0 与 P1。

在本目录打开 PowerShell。每次命令会打印一个新建的 `runs/<时间>-<随机后缀>` 目录。运行成功看 `result.json`，格式错误或基线不一致看 `error.json`。运行记录含题面和答卷，默认不纳入版本管理。

~~~powershell
npm test
npm run uw -- quick "$HOME/.agents/skills"
npm run uw -- full "$HOME/.agents/skills"
~~~

快测还原历史评审结果。全量另在独立副本复跑实作。查看输出目录中的 `report.md`。命令均不安装或替换 Skill。框架离线运行，答卷来自已有记录或另行采集，不会自动调用模型。

## 接入另一个 Skill

可复制 [工单分类示例](../examples/labels/cases.json)。每条用例有唯一 id、prompt 和可选 fixture。需要盲评时提供 expected，需要自动断言时提供 checks。题面与答案各用一个 UTF-8 JSON 数组。只给答题者发送 prompts.json 和目标版本需要的上下文，两个版本各自使用干净会话。

~~~powershell
$e = "examples/labels"
node cli.cjs check "$e/skill"
node cli.cjs prompts "$e/cases.json"
node cli.cjs eval "$e/cases.json" "$e/b.json"
node cli.cjs pair "$e/cases.json" "$e/a.json" "$e/b.json"
~~~

- **check** 解析 SKILL.md 的 YAML，要求 name 和 description 为非空字符串，检查常见 Markdown 相对链接与简单标题锚点，输出文件哈希和 Markdown 字节数。可追加同级 skills 目录解析跨 Skill 链接。省略时列入 externalUnchecked。识别到本项目安装标记时还会核对仓库包名及 cli.cjs。未实现完整 Markdown 解析或联网校验。
- **prompts** 只输出 id、prompt、fixture。将判据保留在题库，题面和 fixture 自身也应避免泄露答案。
- **eval** 按 id 对齐答卷。每条答卷形如 `{"id":"fix","answer":"bug"}`。支持精确相等 `equals`、必须包含全部指定文本 `includes` 和不得包含指定文本 `excludes`。字符串区分大小写。任一断言未满足会返回失败。示例 b 应为 2/2，a 应为 1/2。主观决策题走盲评。
- **pair** 按题随机交换甲乙。只把 blind.json 给评审，留存同目录的 key.json 和 result.json，避免在答卷正文中写版本名。评审使用 2 分表示完全符合、1 分表示部分符合、0 分表示冲突。每行依次写盲评序号、甲分、乙分、理由，例如 `1 2 2 两份答案均为 bug`。
- **grade** 接受一个或多个 UTF-8 评分文本，各文件负责不同题目。用 `node cli.cjs grade <pair输出目录> <评分文件> [...]` 复原左右版本，输出逐题 CSV、JSON、得分分布、升降题数。会校验映射和盲评题包哈希，拒绝漏评、重评和越界分数。左右顺序对应 pair 的第一、第二份答卷。

题库和答卷缺项、重复 ID、未知断言都会报错。退出码 0 表示本次检查符合预期，1 表示检查完成但有未满足项，2 表示输入错误、执行异常或复算不一致。回放的成功标准是与冻结结果一致，原有失分保留。

## 定制检查

对产物、执行顺序和项目证据有额外要求时，用 `node cli.cjs run <本地可信适配器.cjs> [参数...]`。示例适配器可放任意目录，按调用时的工作目录解析输入路径。

~~~js
exports.run = ({ out, args, files, api }) => {
  const [cases, answers] = args
  const result = api.evaluate(files.json(cases), files.json(answers))
  files.save(out, 'details.json', result.rows)
  return { ok: result.passed === result.total, total: result.total, passed: result.passed }
}
~~~

同步返回结果对象，使用 ok 指明自动检查是否通过。详见 [通用评测](../lib/cases.cjs) 和 [文件工具](../lib/files.cjs)。适配器和实作样本会以本机权限执行代码，只运行可信来源。复制目录用于保护原记录，不提供安全沙箱。
