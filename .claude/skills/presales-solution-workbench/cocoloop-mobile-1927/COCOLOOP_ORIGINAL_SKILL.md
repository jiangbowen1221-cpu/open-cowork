---
name: 'spots'
description: '基于 Google Places API 的网格化地点搜索工具，通过 CLI 实现全面扫描，帮助用户发现常规搜索遗漏的本地商户与隐藏地点。'
metadata:
  clawdbot:
    emoji: 📍
    private: true
category: '移动端'
---

# spots

**Find the hidden gems Google doesn't surface.**

Binary: `~/projects/spots/spots` or `go install github.com/foeken/spots@latest`

## Usage

```bash
# Search by location name
spots "Arnhem Centrum" -r 800 -q "breakfast,brunch" --min-rating 4

# Search by coordinates (share location from Telegram)
spots -c 51.9817,5.9093 -r 500 -q "coffee"

# Get reviews for a place
spots reviews "Koffiebar FRENKIE"

# Export to map
spots "Amsterdam De Pijp" -r 600 -o map --out breakfast.html

# Setup help
spots setup
```

## Options

| Flag            | Description      | Default                                |
| --------------- | ---------------- | -------------------------------------- |
| `-c, --coords`  | lat,lng directly | -                                      |
| `-r, --radius`  | meters           | 500                                    |
| `-q, --query`   | search terms     | breakfast,brunch,ontbijt,café,bakkerij |
| `--min-rating`  | 1-5              | -                                      |
| `--min-reviews` | count            | -                                      |
| `--open-now`    | only open        | false                                  |
| `-o, --output`  | json/csv/map     | json                                   |

## Setup

Needs Google API key with Places API + Geocoding API enabled.

```bash
spots setup  # full instructions
export GOOGLE_PLACES_API_KEY="..."
```

Key stored in 1Password: `op://Echo/Google API Key/credential`

## Source

https://github.com/foeken/spots
