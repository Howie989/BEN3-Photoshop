function Test-Ben3Python {
    param([string]$Executable, [switch]$BaseOnly)
    if (!(Test-Path -LiteralPath $Executable -PathType Leaf)) { return $false }
    $process = New-Object System.Diagnostics.Process
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $Executable
    $info.Arguments = '-W ignore -c "import torch, cv2, PIL, huggingface_hub; from transformers import DINOv3ViTConfig,DINOv3ViTModel; from packaging.version import Version; assert Version(torch.__version__.split(''+'' )[0]) >= Version(''2.1'')"'
    if ($BaseOnly) { $info.Arguments = '-W ignore -c "import sys,sysconfig,struct,venv,ensurepip; sys.exit(0 if sys.platform==''win32'' and sysconfig.get_default_scheme()==''nt'' and struct.calcsize(''P'')==8 and (3,10)<=sys.version_info[:2]<=(3,13) else 1)"' }
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.EnvironmentVariables['PYTHONUTF8'] = '1'
    $process.StartInfo = $info
    try {
        $null = $process.Start()
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        if (!$process.WaitForExit(120000)) { $process.Kill(); return $false }
        $null = $stdout.GetAwaiter().GetResult()
        $null = $stderr.GetAwaiter().GetResult()
        return ($process.ExitCode -eq 0)
    } catch { return $false }
    finally { $process.Dispose() }
}
