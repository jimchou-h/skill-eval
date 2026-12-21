# skill-eval 自评基线 v2

日常入口由 agent-devkit 维护。清单中 `v2.md` 的原始字节只保留在[兼容入口](../../../skills/skill-eval/SKILL.md)，`v1.md` 仍在本目录。两个版本安装前均按原清单核验。无需把 DevKit 后续修改同步到这两份快照。

v2 为当前基线，v1 为上一版。这些编号仅标识 skill-eval 的入口和自评记录，独立于 npm 包版本和 UW 版本。

| 指标 | [v1](v1.json) | [v2](v2.json) |
|---|---:|---:|
| 完整交付 | 27/30 | 30/30 |
| 三轮全过 | 7/10 | 10/10 |
| 命令事件 | 112 | 71 |
| 延迟中位数 | 87.9 秒 | 87.7 秒 |
| P90 延迟 | 119.8 秒 | 156.0 秒 |
| 总 Token | 3,904,030 | 4,011,993 |
| 每次完整交付 Token | 144,594 | 133,733 |

优先采用质量和稳定性更好的 v2。慢请求耗时和总 Token 上升。每题三次独立会话，v2 第三轮因额度不足补跑 8 题。统计覆盖 30 份有效答卷，8 次服务错误没有用量回执，批次时间包含错误等待。

[清单](manifest.json) 固定两个入口快照、逐题记录和复测条件。快照保留仓库定位占位符，安装时写入本机路径。记录中的会话 ID 只存摘要。默认复测按任务和轮次匹配，动态样例路径和匿名配对会重新生成。原始轨迹留在本机 runs 目录。执行 [复测流程](../README.md) 无需读取旧轨迹。

## 全局入口切换

在 skill-eval 仓库根目录执行。切换只替换全局 SKILL.md，CLI 和评测数据保持不变。默认位置为 ~/.codex/skills/skill-eval，设置 CODEX_HOME 时使用该目录。切换前把原文件保存到同一配置根目录的 skill-backups/skill-eval 下。遇到未知内容会停止。

~~~powershell
node scripts/switch-skill.cjs status
node scripts/switch-skill.cjs v1
node scripts/switch-skill.cjs v2
~~~

第二条回退，第三条重新启用新版。按需要选一条，之后开启新的 Codex 会话。
