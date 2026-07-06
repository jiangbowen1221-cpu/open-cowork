---
name: 'Pdf Extract'
description: '基于系统工具 poppler-utils 的本地 PDF 提取 Skill，将文档转为纯文本供 LLM 处理，数据完全不出本地。'
metadata:
  {
    'openclaw':
      {
        'emoji': '📄',
        'requires': { 'bins': ['pdftotext'] },
        'install':
          [
            {
              'id': 'dnf',
              'kind': 'dnf',
              'package': 'poppler-utils',
              'bins': ['pdftotext'],
              'label': 'Install via dnf',
            },
          ],
      },
  }
category: '文档处理'
---

# PDF Extract

Extract text from PDF files for LLM processing. Uses `pdftotext` from the poppler-utils package to convert PDF documents into plain text.

## Commands

```bash
# Extract all text from a PDF
pdf-extract "document.pdf"

# Extract text from specific pages
pdf-extract "document.pdf" --pages 1-5
```

## Install

```bash
sudo dnf install poppler-utils
```
