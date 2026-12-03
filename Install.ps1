param([string]$PythonPath, [ValidateSet('modelscope','huggingface')][string]$ModelSource='modelscope', [ValidateSet('auto','cpu','cuda')][string]$RuntimeDevice='auto')
$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
$env:PYTHONUTF8 = '1'
$taskRoot = $PSScriptRoot
$log = Join-Path $taskRoot 'install.log'
Start-Transcript -LiteralPath $log -Force | Out-Null
try {
    Write-Host 'BEN3 Photoshop 插件 · 安装与检查' -ForegroundColor Cyan
    Write-Host "模型下载来源：$ModelSource；不启动 ComfyUI，不修改现有 Python 依赖。"
    . (Join-Path $taskRoot 'backend\Ensure-VCRuntime.ps1')
    Ensure-Ben3VCRuntime -Root $taskRoot -AllowDownload
    . (Join-Path $taskRoot 'backend\PythonEnvironment.ps1')
    $pythonVerified = $false
    if (!$PythonPath -and $env:BEN3_PYTHON) { $PythonPath = $env:BEN3_PYTHON }
    if (!$PythonPath) {
        $candidates = @((Join-Path $taskRoot 'runtime\python.exe'), (Join-Path $taskRoot '.venv\Scripts\python.exe'))
        $candidates += @(Get-Command python.exe -All -ErrorAction SilentlyContinue | ForEach-Object Source)
        foreach ($candidate in ($candidates | Select-Object -Unique)) {
            Write-Host "检查 Python：$candidate"
            if (Test-Ben3Python -Executable $candidate) { $PythonPath = $candidate; $pythonVerified = $true; break }
            Write-Host '该 Python 缺少推理依赖或无法运行，继续检查下一个。'
        }
    }
    if (!$PythonPath -or (!$pythonVerified -and !(Test-Ben3Python -Executable $PythonPath))) {
        $baseCandidates = @()
        if ($PythonPath) { $baseCandidates += $PythonPath }
        $baseCandidates += @(Get-Command python.exe -All -ErrorAction SilentlyContinue | ForEach-Object Source)
        $basePython = $null
        foreach ($candidate in ($baseCandidates | Select-Object -Unique)) {
            if (Test-Ben3Python -Executable $candidate -BaseOnly) { $basePython = $candidate; break }
        }
        if (!$basePython) { throw '没有找到可创建虚拟环境的 64 位 Python 3.10–3.13。请安装标准 Python（勾选 Add Python to PATH），再重新运行本脚本。' }
        Write-Host "没有现成推理环境，将使用 $basePython 在本项目 .venv 内安装依赖。"
        $ErrorActionPreference = 'Continue'
        & $basePython -W ignore (Join-Path $taskRoot 'backend\bootstrap_runtime.py') --device $RuntimeDevice
        $bootstrapExit = $LASTEXITCODE
        $ErrorActionPreference = 'Stop'
        if ($bootstrapExit -ne 0) { throw '专用环境配置失败，请查看上方完整 pip 错误和 install.log。重新运行可复用已下载的 pip 缓存；网络下载仍需能访问 PyPI / PyTorch 官方源。' }
        $PythonPath = Join-Path $taskRoot '.venv\Scripts\python.exe'
        if (!(Test-Ben3Python -Executable $PythonPath)) { throw '专用环境依赖验证失败，请查看 install.log。' }
    }
    Write-Host "使用现有推理环境：$PythonPath"
    $inferenceDevice = 'auto'
    if ($RuntimeDevice -eq 'cpu') { $inferenceDevice = 'cpu' }
    $ErrorActionPreference = 'Continue'
    & $PythonPath -W ignore (Join-Path $taskRoot 'backend\setup_local.py') --model-source $ModelSource --device $inferenceDevice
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
