# Web 迁移技能评测

通用技能 `web-code-move-gated` 的唯一日常入口与合成题库在 agent-devkit 的 `skills/web-code-move-gated/`。此目录只保存通用版的验证记录和后续评测历史。

## 2.0.0 离线验证

[门禁验证记录](gate-2.0.0.json)包含受测文件摘要、运行环境和 5 组脚本测试。临时工程使用包含空格和中文的路径，实际调用 Node 子进程。正常路径测试覆盖预览、扫描、提交证据和完成状态。反例覆盖范围缩水、空范围、遗漏 E2E、文件漏对照、PENDING、零匹配、跳过、候选变化及旧依赖残留。

这批验证只检查脚本是否按预期阻拦或放行。没有对真实应用执行浏览器迁移或业务签收。18 道合成题目前无模型评分。正式答卷和基线由 [skill-eval 归档](../../docs/commands.md#自动归档与回归基线)保存。

## 复验

在评测仓库根目录运行。两个仓库不在同一父目录时将第一行改成实际 DevKit 根目录。只对受信版本运行测试。

~~~powershell
$kit = "../agent-devkit"
$skill = "$kit/skills/web-code-move-gated"
node cli.cjs --stdout check $skill
node cli.cjs --stdout propose $skill 18
node --test "$kit/test/migration.test.mjs"
~~~

第二条只展示方案。模型行为评测需另行确认。门禁脚本实测要使用完整目录。评测器的轻量文档副本不含脚本，模型描述正确不能代替命令实测。实际项目中的凭据、源码与浏览器记录不要纳入公开题库。

## 历史数据边界

原项目的 `suites/sx-web-code-move-gated/` 保留 V1 原始快照、旧题、判据和校准记录。旧目录中的 V2 指评测资产校准轮，与通用技能 2.0.0 的版本号无关。配置格式、范围核对及题面均有变化，旧分数不迁为新基线。原始材料可能含本机路径与项目标识，不随技能导出。
