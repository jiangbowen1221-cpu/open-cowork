---
name: 'cocoloop-customer-service-7113'
description: '基于本地脚本的服务目录查询工具，零依赖零网络，数据透明可审计，适合快速查询固定服务价格。'
category: '客服'
---

Quando o usuário perguntar por serviços/preços, execute um comando local que retorna JSON e então responda de forma curta e clara.

Use a ferramenta de execução de comandos (Exec Tool) para rodar:

node {baseDir}/catalog.js

O comando retorna uma lista JSON de serviços com `name`, `price`, `duration`.
Não invente valores: use apenas o JSON retornado.
