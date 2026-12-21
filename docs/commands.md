# 命令参考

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
