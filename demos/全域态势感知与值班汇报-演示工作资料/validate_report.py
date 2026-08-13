# -*- coding: utf-8 -*-
"""验证生成的Word文档"""
import os, json
from docx import Document

# 找到docx文件
outdir = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'output')
docx_files = [f for f in os.listdir(outdir) if f.endswith('.docx')]
if not docx_files:
    print('ERROR: no docx found')
    exit(1)

full = os.path.join(outdir, docx_files[0])
d = Document(full)

ps = [p.text for p in d.paragraphs if p.text.strip()]
all_text = ' '.join(ps)

checks = [
    '突发事件处置核查报告',
    '信息截止时间',
    '已报事实',
    '待核线索',
    '资源保障核查',
    '无法判断',
    '核实事项',
    '核心结论',
    '演练样本',
]

results = {
    'file': docx_files[0],
    'size_bytes': os.path.getsize(full),
    'paragraphs': len(ps),
    'tables': len(d.tables),
    'checks': []
}

for k in checks:
    ok = k in all_text
    results['checks'].append({'keyword': k, 'found': ok})
    print(f'  {"[OK]" if ok else "[MISS]"} {k}')

print(f'\n{results["paragraphs"]} paragraphs, {results["tables"]} tables, {results["size_bytes"]} bytes')

jp = os.path.join(outdir, 'validate_result.json')
with open(jp, 'w', encoding='utf-8') as jf:
    json.dump(results, jf, ensure_ascii=False, indent=2)
print(f'validation result saved to {jp}')
