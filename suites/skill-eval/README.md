# 用 skill-eval 测自己

每轮 10 个独立只读任务，共 3 轮。使用已安装的 skill-eval 和它定位的仓库，覆盖工单评分、损坏的 YAML、失效的仓库路径、完整与缺测及空成本、UW 回放、题面导出、双评分歧、无自动断言。题目见 [tasks.json](tasks.json)。这套任务显式要求读取 Skill 和使用只读命令，不能评估自然触发率或写盘能力。

## 1. 生成计划

**默认对比 [v2 基线](baselines/README.md)**。在项目根目录执行下面的命令，然后从第 2 步继续。计划会在新目录生成样例和配对，核对题库、模型配置、输入样例及判据，无需保留历史 runs 目录。

~~~powershell
$paths = node suites/skill-eval/retest.cjs
$dir = $paths[0]
$skill = "$dir/skills/skill-eval"
Get-Content -Encoding utf8 "$($paths[1])/config.json"
~~~

若要复测已有基线，先按下文确认运行环境，再用以下命令代替 prepare 和全局 Skill 路径。它在新实验目录安装仓库内的候选，保留原始题面、配对、输入路径和 Promptfoo 配置，并检查哈希。旧实验目录和题目材料须保留在原位置。

~~~powershell
$paths = node suites/skill-eval/retest.cjs $baseline
$dir = $paths[0]
$skill = "$dir/skills/skill-eval"
Get-Content -Encoding utf8 "$($paths[1])/config.json"
~~~

在项目根目录执行。先按[现场采集说明](../../integrations/promptfoo/README.md)安装运行环境并确认 ChatGPT 登录。保证已安装的 Skill 指向当前项目。

~~~powershell
npm ci --ignore-scripts
$skill = "$HOME/.codex/skills/skill-eval"
node cli.cjs check $skill
$paths = node suites/skill-eval/prepare.cjs
$dir = $paths[0]
Get-Content -Encoding utf8 "$($paths[1])/config.json"
~~~

prepare 会新建题目材料、匿名配对和离线计划，打印本轮实验目录与计划目录。确认题面只有任务，评分标准不发送给答题者。

## 2. 采集 30 个会话

下面的命令消耗模型额度。每批 10 个请求，并发 2。退出 1 表示有断言未通过，保留答卷。退出 2 先查错误日志和实际返回数量，避免重复消耗。

~~~powershell
$rounds = @()
foreach ($i in 1..3) {
  $log = node cli.cjs pf live "$dir/cases.json" all $skill
  $log | Set-Content -Encoding utf8 "$dir/round$i.txt"
  if ($LASTEXITCODE -ge 2) { throw $log[0] }
  $rounds += $log[0]
}
node suites/skill-eval/blind.cjs $dir @rounds
~~~

脚本核对计划、原始结果、答卷和加载的 Skill 文档，拒绝缺失或重复会话。只把实验目录下的 blind.json 分别发给两名独立评审。轨迹中可能包含本机路径，限可信环境。

## 3. 评分并核对证据

Promptfoo 的原始 auto 是文本筛查。盲评包生成时从未截断的 SDK 命令输出提取 CLI JSON，正式报告的 auto 要求文本、只读约束、子命令和任务对应的结构化结果同时满足。只有拟交付答案进入双评，评审看不到自动结果。终端混合输出里无法确认 JSON 时转人工复核，避免把模糊证据直接放行。旧 JSON 没有 exitCode 时按 ok 和 error 还原 CLI 状态，shell 可能还有其他命令。该检查不鉴定输出来源真伪，也无法穷尽自然语言错误。

每位评审写一份 UTF-8 文本，每行形如 `1 2 结论和执行证据均正确`。三个字段为原序号、分数、理由。2 为完整完成，1 为部分完成，0 为核心结论错误或未完成。必须核对命令轨迹、题面和最终答复。预期的非零退出码可以得满分。接受等价表达，区分外层命令退出码与 CLI 真实返回值。若无法证实实际执行，不给满分。

~~~powershell
node suites/skill-eval/report.cjs $dir first.txt second.txt
# 仅有争议时由第三人独立评 disputed.json，保留原题号
node suites/skill-eval/report.cjs $dir first.txt second.txt tie.txt
~~~

查看 metrics.md 和 summary.json 的总体、逐轮和逐题结果，scores.csv 保留原始评分与理由。按满分计算交付率。所有尝试的输入加输出除以满分次数得到每次成功交付 Token，缓存已包含在输入中。耗时使用每次请求的延迟和线性插值分位数。稳定性以同题三轮两两比较满分状态是否一致衡量，同时看三轮全过和全未过的题数。原始数据、评审过程与脚本产物都留在 runs 下，重新实验请创建新目录。

## 4. 对比已有基线

第三轮因服务错误只返回部分答卷时，保留原始结果。对于 retest 生成的目录，可用以下流程单独处理。要求前两轮完整、第三轮 Promptfoo 原始文件含全部请求记录。请在尚未生成 blind.json 时运行 recover。

~~~powershell
node suites/skill-eval/recover.cjs $dir $rounds[0] $rounds[1] $rawResultJson
node suites/skill-eval/resume.cjs $dir --plan
# 额度可用并确定补跑范围后执行
node suites/skill-eval/resume.cjs $dir --live
~~~

recover 生成临时盲评材料和 failures.json，保留原始错误。临时评测只比较双方都有答卷的同题同轮样本，不能视为完整三轮。resume 会校验输入、候选与计划，仅调用缺失题，在新目录合并生成完整盲评包。对新目录重新执行第 3 步并比较。若补跑也发生错误，先核对已返回记录，避免重复请求。

使用 retest 的实验在评分完成后执行 `node suites/skill-eval/compare.cjs $dir`。comparison.csv 保留两组共 60 条会话，comparison.json 给出分组统计。text 是原来的 Promptfoo 筛查结果，auto 是相同证据规则复算的结果。pathFailures 和 writeFailures 分别统计 CLI 输出中的路径缺失和临时目录权限错误，repeated 统计同一任务重复出现的相同合格结果，envRepeats 统计额外检查包名或 Node 版本的命令事件。这些只作为调查线索。
