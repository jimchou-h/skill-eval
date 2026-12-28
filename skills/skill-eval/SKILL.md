---
name: skill-eval
description: 用本地 skill-eval 检查 Skill 文件与链接、按题库评分、比较两版答卷、回放 UW 评测、离线复盘 Codex 长任务、解释门禁和 Token 成本。用户要评测 Skill 或判断 Skill 是否值得升级时使用。普通 uw 开发请求交给 unified-dev-workflow。
---

# Skill 评测

先查 SKILL_EVAL_HOME，再查安装时绑定的仓库、agent-devkit 同级的 skill-eval 或当前工作区的评测仓库。显式指定的路径无效时提示修正，缺少工具时说明需要完整的 skill-eval 仓库。明确在评测仓库执行时，仓库内的相对路径直接在该仓库解析。外部项目输入以原工作目录为准，切换前转为绝对路径。来源不明时先查存在性，同名不同内容才询问。仓库移动时优先找当前工作区中的同名项目。

执行时一次完成定位、核对包名 skill-eval 与 cli.cjs、运行 Node.js 24+ 命令。复用已确认的环境和产物，只有输出缺失、矛盾或需追查原因时才补查。独立命令可在同一脚本内顺序执行。

只读环境用 `node cli.cjs --stdout <子命令> <参数>`，直接看每条 JSON 的 exitCode 和 artifacts，无运行目录。保留原始输出，转述命令时沿用实际参数顺序。预期的 1 和 2 也可作为有效证据，不因非零状态重复执行。

只加载技能且没有具体任务时，运行下面的示例评分并简要说明还能做什么。用户仅问用法时直接解释。默认使用离线数据，不自动安装、修改或发布被测 Skill。

## 评测前确认

用户说“评测一下 UW”或要求评测某个 Skill 时，先离线提案，等用户确认后再调用真实模型。明确只查状态、离线检查、复盘执行日志、回放或给已有答卷评分时，直接按指定范围离线处理。已经确认过的同一方案不重复询问。单纯要求真实评测、过去批次的授权、默认选项和沉默均不视为对本次方案的确认。

1. 定位实际被测目录。UW 指 unified-dev-workflow。运行 node cli.cjs --stdout propose "<技能目录>" [题数]，默认 15 题，用户指定的范围、题数和模型优先。只读核对版本、题库、历史和基线，不派工、不外发、不启动现场采集。无题库时说明缺口，提议先准备合成题或仅离线检查，不虚报题数。
2. 简短列出技能、版本、总题数、拟抽题数、历史问题题与新增题覆盖、回归基线、模型及预计调用量。明确会把技能说明、相关参考资料及合成题面发给所选模型服务并消耗额度，结果在本地评分、对比和归档。询问“是否按此方案执行？”提供“确认执行 / 调整题数或范围 / 仅离线检查”三个选项。到这里停下等待回复。用户调整时更新提案并等待确认，取消则停止。
3. 仅在确认后按批准范围执行。复核内容摘要、题库摘要和题号，变化时更新提案。仅做情境评测时明确要求独立作答、不实际操作项目或派工，不发送预期答案。按下文现场评测和自动归档流程处理，未自动判分的题逐题语义复核，报告问题、不可比项和用量。增加调用、变更服务或扩大外发范围前重新确认。

## 按请求执行

- **示例**　分别运行 `node cli.cjs eval examples/labels/cases.json examples/labels/a.json` 和 `node cli.cjs eval examples/labels/cases.json examples/labels/b.json`。即使第一份失分也继续第二份。对照 assertions.json、原答卷和题库说明具体错题。
- **检查目录**　按指定路径定位 SKILL.md。只给名称时先查工作区、用户的 .agents/skills 和 Codex 技能目录，若同名内容不同则确认目标。运行 `node cli.cjs check "<Skill目录>" "<同级技能根目录>"`。结构通过不能证明行为正确。若要确认 UW 版本，使用 lib/files.cjs 的 tree 对照 suites/uw/candidates 和 data 下的版本目录，按文件内容核对，不能仅依据文件夹名称。
- **回放 UW**　运行 `node cli.cjs compare uw V6.2.1 V6.2.2`，按用户要求替换版本。前者为基线，后者为候选。支持的配对见仓库 docs/commands.md。只回放已有结果，没有对应记录时说明缺口，不能用其他版本代替。
- **自定义评测**　有题库和答卷时运行 `node cli.cjs eval "<题库>" "<答卷>"`，自动评分每题都需要 checks。只有 Skill 时先检查文件，按用户要验证的行为组织代表性请求、反例和预期结果，参考 examples/labels/cases.json。用 prompts 导出题面，评分标准不发给答题者。只有题库时不声称测过行为。
- **比较两份答卷**　按题随机交换，独立评审只看 blind.json。完整双评用 `grade <pair目录> --review <评分一> <评分二>`。甲乙是答卷，每位评审都给两份答卷打分。有争议时仅将 disputed.json 交第三人，按原序号裁决，再追加裁决文件重跑。分片评分和其他格式见 docs/commands.md。
- **现场评测**　用户确认本次模型评测方案后，按 integrations/promptfoo/README.md 核实登录、运行环境、题组与范围，先生成计划。仅在授权范围内使用模型额度。V6.2.1 → V6.2.2 的 compare 仅支持回放，重测需分别采集两版并重新评分。没有明确范围时先说明预计调用量。
- **离线复盘**　分析真实 Codex 长任务时，用 node cli.cjs --stdout p3 behavior --recent 找候选，核对主线程和技术交付时段，不能确定时再问。运行 node cli.cjs p3 behavior <主线程ID> [--from <ISO>] [--to <ISO>] [--previous <旧运行目录>]。按 docs/commands.md 区分主控与团队、续办与确认返工、已计入输入与实际节省。缺测如实列出，不依据日志签收。无需外发、重跑或变更回归基线。
- **交付成本**　使用 `node cli.cjs p3 measure "<尝试记录>"` 或 `node cli.cjs p3 calibrate`。缺子会话用量就标缺测。缓存属于输入，不重复相加。需要解释统计口径时查 docs/p3.md。

## 自动归档

写盘评测自动归档。题库与技能不在同一目录时，离线 eval、pair 或 pf plan 末尾加 --skill 指向真实技能目录。现场评测沿用原有技能目录参数。result.json 的 archive 或 archives 给出记录和参照。无断言时，按原判据逐题复核后将 id、grade（pass、partial、fail）、reason 数组写到本次 runs 目录，再运行 node cli.cjs archive review <技能名> <运行ID> <评分文件>，保留原始未评分记录。无需重新调用模型。用 archive list 查看历史，仅在明确选定新基线后使用 archive promote。历史可能含敏感内容，默认本地保存。完整规则见仓库 docs/commands.md。

## 交付结论

写盘模式记录首行目录。退出 0 看 result.json，1 表示检查已完成但有失分、待复核或阻断，2 查 error.json。按需读取 report.md、decisions.csv、gate.json。区分 P2 正式门禁和 P3 试算。

先给结论和可点击的报告路径，再列关键证据、缺测及影响。比较版本时分开说明质量、耗时和 Token，区分批答、独立现场、短实作和受控样例。按 docs/evaluation-principles.md 判断严重性。不要因偶发措辞差异建议增加规则。

评测仓库相对本文件所在目录为 `../..`。
