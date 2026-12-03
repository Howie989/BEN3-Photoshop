param([string]$PythonPath, [ValidateSet('modelscope','huggingface')][string]$ModelSource='modelscope')
$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
$env:PYTHONUTF8 = '1'
$taskRoot = $PSScriptRoot
$log = Join-Path $taskRoot 'install.log'
Start-Transcript -LiteralPath $log -Force | Out-Null
try {
    Write-Host 'BEN3 Photoshop 插件 · 安装与检查' -ForegroundColor Cyan
    Write-Host "模型下载来源：$ModelSource；不启动 ComfyUI，不修改现有 Python 依赖。"
    if (!$PythonPath) {
        $candidates = @((Join-Path $taskRoot 'runtime\python.exe'))
        $candidates += @(Get-Command python.exe -All -ErrorAction SilentlyContinue | ForEach-Object Source)
        foreach ($candidate in ($candidates | Select-Object -Unique)) {
            if (Test-Path -LiteralPath $candidate) {
                & $candidate -W ignore -c 'import torch, transformers, cv2, PIL, huggingface_hub' 2>$null
                if ($LASTEXITCODE -eq 0) { $PythonPath = $candidate; break }
            }
        }
    }
    if (!$PythonPath -or !(Test-Path -LiteralPath $PythonPath)) { throw '没有找到可用的 PyTorch Python。可运行：powershell -ExecutionPolicy Bypass -File .\Install.ps1 -PythonPath "你的python.exe路径"' }
    Write-Host "使用现有推理环境：$PythonPath"
    $ErrorActionPreference = 'Continue'
    & $PythonPath -W ignore (Join-Path $taskRoot 'backend\setup_local.py') --model-source $ModelSource
    $setupExit = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($setupExit -ne 0) { throw '模型准备或真实推理自检失败。没有继续安装面板，详细信息见 install.log。' }
    $extensionRoot = Join-Path $env:APPDATA 'Adobe\CEP\extensions'
    $destination = Join-Path $extensionRoot 'cn.xiaofeng.ben3.panel'
    New-Item -ItemType Directory -Path $extensionRoot -Force | Out-Null
    if (Test-Path -LiteralPath $destination) {
        $backup = Join-Path $taskRoot ('backup\panel-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
        New-Item -ItemType Directory -Path $backup -Force | Out-Null
        Copy-Item -LiteralPath $destination -Destination $backup -Recurse
    }
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $taskRoot 'extension') | Copy-Item -Destination $destination -Recurse -Force
    $key = 'HKCU:\Software\Adobe\CSXS.12'
    $state = Join-Path $taskRoot 'install-state.json'
    if (!(Test-Path -LiteralPath $state)) {
        $oldValue = Get-ItemPropertyValue -LiteralPath $key -Name PlayerDebugMode -ErrorAction SilentlyContinue
        @{ previousDebugMode=$oldValue; extensionPath=$destination } | ConvertTo-Json | Set-Content -LiteralPath $state -Encoding UTF8
    }
    New-Item -Path $key -Force | Out-Null
    New-ItemProperty -LiteralPath $key -Name PlayerDebugMode -PropertyType String -Value '1' -Force | Out-Null
    Write-Host ''
    Write-Host '安装完成；模型真实推理自检已通过。' -ForegroundColor Green
    Write-Host '请重启 Photoshop，然后打开：窗口 → 扩展功能（旧版）→ BEN3 本地抠图。'
    Write-Host '选择一个 RGB 产品图层，点击「一键抠图」。结果为抠图图层及蒙版、灰色填充层、隐藏的原图层。'
    Write-Host '请保留本文件夹：模型与后台程序保存在这里。'
} catch {
    Write-Host ('安装未完成：' + $_.Exception.Message) -ForegroundColor Red
    Write-Host "日志：$log"
    exit 1
} finally { Stop-Transcript | Out-Null }
