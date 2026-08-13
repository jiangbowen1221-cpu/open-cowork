---
name: "ui-structure-check"
description: "Interface structure test: verifies window title, menu bar, and core UI elements. Uses PowerShell Win32 API to enumerate visible windows, checks process hierarch"
---

# Purpose

Interface structure test: verifies window title, menu bar, and core UI elements. Uses PowerShell Win32 API to enumerate visible windows, checks process hierarch

# When to Use

Use this skill when the user asks for work related to ui-structure-check.

# Workflow

# ui_structure_check — Interface Structure Verification Tool

## When to Use
When evidenceLocator is `tool: ui_structure_check` and the system requires verification of window title, menu bar, and core UI elements.

## Procedure
1. Run PowerShell Win32 API to enumerate foreground and electron windows:
```
powershell.exe -NoProfile -ExecutionPolicy Bypass -File get_windows.ps1
```
2. Verify Aladdin processes are running: `aladin --start`
3. Take a screenshot via MCP GUI_Operate screenshot_for_display tool
4. Read the screenshot to confirm visible UI (no black screen)

## Required PowerShell Script (get_windows.ps1)
```
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public class WinApi {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")]
    public static extern int GetWindowTextLength(IntPtr hWnd);
}
'@
Write-Host "=== Foreground Window ==="
$hwnd = [WinApi]::GetForegroundWindow()
$len = [WinApi]::GetWindowTextLength($hwnd)
$sb = New-Object System.Text.StringBuilder($len + 1)
[WinApi]::GetWindowText($hwnd, $sb, $sb.Capacity)
Write-Host "  Title: [$($sb.ToString())]"
Write-Host ""
Write-Host "=== Electron Process Windows ==="
Get-Process -Name "electron*" -ErrorAction SilentlyContinue | ForEach-Object {
    $w = $_.MainWindowHandle
    if ($w -ne [IntPtr]::Zero -and $w -ne 0) {
        $wlen = [WinApi]::GetWindowTextLength($w)
        if ($wlen -gt 0) {
            $wsb = New-Object System.Text.StringBuilder($wlen + 1)
            [WinApi]::GetWindowText($w, $wsb, $wsb.Capacity)
            Write-Host "  PID=$($_.Id) Window='$($wsb.ToString())'"
        }
    }
}
```

## Output Format
Report must list:
- Window title (foreground)
- All electron window titles with PIDs
- Process count and main PID
- Screenshot confirmation (file path, readable)
- Conclusion: window title, menu bar, and core elements verified

# Output Requirements

- Follow the SOP above before answering.
- Ask only for missing information that is required to complete the task.
- Keep outputs structured, auditable, and easy for a business user to review.
