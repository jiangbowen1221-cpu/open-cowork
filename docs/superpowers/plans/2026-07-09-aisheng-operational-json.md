# 西安爱生作战计划 JSON Skill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a packageable built-in Skill that turns Xi'an Aisheng operational planning inputs into constrained, reviewable JSON.

**Architecture:** Keep the existing Electron app unchanged. Add a self-contained `.claude/skills/aisheng-operational-plan-json` directory with instructions, JSON Schemas, examples, and references so the current skill manager can discover and package it.

**Tech Stack:** Markdown Skill files, JSON Schema draft-07, built-in `.claude/skills` packaging via `electron-builder.yml`.

## Global Constraints

- Do not change main UI or agent runtime in this first step.
- Do not auto-send generated data to real external systems.
- All generated JSON must include missing-field and validation-report sections.
- Do not invent operational facts; mark uncertain or absent data explicitly.

---

### Task 1: Built-In Skill Package

**Files:**
- Create: `.claude/skills/aisheng-operational-plan-json/SKILL.md`
- Create: `.claude/skills/aisheng-operational-plan-json/references/json-generation-rules.md`
- Create: `.claude/skills/aisheng-operational-plan-json/schemas/*.schema.json`
- Create: `.claude/skills/aisheng-operational-plan-json/examples/*.json`

**Interfaces:**
- Consumes: existing `src/main/skills/skills-manager.ts` frontmatter parsing.
- Produces: one valid built-in Skill directory with `name`, `description`, and `category`.

- [x] **Step 1: Write Skill frontmatter and usage rules**

The `SKILL.md` file must begin with valid YAML frontmatter and explain when to use the Skill.

- [x] **Step 2: Add generation rules**

The reference file must define inputs, outputs, extraction rules, equipment-selection rules, missing-field handling, and validation rules.

- [x] **Step 3: Add schemas and examples**

Schemas must cover `operation_plan`, `operation_tasks`, `task_templates`, and the top-level envelope. Examples must be valid JSON.

- [x] **Step 4: Verify discoverability**

Run a script that checks frontmatter and required files.

- [x] **Step 5: Commit**

Commit the Skill package after validation.
