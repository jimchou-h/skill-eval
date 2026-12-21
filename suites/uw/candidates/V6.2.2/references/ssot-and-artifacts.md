# 仓库与制品

## 只读探测与初始化

确定仓库根目录与项目约定，按当前阶段检查 OpenSpec。有票时再检查 tracker。`uw 状态` 和其他只读请求只读取配置和已有记录，发现缺项就汇报。未定位到目标仓库时，报告所需的仓库路径。

沿用仓库配置的 OpenSpec。有 CLI 时，以 `openspec status --change <change> --json` 返回的 `planningHome`、`changeRoot` 和制品路径为准。若用户或仓库已指定注册 store，先核实 store 标识，在支持的命令上沿用同一 `--store <id>`。使用已解析的规划根处理制品。目标不明确时先定位，无需在当前目录另行初始化。

只有已获授权且当前写入阶段确实需要时，才初始化 OpenSpec 或修订仓库配置。缺 OpenSpec 时，在确认的仓库根目录执行 `openspec init`，按当前宿主选择项目级配置。需要建立或调整 tracker、triage 标签或领域约定时，参照 `setup-matt-pocock-skills` 的配置步骤。必要配置仍缺失时，说明受影响的阶段和所缺能力，继续当前可独立完成的部分。

## 调用约定

文中的 `/opsx:*` 和 `/to-tickets` 等写法表示工作流入口。优先使用宿主可用的对应具名 skill。宿主无法调用时，读取相应的 `SKILL.md`，仅参照当前步骤需要的规则，通过已配置的工具或已核实的 CLI 完成。实际 shell 命令以 `openspec` 开头，按本机帮助确认命令与参数。

| OpenSpec 入口 | 对应 skill | 在本流程中的用途 |
| --- | --- | --- |
| `/opsx:explore` | `openspec-explore` | 澄清影响行为的决定 |
| `/opsx:propose` | `openspec-propose` | 取 schema、模板和制品生成顺序，起草后回本流程确认范围 |
| `/opsx:apply` | `openspec-apply-change` | 只读取当前 change 的制品路径和实施说明，实施与勾选按[交付与恢复](task-progress.md)进行 |
| `/opsx:verify` | `openspec-verify-change` | 对照最终候选与规格、任务、设计，复用已有验收证据 |
| 规格同步 | `openspec-sync-specs` | 按已获批 delta 更新主规格并核验结果 |
| `/opsx:archive` | `openspec-archive-change` | 严格按[归档前检查](workflow-phases.md#归档前检查)复用归档步骤 |

对已选定的 change 显式传名。共享状态写入沿用仓库的交付路径和用户已有授权。所引用的 skill 不可用但本流程已有相应规则时，按本流程继续。缺少当前路径必需的命令或执行能力时，记录缺口并停在相应门槛。一般制品校验的人工降级见下文。

## 制品约定

- 进行中的规格集中在当前 change 目录。proposal 写目标与非目标，delta spec 写行为，design 放技术决定，tasks 管任务和进度。读取适用的项目约定、`CONTEXT.md`、相关 ADR 和实际代码。已有 PRD 与技术方案沿用为输入。
- 除用户明确要求或仓库约定外，对话、issue、新制品用中文。保留 OpenSpec schema 标题、SHALL/MUST、API、路径和代码标识，既有英文文档保持原语言。
- 对指定 change 执行 `openspec validate <change> --strict`，失败则修正制品后重跑。仅 CLI 不可用且能获得项目实际 schema 时，人工逐项核对，并在[流程记录](workflow-phases.md#流程记录)中写明人工结果和 `validate=skipped`。缺 schema 时报告校验阻塞。
- 规格、设计、实现冲突时，以已确认行为为准。产品确认改变口径后，在当前 change 同步规格、任务、已有原票和期望。实质变化按[一次方案确认](workflow-phases.md#一次方案确认)只补差异。已归档或已合入行为的变更用修正 change 追踪。归档后以仓库主规格为准。

## 规划完成标准

- 用 `openspec-propose` 的实际 schema 和模板。已确认的用户结果优先于相冲突的实现建议。先核对现有入口与约束，必要时用 `openspec-explore` 澄清会改变用户结果的决定。分支规则给出命中与放行样例。批处理用同一批混合正常、边界和无效输入，列出具体输出与失败行号。
- 每项任务包含编号、独立可验的用户或维护路径、涉及层级、依赖、AC 与验证方式。已有行为按[旧行为基线](legacy-impact.md)标明保留与改变的范围。
- 按 schema、仓库和用户要求编写设计。涉及新模块、跨层契约、复杂状态或技术取舍时，给出实际接入点、备选与依据，先用最小样例核实关键假设。记录未决项影响哪些任务。严格校验后进入方案确认。
