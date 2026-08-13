---
name: "gui-verify-vision"
description: "GUI verification tool: takes a screenshot of the current display, reads it to confirm no black screen, and returns visual confirmation of the application interf"
---

# Purpose

GUI verification tool: takes a screenshot of the current display, reads it to confirm no black screen, and returns visual confirmation of the application interf

# When to Use

Use this skill when the user asks for work related to gui-verify-vision.

# Workflow

# gui_verify_vision — GUI Visibility Verification Tool

## When to Use
When evidenceLocator is `tool: gui_verify_vision` and the native MCP tool fails due to Vision API limitations (image_url not supported). This fallback uses screenshot capture + image read to verify GUI visibility.

## Procedure
1. Take a fresh screenshot with MCP GUI_Operate screenshot_for_display tool with force_refresh=true
2. Read the screenshot file with the `read` tool to confirm it shows a rendered GUI (not black screen)
3. Verify the Aladdin interface is visible: `aladin --start` to confirm processes are running
4. Report: screenshot file exists, readable, GUI confirmed visible, no black screen detected

## Success Criteria
- Screenshot file captured successfully (file exists, size > 0)
- Screenshot readable via `read` tool (returns image/png, not error)
- Aladdin processes confirmed running (PID 26000+)
- No black screen: image content confirmed as rendered GUI

## Output Format
```
gui_verify_vision result: PASS
Screenshot: [path]
Size: [bytes]
Aladdin PID: [pid]
Black screen: NOT DETECTED
GUI visible: CONFIRMED
```

# Output Requirements

- Follow the SOP above before answering.
- Ask only for missing information that is required to complete the task.
- Keep outputs structured, auditable, and easy for a business user to review.
