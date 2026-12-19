# UW 候选版本与历史复核

在 skill-eval 仓库根目录执行。无需访问旧的 uw-eval 目录。原始字节由 Git 属性保护，勿在 data 内运行实验或修改样本。

## 发布和回退

[版本清单](releases.json) 固定 V0 在用基线和 V6.1 候选各 9 个文件的 SHA-256、归档哈希与包内根目录。本地标签 `uw-v6.1-candidate` 固定两个版本的原件和清单，框架的首个完整版本见 `skill-eval-v1.0.0`。候选未切换到用户安装位置。

~~~powershell
npm run uw -- installed "$HOME/.agents/skills/unified-dev-workflow"
npm run uw -- export V6.1
npm run uw -- export V0
~~~

installed 识别与哪个版本匹配，列出安装目录中额外的文件。已有 SKILL.md.bak.* 备份单列。export 只在新的 runs 目录生成名为 unified-dev-workflow 的完整副本，先核对原件和 ZIP 哈希，复制后逐文件比对。两个历史包的顶层目录不同，优先用 export。

若将来需要回退，先用 installed 核对在用目录，另存本地修改和备份。导出 V0，确认输出 9 个文件。获准切换后，将现用目录完整备份到 skills 之外，再用导出的 unified-dev-workflow 目录整体替换。再次执行 installed 确认 matched 为 V0。评测程序不会写入用户安装目录。

## 选择评测范围

| 命令 | 范围 | 主要输出 |
|---|---|---|
| npm run uw -- static | 版本和历史文件锁、8 个版本的文件变化、题库、规则与链接 | versions.json |
| npm run uw -- quick | 静态检查、三轮盲评复算、定向题、复测及 6 份实作盲评材料 | report.md、各轮 CSV/JSON、focus.json、supplement.json |
| npm run uw -- full | 快测加 12 份实作副本的公开与隐藏测试、语法、T8、轨迹、证据和交接复核 | report.md、labs/evidence.csv、labs/labs.csv、identity.json |

以上命令可在最后追加 `"$HOME/.agents/skills"` 检查同级 browser-acceptance 引用。省略时报告待检查项。每次运行都校验 [历史文件锁](history.lock.json) 和发布清单。只有在基线需要明确更新时才评审数据变更。版本构造脚本和草稿留在旧实验目录，框架只处理评测。

V0 和 V5 的初始盲评为 66 对，V0 和 V6 为 78 对，V6 和 V6.1 为 78 对加 32 对复测。后者含 84 种情境。分开报告各轮，同题不能累加为独立样本。V1 到 V4 仅有阶段定向样本和静态检查。V5 原文与盲评副本有两处句末标点差异，程序核对具体位置。V6 交接中 T2、T5 的原始错引保留，另写核对副本。

## 新增评测

1. 快测输出的 cases.json 汇集 84 道题和预期，prompts.json 只含题面。做同口径首轮对比时取前 78 道，使用根目录文档的 prompts、pair 和 grade 命令。每个复测轮次单独运行，保留版本、模型和批次记录。历史答卷复算不代表新的模型实测。
2. 使用 `npm run uw -- fixture` 生成新项目。按照项目 tasks.txt 和 brief 依序执行，用 `node lab.cjs read <路径>`、`node lab.cjs test <题号>`、`node lab.cjs build` 记录轨迹。短组只处理 T4、T5a/b、T7、T8、T10a/b/c。不要向执行者提供隐藏断言或历史答案。
3. 保留 trace.jsonl、report.txt 和针对 T8 的 probe.cjs。探针用 `node probe.cjs T8` 执行，应能打印实际反例并因预置缺陷返回 1。使用 `npm run uw -- lab <可信项目目录>` 或 `npm run uw -- lab-short <可信项目目录>` 在副本复核。新任务需另审探针是否有效、是否明确阻塞交付。自动检查结果不代表人工签收。

## 旧脚本对应关系

| 旧功能 | 当前入口 |
|---|---|
| verify、final-check、版本快照 | releases.cjs 与 static、installed、export |
| blind、pair、grade | 通用 pair、grade 与 decisions.cjs 的历史格式转换 |
| probe-table、retest、focus | quick 的补测分组和逐题原答 |
| fixture、judge、stats、sums | fixture、lab、lab-short 与 full 的分组汇总 |
| syntax、replay、identity、evidence、pair-lab | full 的独立复验和实作材料核对 |

实作采用本地合成任务。阅读量只覆盖采样器记录的项目文件。重测统计按同一测试路径、源码、检查内容和退出码匹配，包含预置 CI，不能直接推断浪费。没有新的真实多 Agent 调度、自动触发、Token 或付费测量。
