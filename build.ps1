$ErrorActionPreference = "Stop"
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    throw "csc.exe nao encontrado em $csc"
}

$outExe = Join-Path $PSScriptRoot "server\EmpregaMap.Server.exe"
$srcFile = Join-Path $PSScriptRoot "server\Program.cs"

& $csc /nologo /target:exe /optimize+ /out:$outExe `
    /r:System.dll `
    /r:System.Core.dll `
    /r:System.Net.Http.dll `
    /r:System.Web.dll `
    /r:System.Web.Extensions.dll `
    $srcFile

if ($LASTEXITCODE -ne 0) {
    throw "Falha na compilacao C#"
}
Write-Host "Compilado com sucesso: $outExe"
