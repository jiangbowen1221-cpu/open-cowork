from docx import Document
import os, json

input_dir = r'D:\行至\业务BP的文档\7、个BP\空参赵晶项目\open-cowork智能体拉取\open-cowork\demos\售前解决方案材料工作台-演示包\live-workspace\01-主案例-招标材料包\input'
output_dir = r'D:\行至\业务BP的文档\7、个BP\空参赵晶项目\open-cowork智能体拉取\open-cowork\demos\售前解决方案材料工作台-演示包\live-workspace\01-主案例-招标材料包\output'

# Extract 03-技术需求规格书.docx
doc = Document(os.path.join(input_dir, '03-技术需求规格书.docx'))
paras = [p.text for p in doc.paragraphs if p.text.strip()]
# Also get tables
tables = []
for i, table in enumerate(doc.tables):
    trows = []
    for row in table.rows:
        trows.append([cell.text for cell in row.cells])
    tables.append({'table_index': i, 'rows': trows})

result = {'paragraphs': paras, 'tables': tables}
with open(os.path.join(output_dir, '_extracted_03_tech_spec.json'), 'w', encoding='utf-8') as f:
    json.dump(result, f, ensure_ascii=False, indent=2)
print('03 done')

# Extract 05-产品能力手册.docx
doc = Document(os.path.join(input_dir, '05-产品能力手册.docx'))
paras = [p.text for p in doc.paragraphs if p.text.strip()]
tables = []
for i, table in enumerate(doc.tables):
    trows = []
    for row in table.rows:
        trows.append([cell.text for cell in row.cells])
    tables.append({'table_index': i, 'rows': trows})

result = {'paragraphs': paras, 'tables': tables}
with open(os.path.join(output_dir, '_extracted_05_product.json'), 'w', encoding='utf-8') as f:
    json.dump(result, f, ensure_ascii=False, indent=2)
print('05 done')
