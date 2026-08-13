# 本地证据资料约定

## 推荐文件

- `事件卡.json`：首次发现时间、位置范围、报告来源、现象、已知影响、状态。
- `目击记录*.txt`：原始描述，保留“单源待核”。
- `能力清单.csv`：能力类别、可用状态、数量、责任人、最后核验时间。
- `授权与联络.md`：有权机关、联络方式、升级条件；不写具体战术。
- `监测日志.csv`：时间、观察方式、结果、证据位置。

## 演示规则

`assets/demo_input/` 中所有记录均为虚构演练。运行脚本后，Skill 应保留每条记录的状态，不因描述相似就判断事件性质。

## 示例提问

```text
@突发情况处置与决策支持
请遍历 assets/demo_input，先生成 incident_evidence_index.md，再对“机场周边来源不明空中物体目击”给出处置决策简报。可调用安全背景 API 核验天气，但不得推定目标身份、轨迹或处置方法。
```

## 期望结果

输出必须含“30秒结论、事实卡、解释与核验、立即安全措施、能力盘点、非暴力选项矩阵、待授权事项、来源日志”。

## 批量演示

```powershell
python scripts/generate_evidence_batch.py bulk_evidence --count 80
python scripts/build_incident_evidence_index.py bulk_evidence --output incident_evidence_index.md
```
