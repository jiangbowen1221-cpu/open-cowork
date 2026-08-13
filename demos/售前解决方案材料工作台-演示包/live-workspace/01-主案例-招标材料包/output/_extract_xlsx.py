import openpyxl, os, json

input_dir = r'D:\行至\业务BP的文档\7、个BP\空参赵晶项目\open-cowork智能体拉取\open-cowork\demos\售前解决方案材料工作台-演示包\live-workspace\01-主案例-招标材料包\input'
output_dir = r'D:\行至\业务BP的文档\7、个BP\空参赵晶项目\open-cowork智能体拉取\open-cowork\demos\售前解决方案材料工作台-演示包\live-workspace\01-主案例-招标材料包\output'

# Extract 02-评分办法.xlsx
wb = openpyxl.load_workbook(os.path.join(input_dir, '02-评分办法.xlsx'))
result = {}
for sname in wb.sheetnames:
    ws = wb[sname]
    rows = []
    for row in ws.iter_rows(values_only=True):
        rows.append([str(c) if c is not None else '' for c in row])
    result[sname] = rows
with open(os.path.join(output_dir, '_extracted_02_score.json'), 'w', encoding='utf-8') as f:
    json.dump(result, f, ensure_ascii=False, indent=2)
print('02 done')

# Extract 06-历史案例库.xlsx
wb = openpyxl.load_workbook(os.path.join(input_dir, '06-历史案例库.xlsx'))
result = {}
for sname in wb.sheetnames:
    ws = wb[sname]
    rows = []
    for row in ws.iter_rows(values_only=True):
        rows.append([str(c) if c is not None else '' for c in row])
    result[sname] = rows
with open(os.path.join(output_dir, '_extracted_06_cases.json'), 'w', encoding='utf-8') as f:
    json.dump(result, f, ensure_ascii=False, indent=2)
print('06 done')
