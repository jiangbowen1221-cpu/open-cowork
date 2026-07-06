!macro customCheckAppRunning
  ; Kill the entire process tree before install/upgrade.
  ; /T = kill child processes (node.exe, MCP servers), /F = force
  ; Only during install pass; uninstaller pass is a no-op.
  !ifndef BUILD_UNINSTALLER
  nsExec::Exec 'taskkill /T /F /IM "阿拉丁智能系统.exe"'
  Pop $R0
  nsExec::Exec 'taskkill /T /F /IM "驭马智能体.exe"'
  Pop $R0
  ; Kill orphaned node.exe from install directory via PowerShell (wmic deprecated on Win 11)
  ; $$ escapes dollar sign in NSIS so PowerShell receives $_ correctly
  nsExec::Exec 'powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $$_.Name -eq ''node.exe'' -and ($$_.ExecutablePath -like ''*阿拉丁智能系统*'' -or $$_.ExecutablePath -like ''*驭马智能体*'') } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"'
  Pop $R0
  ; Wait for processes to exit and release file locks
  Sleep 3000
  !endif
!macroend

Function YumaAgentRemoveLegacyDesktopShortcuts
  DetailPrint `Removing stale desktop shortcut entries for older 驭马智能体 builds`

  ; This runs after electron-builder creates the new shortcut. Keep the shortcut
  ; that points at the current $INSTDIR app, and remove stale shortcuts that still
  ; point at old unpacked yuma-agent folders or the old executable names.
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$$ErrorActionPreference = ''SilentlyContinue''; $$current = [IO.Path]::GetFullPath(''$INSTDIR\${APP_EXECUTABLE_FILENAME}''); $$desktopDirs = @([Environment]::GetFolderPath(''Desktop''), [Environment]::GetFolderPath(''CommonDesktopDirectory'')) | Where-Object { $$_ -and (Test-Path -LiteralPath $$_) } | Select-Object -Unique; $$shell = New-Object -ComObject WScript.Shell; foreach ($$dir in $$desktopDirs) { Get-ChildItem -LiteralPath $$dir -Filter ''*.lnk'' -ErrorAction SilentlyContinue | ForEach-Object { try { $$shortcut = $$shell.CreateShortcut($$_.FullName); $$target = [Environment]::ExpandEnvironmentVariables([string]$$shortcut.TargetPath); if (-not $$target) { return }; $$full = [IO.Path]::GetFullPath($$target); $$file = [IO.Path]::GetFileName($$full); $$parent = [IO.Path]::GetFileName([IO.Path]::GetDirectoryName($$full)); if (($$full -ne $$current) -and (($$file -in @(''驭马智能体.exe'', ''阿拉丁智能系统.exe'')) -or ($$parent -ieq ''yuma-agent''))) { Write-Output (''Removing stale desktop shortcut: '' + $$_.FullName + '' -> '' + $$full); Remove-Item -LiteralPath $$_.FullName -Force -ErrorAction SilentlyContinue } } catch { } } }"'
  Pop $R0
FunctionEnd

!macro customInstall
  Call YumaAgentRemoveLegacyDesktopShortcuts
!macroend

Function YumaAgentShowLegacyUninstallHelp
  Exch $0
  DetailPrint `Legacy 驭马智能体 uninstall failed: $0`

  ; ── installer pass (BUILD_UNINSTALLER is NOT defined) ──────────────
  !ifndef BUILD_UNINSTALLER
    MessageBox MB_OK|MB_ICONEXCLAMATION "阿拉丁智能系统 could not remove the previously installed version.$\r$\n$\r$\nThis usually means the legacy Windows uninstaller is damaged.$\r$\n$\r$\nNext steps:$\r$\n1. Close all 阿拉丁智能系统 / 驭马智能体 windows.$\r$\n2. Run:$\r$\n$EXEDIR\驭马智能体-Legacy-Cleanup.cmd$\r$\n3. Start this installer again.$\r$\n$\r$\nAdd -RemoveAppData to the cleanup tool only if you also want to clear local settings."
  !endif

  ; ── uninstaller pass (BUILD_UNINSTALLER is defined) ────────────────
  !ifdef BUILD_UNINSTALLER
    MessageBox MB_OK|MB_ICONEXCLAMATION "阿拉丁智能系统 could not remove the previously installed version.$\r$\n$\r$\nThis usually means the legacy Windows uninstaller is damaged.$\r$\n$\r$\nPlease close 阿拉丁智能系统 / 驭马智能体, delete:$\r$\n$LOCALAPPDATA\Programs\驭马智能体$\r$\nand then run this installer again.$\r$\n$\r$\nLocal settings may remain in AppData by design."
  !endif

  Pop $0
FunctionEnd

; ─────────────────────────────────────────────────────────────────────
; Uninstall check hooks
; electron-builder calls these when the old-version uninstall returns
; a non-zero exit code.  We show a helpful message instead of the
; default cryptic "uninstall failed" dialog.
; ─────────────────────────────────────────────────────────────────────

!macro customUnInstallCheck
  ${if} $R0 != 0
    Push $R0
    Call YumaAgentShowLegacyUninstallHelp
  ${endif}
!macroend

!macro customUnInstallCheckCurrentUser
  ${if} $R0 != 0
    Push $R0
    Call YumaAgentShowLegacyUninstallHelp
  ${endif}
!macroend
