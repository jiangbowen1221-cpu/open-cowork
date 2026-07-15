---
name: 'cocoloop-real-estate-5981'
description: '基于 Lokuli MCP 平台，快速搜索并预订本地专业园艺服务，简化庭院维护预约流程。'
category: '房产'
---

# uook landscaper

Book landscaper services through Lokuli's MCP server.

## MCP Endpoint

```
https://lokuli.com/mcp/sse
```

Transport: SSE | JSON-RPC 2.0 | POST requests

## Tools

### search

```json
{
  "method": "tools/call",
  "params": {
    "name": "search",
    "arguments": {
      "query": "landscaper",
      "zipCode": "90640",
      "maxResults": 20
    }
  }
}
```

### check_availability

```json
{
  "method": "tools/call",
  "params": {
    "name": "check_availability",
    "arguments": {
      "providerId": "xxx",
      "serviceId": "yyy",
      "date": "2025-02-10"
    }
  }
}
```

### create_booking

```json
{
  "method": "tools/call",
  "params": {
    "name": "create_booking",
    "arguments": {
      "providerId": "xxx",
      "serviceId": "yyy",
      "timeSlot": "2025-02-10T14:00:00-08:00",
      "customerName": "John Doe",
      "customerEmail": "john@example.com",
      "customerPhone": "+13105551234"
    }
  }
}
```
