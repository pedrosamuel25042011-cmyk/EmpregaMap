$ErrorActionPreference = 'Stop'

$srcFile = (Resolve-Path (Join-Path $PSScriptRoot '..\server\Program.cs')).Path
$rootDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$code = Get-Content -Path $srcFile -Raw -Encoding UTF8

Add-Type -TypeDefinition $code -ReferencedAssemblies @(
    'System.dll',
    'System.Core.dll',
    'System.Net.Http.dll',
    'System.Web.dll',
    'System.Web.Extensions.dll'
)

[EmpregaMap.Server.Program]::BaseDirOverride = $rootDir
[EmpregaMap.Server.Program]::StartBackground(3012)

$base = 'http://127.0.0.1:3012'
$ready = $false
$lastErr = ''
for ($i = 0; $i -lt 25; $i++) {
    Start-Sleep -Milliseconds 300
    try {
        $h = Invoke-RestMethod -Uri "$base/api/health" -TimeoutSec 2
        if ($h.status -eq 'ok') { $ready = $true; break }
    } catch {
        $lastErr = $_.Exception.Message
    }
}
if (-not $ready) {
    [EmpregaMap.Server.Program]::StopServer()
    throw "Servidor nao respondeu: $lastErr"
}

try {
    $html = Invoke-WebRequest -Uri $base -UseBasicParsing
    Write-Host "GET / status:" $html.StatusCode "bytes:" $html.Content.Length

    $health = Invoke-RestMethod -Uri "$base/api/health"
    Write-Host "Health:" $health.status

    $comps = Invoke-RestMethod -Uri "$base/api/companies"
    Write-Host "Approved companies seeded:" $comps.total

    $candLogin = Invoke-RestMethod -Uri "$base/api/auth/login" -Method Post -ContentType 'application/json' -Body (@{email='candidato@empregamap.com.br';password='Candidato@2026'} | ConvertTo-Json)
    Write-Host "Candidate login OK:" $candLogin.user.fullName

    $hrLogin = Invoke-RestMethod -Uri "$base/api/auth/login" -Method Post -ContentType 'application/json' -Body (@{email='rh@techpiaui.com.br';password='Empresa@2026'} | ConvertTo-Json)
    Write-Host "HR login OK:" $hrLogin.user.fullName

    $b2b = Invoke-RestMethod -Uri "$base/api/b2b/analytics" -Headers @{Authorization=("Bearer " + $hrLogin.token)}
    Write-Host "B2B analytics units:" $b2b.units.Count "5km candidates:" $b2b.units[0].candidatesWithin5km

    $admLogin = Invoke-RestMethod -Uri "$base/api/auth/login" -Method Post -ContentType 'application/json' -Body (@{email='admin@empregamap.com.br';password='Admin@2026'} | ConvertTo-Json)
    $mod = Invoke-RestMethod -Uri "$base/api/admin/moderation" -Headers @{Authorization=("Bearer " + $admLogin.token)}
    Write-Host "Admin 48h queue items:" $mod.queue.Count

    $cep = Invoke-RestMethod -Uri "$base/api/geocode/cep?cep=64049510"
    Write-Host "CEP resolved:" $cep.cep $cep.neighborhood $cep.city

    $pubCfg = Invoke-RestMethod -Uri "$base/api/config/public"
    $pubRaw = ($pubCfg | ConvertTo-Json -Compress)
    if ($pubRaw -match 'supabase|AQ\.Ab8') { throw "Chave privada exposta em /api/config/public!" }
    Write-Host "Public config -> Gemini:" $pubCfg.geminiConfigured "Carto:" $pubCfg.cartoConfigured "GoogleValid:" $pubCfg.googleClientValid

    $supa = Invoke-RestMethod -Uri "$base/api/supabase/status"
    Write-Host "Supabase connected:" $supa.connected "empresas:" $supa.tables.empresas "vagas:" $supa.tables.vagas "comparacoes_ia:" $supa.tables.comparacoes_ia "usuarios_lgpd:" $supa.tables.usuarios_lgpd "localTeresina:" $supa.teresinaLocalCompanies
    if (-not $supa.connected) { throw "Falha na leitura das tabelas Supabase" }

    $tile13 = Invoke-WebRequest -Uri "$base/api/map/tile/light/13/3122/4212.png" -UseBasicParsing
    $tile18 = Invoke-WebRequest -Uri "$base/api/map/tile/light/18/99911/134793.png" -UseBasicParsing
    $tile3 = Invoke-WebRequest -Uri "$base/api/map/tile/light/3/3/4.png" -UseBasicParsing
    Write-Host "Carto Tiles -> z13:" $tile13.RawContentLength "z18:" $tile18.RawContentLength "z3:" $tile3.RawContentLength
    if ($tile13.RawContentLength -lt 5000 -or $tile13.RawContentLength -eq 2049) { throw "Carto tile retornou placeholder/watermark" }
    if ($tile18.RawContentLength -eq 2049 -or $tile3.RawContentLength -eq 2049) { throw "Carto tile em zoom extremo retornou watermark" }

    $aiSt = Invoke-RestMethod -Uri "$base/api/ai/status"
    Write-Host "AI Status configured:" $aiSt.configured "source:" $aiSt.source

    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $cmp = Invoke-RestMethod -Uri "$base/api/ai/compare" -Method Post -ContentType 'application/json' -Body (@{companyIds=@('comp-01','comp-02','comp-04'); userLat=-5.0756; userLng=-42.7924} | ConvertTo-Json)
    $sw.Stop()
    Write-Host "AI Compare winner:" $cmp.winnerName "provider:" $cmp.provider "ms:" $sw.ElapsedMilliseconds

    $reg = Invoke-RestMethod -Uri "$base/api/auth/register" -Method Post -ContentType 'application/json' -Body (@{fullName='Teste LGPD'; email='teste.lgpd@example.com'; password='Teste@2026'; role='candidate'; termsAccepted=$true; lgpdAccepted=$true} | ConvertTo-Json)
    Write-Host "Register OK, needsLocationOnboarding:" $reg.user.needsLocationOnboarding

    $exp = Invoke-RestMethod -Uri "$base/api/me/export" -Headers @{Authorization=("Bearer " + $reg.token)}
    Write-Host "LGPD Export OK:" $exp.legalBasis

    $del = Invoke-RestMethod -Uri "$base/api/me" -Method Delete -Headers @{Authorization=("Bearer " + $reg.token)}
    Write-Host "LGPD Delete OK:" $del.deleted

    $gauth = Invoke-RestMethod -Uri "$base/api/auth/google" -Method Post -ContentType 'application/json' -Body (@{name='Teste Google'; email='teste.google@gmail.com'} | ConvertTo-Json)
    Write-Host "Google OAuth OK:" $gauth.user.authProvider "needsOnboarding:" $gauth.user.needsLocationOnboarding
    Invoke-RestMethod -Uri "$base/api/me" -Method Delete -Headers @{Authorization=("Bearer " + $gauth.token)} | Out-Null

    Write-Host "ALL TESTS PASSED"
}
finally {
    [EmpregaMap.Server.Program]::StopServer()
}
