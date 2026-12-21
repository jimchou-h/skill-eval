# 流程记录

- 变更 integrate-promptfoo，L2，本地无票，无远端。用户明确同意前三项 P0 并委托回归，沿用已批准方案。未授权发布或归档。
- 主会话负责 CLI、转换与合并，独立执行者按任务 1.2、1.3 并行。共享文件由主会话单写。全检一次、独立规格验收一轮。
- 基线 skill-eval-v1.0.0，Node 24.9.0 旧六项测试通过。离线冻结数据保持不变。使用上一轮同一批 10 道合成题和 V6.1、独立上下文、只读、无网页。真实验证沿用已授权 ChatGPT 额度，不使用额外付费 API。限定 gpt-6.2-sol low，最多十个样本，不自动重试。缺依赖、无授权、服务错误时保留缺口并以离线导入验证其他环节。

## 实施与验收证据

- 1.1、2.1 对应 lib/pf.cjs、suites/uw/pf.cjs 和 test/pf.test.cjs。用 CLI 固定十题、全库、通用题、无效输入和双轨往返。新增报告缺失断言的反例先失败，再展示未命中的类型和值。实测缺评、修改盲包、修改自动证据均被拒绝。
- 1.2 对应 lib/pf-runner.cjs 和 test/pf-runner.test.cjs。运行目录回归先红后绿，Promptfoo 从依赖根目录启动，Codex 在另一个只读目录答题。本地 echo 故意未命中，退出 100，仍取回有效答卷。目录链接拒绝路径使用模拟 lstat 验证。
- 1.3 对应 lib/pf-import.cjs 和 test/pf-import.test.cjs。上一轮两批真实结果暴露出失败断言会携带 error，补充失败断言、执行错误、未测报错及命令仅列出文档的反例后通过。旧答卷离线导入见 runs/2026-12-19T08-05-04-002Z-MZUElh。
- 2.2 本地候选见 runs/p0-check/manifest.json，清单 SHA-256 b0070bddaf5f63a27fd1cc7784a854cd56f13885a8afa67cc3b2dad2f92e6ac1，含 773 个文件，排除运行产物、安装依赖、本记录和任务打勾。无远端 CI。npm test 19/19 见 runs/p0-check/tests.txt，git diff --check 和 OpenSpec 严格校验通过。离线副本 quick 和计划见 runs/p0-check/offline/runs。全量见 runs/2026-12-19T08-07-17-691Z-exH7Ns，历史 V6 的 T2、T5 摘要差异仍保留。

## 最终复验

- 真实运行、导入、盲评及逐题结论见 回归报告（仅本地 runs/p0-final/P0-回归报告.md），本地 runs 不进入版本管理。十个会话，0 执行错误，9 自动通过，候选语义 15/20，四处分歧。未声称全题库实时通过。
- 首次盲评遗漏只读情境限制。改用完整 request 构造盲包，新增第 63 题测试由红到绿。新随机映射，另开不继承上下文的独立评审 decision_judge，只授予读取 blind.json 并写入 judge.txt 的任务范围。两组答案均按相同口径重新打分。未重复采集。
- 最终候选 runs/p0-final/manifest.json，SHA-256 afe991f09b45826d0cc647f04e594c62dbcf4c0ee0b43ebe253f81bcf88a2386。差异只涉及 lib/pf.cjs 中 pair、对应测试与使用说明。npm test 20/20，复用未受影响的历史全量、运行器及多批导入证据。无远端 CI。
- 完整性 5/5 任务、4/4 要求。正确性由转换、只读运行、异常导入、证据篡改及真实盲评往返覆盖。一致性沿用 lib/cases.cjs 匿名映射与评分，原命令仍可离线使用。独立验收者 accept_p0 在修复后复核 773 项清单、盲包与答题请求、哈希和报告，未发现阻塞。未发布、未归档，待人工签收。
