<#
.SYNOPSIS
    يجهّز Microsoft VC++ Runtime لـ PyTorch على Windows دون تثبيت نظامي.

.DESCRIPTION
    حزمة torch على Windows تحتاج msvcp140.dll وأخواتها. إذا لم يكن
    VC++ Redistributable مثبتًا على الجهاز، يفشل `import torch` بالخطأ
    WinError 126. هذا السكربت:

      1. يثبّت حزمة `msvc-runtime` داخل الـvenv (لا تحتاج صلاحيات مدير).
      2. ينسخ ملفات runtime إلى `torch/lib` بجوار c10.dll حتى يجدها المُحمّل.

    شغّله مرة واحدة بعد تثبيت `requirements.txt` على Windows.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts/fix-windows-vc-runtime.ps1
#>
param(
    [string]$Venv = (Join-Path $PSScriptRoot "..\.venv")
)

$ErrorActionPreference = "Stop"

$python = Join-Path $Venv "Scripts\python.exe"
if (-not (Test-Path $python)) {
    throw "لم أجد Python داخل الـvenv: $python"
}

Write-Host "تثبيت msvc-runtime داخل الـvenv…"
& $python -m pip install msvc-runtime --disable-pip-version-check
if ($LASTEXITCODE -ne 0) {
    throw "فشل تثبيت msvc-runtime (exit $LASTEXITCODE)"
}

$torchLib = & $python -c "import sysconfig, pathlib; print(pathlib.Path(sysconfig.get_paths()['purelib']) / 'torch' / 'lib')"
if (-not (Test-Path $torchLib)) {
    throw "لم أجد مجلد torch/lib: $torchLib — هل ثبّتت requirements.txt؟"
}

$runtimeDlls = @(
    "msvcp140.dll",
    "msvcp140_1.dll",
    "msvcp140_2.dll",
    "msvcp140_atomic_wait.dll",
    "msvcp140_codecvt_ids.dll",
    "concrt140.dll",
    "vcamp140.dll",
    "vccorlib140.dll",
    "vcomp140.dll",
    "vcruntime140.dll",
    "vcruntime140_1.dll",
    "vcruntime140_threads.dll"
)

$copied = 0
foreach ($name in $runtimeDlls) {
    $source = Join-Path $Venv "Scripts\$name"
    if (Test-Path $source) {
        Copy-Item $source (Join-Path $torchLib $name) -Force
        $copied++
    }
}

Write-Host "نُسخت $copied ملفات runtime إلى: $torchLib"

& $python -c "import torch; print('torch', torch.__version__, 'جاهز')"
if ($LASTEXITCODE -ne 0) {
    throw "لا يزال import torch يفشل. راجع docs/SETUP.md."
}
