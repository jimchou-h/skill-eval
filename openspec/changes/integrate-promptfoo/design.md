# Design
## Context

skill-eval-v1.0.0 原有六项测试通过。cli.cjs 为共享入口，lib/cases.cjs 的 pair、grade 可复用。历史 quick/full 和安装识别仍需保持本地离线。试验 JSON 中 description 对应 UW-题号，结果包含原题、断言、response 和 trace，见 ../uw-pilot/live2.json。

## Goals / Non-Goals

可导出整库或子集，在选定样本上重现十题流程。保留普通题库入口，不重写现有框架、不自动安装或付费、不将含答案的测试文件发给执行者。

## Decisions

- 统一入口 node cli.cjs pf。plan <uw|cases.json> [ids] 生成 config.json 与私有 cases.json。uw 省略 ids 用十题，all 转全库。live <uw|cases.json> <ids> <skill-dir> 显式调用可选运行器。import <plan-dir> <result.json...> 接入批次结果。pair <plan-dir> <baseline.json> <import-dir> 产生独立盲评；grade <pair-dir> <judge.txt...> 汇总。每次使用已有 runs 隔离与退出码。
- config.tests 含 description、vars.request、assert。转换模块和运行器仅共享 Promptfoo JSON。报告模块以 cases 顺序和 description 唯一键绑定样本，核对题面、断言、得分和证据来源。自动列按通过、失败、未测区分，语义列 2/1/0，保留冲突、关键缺口与总数，不提供加权发布判定。
- 优先固定独立 Windows 运行环境，真实 SDK 由 Promptfoo 调用。旧能力保留零依赖，无需从旧试验目录加载代码。

## Risks / Trade-offs

模型调用只在显式 live 使用已有 ChatGPT 额度。优先复用原试验基线。拒绝缺答或异常批次，避免漏题造成虚高。模型只获题面及只读文档，盲评只给 blind.json。正则与 skill-used 是观察信号，不能证明业务通过。原始日志只在本地。
