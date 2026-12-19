# Skill Eval

用同一套 CLI 检查 Skill 结构、导出题面、核对答卷、组织新旧版本盲评。UW 专属的历史兼容逻辑、实作和回退工具仅在 [suites/uw](suites/uw/README.md) 中。只需 Node.js 24，使用内置模块，无需安装依赖。

## 从这里开始

在本目录打开 PowerShell。每次命令会打印一个新建的 `runs/<时间>-<随机后缀>` 目录。运行成功看 `result.json`，格式错误或基线不一致看 `error.json`。运行记录含题面和答卷，默认不纳入版本管理。

~~~powershell
npm test
npm run uw -- quick "$HOME/.agents/skills"
npm run uw -- full "$HOME/.agents/skills"
~~~

快测还原历史评审结果。全量另在独立副本复跑实作。查看输出目录中的 `report.md`。命令均不安装或替换 Skill。框架离线运行，答卷来自已有记录或另行采集，不会自动调用模型。

## 接入另一个 Skill

可复制 [工单分类示例](examples/labels/cases.json)。每条用例有唯一 id、prompt 和可选 fixture。需要盲评时提供 expected，需要自动断言时提供 checks。题面与答案各用一个 UTF-8 JSON 数组。只给答题者发送 prompts.json 和目标版本需要的上下文，两个版本各自使用干净会话。

~~~powershell
$e = "examples/labels"
node cli.cjs check "$e/skill"
node cli.cjs prompts "$e/cases.json"
node cli.cjs eval "$e/cases.json" "$e/b.json"
node cli.cjs pair "$e/cases.json" "$e/a.json" "$e/b.json"
~~~

- **check** 检查 SKILL.md 的 name、description 行、常见 Markdown 相对链接与简单标题锚点，输出文件哈希和 Markdown 字节数。可追加同级 skills 目录解析跨 Skill 链接。省略时列入 externalUnchecked。未实现完整 YAML、Markdown 解析或联网校验。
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

同步返回结果对象，使用 ok 指明自动检查是否通过。详见 [通用评测](lib/cases.cjs) 和 [文件工具](lib/files.cjs)。适配器和实作样本会以本机权限执行代码，只运行可信来源。复制目录用于保护原记录，不提供安全沙箱。
