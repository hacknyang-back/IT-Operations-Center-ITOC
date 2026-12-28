# Windows용 문지기의 판단을 시험합니다. 아무것도 설치하거나 보내거나 지우지 않습니다.
#   powershell -ExecutionPolicy Bypass -File scripts\ai\test-guard.ps1
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$source = [IO.File]::ReadAllText((Join-Path $root 'apps/web/public/ai-guard/itoc-guard.ps1'))
# 저장소의 파일에는 BOM이 없습니다. 5.1이 한글을 바로 읽도록 글로 읽어 불러옵니다.
. ([scriptblock]::Create($source)) load
$script:failed = 0
function Assert-Same([string]$What, $Want, $Got) {
    if ("$Want" -ceq "$Got") { return }
    $script:failed++
    Write-Host "FAIL  $What`n      바란 것: $Want`n      나온 것: $Got" -ForegroundColor Red
}

$none = @{ hashes = New-Object 'System.Collections.Generic.HashSet[string]'; names = New-Object 'System.Collections.Generic.HashSet[string]' }
$folder = Join-Path ([IO.Path]::GetTempPath()) ('itoc-guard-test-' + [guid]::NewGuid())
[void][IO.Directory]::CreateDirectory($folder)
$cases = Get-Value (ConvertFrom-JsonText ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'guard-cases.json')))) 'commands'
foreach ($case in $cases) {
    $block = Test-Command $case[0] $folder $none
    Assert-Same $case[0] $case[1] $(if ($block) { $block.reason })
}

# 리눅스, ITOC와 같은 해시가 나와야 합니다.
$skill = Join-Path $folder 'SKILL.md'
[IO.File]::WriteAllText($skill, "# itoc test`n", $Utf8)
Assert-Same '파일 묶음의 해시' '80333a0bc84d04148896d8acbd489cd91833f7aa3b28d484e5b8f6c5e8e1f838' (Get-Bundle $folder).hash
[IO.File]::Delete($skill)
[IO.Directory]::Delete($folder)

# 남의 설정을 읽고 다시 써도 값이 그대로여야 합니다.
$settings = '{"model":"opus","n":1.5,"big":12345678901,"on":true,"none":null,"빈":[],"하나":["a"],"둘":[["x"]],"when":"2026-01-02T03:04:05Z","Keys":{"Count":1,"count":2},"글":"따옴표 \" 역슬래시 \\ 줄\n"}'
$once = ConvertTo-JsonText (ConvertFrom-JsonText $settings)
Assert-Same '설정 다시 쓰기' $settings ([regex]::Replace($once, '\n\s*', '').Replace('": ', '":'))
Assert-Same '토큰 감추고 풀기' 'test-value' (Unprotect-Token (Protect-Token 'test-value'))

Write-Host "PowerShell $($PSVersionTable.PSVersion): $($cases.Count + 3)개 가운데 $script:failed 개 실패"
exit [int]($script:failed -gt 0)
