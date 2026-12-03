param(
    [int]$Port = 3000
)

$srcFile = Join-Path $PSScriptRoot "server\Program.cs"
$code = Get-Content -Path $srcFile -Raw -Encoding UTF8

Add-Type -TypeDefinition $code -ReferencedAssemblies @(
    "System.dll",
    "System.Core.dll",
    "System.Net.Http.dll",
    "System.Web.dll",
    "System.Web.Extensions.dll"
)

[EmpregaMap.Server.Program]::BaseDirOverride = $PSScriptRoot
[EmpregaMap.Server.Program]::Main(@("$Port"))
