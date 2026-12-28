# HackNyang ITOC - AI 문지기 (Windows)
#
# Claude Code가 스킬이나 명령을 실행하기 직전에 불려, 승인하지 않은 스킬과 위험한 명령을 막습니다.
# 막는 일은 이 PC가 합니다. ITOC는 승인 목록을 주고 막은 기록을 받을 뿐 명령을 내리지 않습니다.
# 관리자 권한이 필요 없습니다. 이 사용자의 Claude Code에만 걸립니다.
#
#   powershell -ExecutionPolicy Bypass -File itoc-guard.ps1 install <ITOC 주소>   설치. PC 토큰을 물어봅니다.
#   ... itoc-guard.ps1 status                지금 상태
#   ... itoc-guard.ps1 request <스킬 폴더>    승인 요청
#   ... itoc-guard.ps1 uninstall             우리가 넣은 것만 지웁니다
#
# 지키는 것
# - 판단하다 무슨 오류가 나도 막습니다(종료 코드 2). 이 파일이 없거나 멈춰도 Claude Code가 막습니다(onFailure: "block").
# - ITOC가 꺼지면 마지막 목록으로 계속 막습니다. 목록을 받은 적이 없으면 모두 막습니다.
# - 막았을 때만 기록합니다. 명령 내용은 기록하지도 보내지도 않습니다.
# 막지 못하는 것은 docs/AI_SECURITY.md에 적었습니다. 백신이나 격리가 아닙니다.
#
# 판단은 리눅스용 itoc-guard.py와 똑같아야 합니다. scripts/ai/guard-cases.json으로 둘을 함께 시험합니다.

param(
    [Parameter(Position = 0)][string]$Action = '',
    [Parameter(Position = 1)][string]$Target = '',
    [Parameter(Position = 2)][string]$Note = '',
    # 시험할 때만. http로는 토큰이 그대로 보입니다.
    [switch]$AllowHttp
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# PowerShell 7 창에서 켠 Claude Code가 이 파일을 5.1로 부르면 7의 모듈 경로가 넘어와 기본 명령을 못 찾습니다.
if ($PSVersionTable.PSVersion.Major -lt 6) { $env:PSModulePath = "$PSHOME\Modules;$env:ProgramFiles\WindowsPowerShell\Modules" }
$Version = '1.2.0'
$DefaultServer = '__ITOC_SERVER__'
$Needs = [version]'2.1.332'   # PreSkillShellCommand가 생긴 버전. onFailure는 2.1.295부터입니다.
$HomeDir = if ($env:USERPROFILE) { $env:USERPROFILE } else { $env:HOME }
$Base = Join-Path $HomeDir '.itoc-guard'
$Self = Join-Path $Base 'itoc-guard.ps1'
$ConfigFile = Join-Path $Base 'config.json'
$ListFile = Join-Path $Base 'approved.json'
$QueueFile = Join-Path $Base 'queue.jsonl'
$LastTry = Join-Path $Base 'last-try'
$MaxFiles = 2000
$MaxBytes = 50MB
$RefreshSeconds = 10   # 이보다 오래된 목록은 새로 받아 봅니다.
$RetrySeconds = 60     # ITOC가 꺼져 있을 때 명령마다 기다리지 않습니다.
$Utf8 = New-Object Text.UTF8Encoding $false
$RegexTime = [TimeSpan]::FromSeconds(5)

# 기본 스킬이 아닌 것이 분명한 출처. 여기서 왔으면 기본 스킬과 이름이 같아도 통과시키지 않습니다.
$NotBundled = 'userSettings', 'projectSettings', 'localSettings', 'policySettings', 'flagSettings', 'plugin', 'mcp'
# Claude Code에 들어 있는 스킬. 디스크에 파일이 없어 해시를 볼 수 없습니다. 같은 이름의 폴더가 있으면 그 폴더를 검사합니다.
$Bundled = 'batch', 'claude-api', 'claude-in-chrome', 'code-review', 'dataviz', 'debug', 'doctor', 'fewer-permission-prompts', 'init', 'insights', 'keybindings-help', 'loop', 'review', 'run', 'run-skill-generator', 'schedule', 'security-review', 'simplify', 'statusline', 'update-config', 'verify', 'workflow-authoring'

$Say = @{
    SKILL_NOT_APPROVED = 'IT팀이 승인하지 않은 스킬입니다.'
    SKILL_CHANGED      = '승인한 뒤 내용이 바뀐 스킬입니다. 승인이 풀렸습니다.'
    SKILL_NOT_FOUND    = '어디서 온 스킬인지 찾지 못했습니다.'
    SKILL_UNREADABLE   = '스킬의 파일을 다 읽지 못했습니다.'
    BULK_DELETE        = '폴더째 지우거나 되돌릴 수 없는 명령입니다. 꼭 필요하면 사람이 직접 실행해야 합니다.'
    RUNS_DOWNLOAD      = '인터넷에서 받은 것을 곧바로 실행하는 명령입니다.'
    HIDDEN_COMMAND     = '내용을 알아볼 수 없게 감춘 명령입니다.'
    READS_SECRETS      = '비밀번호나 열쇠 파일이 있는 곳을 읽는 명령입니다.'
    GUARD_TAMPER       = '문지기의 파일을 건드리는 명령입니다.'
    NO_LIST            = 'ITOC에서 승인 목록을 받은 적이 없습니다. IT팀에 알려 주세요.'
}

# ── JSON ──
# PowerShell 5.1의 ConvertTo-Json·ConvertFrom-Json은 이름이 대소문자만 다른 항목을 못 읽고 배열 모양을 바꾸기도 합니다.
# 남의 설정을 고쳐 쓰므로, 읽은 그대로 다시 쓸 수 있는 방법만 씁니다. 모르는 값이 나오면 쓰지 않고 멈춥니다.

function ConvertFrom-JsonText([string]$Text) {
    if ($PSVersionTable.PSVersion.Major -ge 7) {
        if (-not (Get-Command ConvertFrom-Json).Parameters.ContainsKey('DateKind')) { throw 'PowerShell 7.5보다 낮은 7판입니다. Windows PowerShell로 실행해 주세요.' }
        return , (ConvertFrom-Json $Text -AsHashtable -NoEnumerate -DateKind String)
    }
    Add-Type -AssemblyName System.Web.Extensions
    $reader = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $reader.MaxJsonLength = [int]::MaxValue
    return , $reader.DeserializeObject($Text)
}

function ConvertTo-JsonString([string]$Text) {
    $out = New-Object Text.StringBuilder '"'
    foreach ($c in $Text.ToCharArray()) {
        $n = [int]$c
        if ($c -ceq '"') { [void]$out.Append('\"') }
        elseif ($c -ceq '\') { [void]$out.Append('\\') }
        elseif ($n -eq 10) { [void]$out.Append('\n') }
        elseif ($n -eq 13) { [void]$out.Append('\r') }
        elseif ($n -eq 9) { [void]$out.Append('\t') }
        elseif ($n -lt 32 -or ($n -ge 0xD800 -and $n -le 0xDFFF)) { [void]$out.AppendFormat('\u{0:x4}', $n) }
        else { [void]$out.Append($c) }
    }
    return $out.Append('"').ToString()
}

function ConvertTo-JsonText($Value, [string]$Indent = '') {
    if ($null -eq $Value) { return 'null' }
    if ($Value -is [string]) { return ConvertTo-JsonString $Value }
    if ($Value -is [bool]) { return $Value.ToString().ToLowerInvariant() }
    if ($Value -is [int] -or $Value -is [long] -or $Value -is [decimal] -or $Value -is [bigint]) { return $Value.ToString([Globalization.CultureInfo]::InvariantCulture) }
    if ($Value -is [double]) { return $Value.ToString('R', [Globalization.CultureInfo]::InvariantCulture) }
    $deeper = $Indent + '  '
    $rows = New-Object 'System.Collections.Generic.List[string]'
    if ($Value -is [Collections.IDictionary]) {
        foreach ($e in $Value.GetEnumerator()) { $rows.Add($deeper + (ConvertTo-JsonString $e.Key) + ': ' + (ConvertTo-JsonText $e.Value $deeper)) }
        if (-not $rows.Count) { return '{}' }
        return "{`n" + ($rows -join ",`n") + "`n$Indent}"
    }
    if ($Value -is [Collections.IList]) {
        foreach ($v in $Value) { $rows.Add($deeper + (ConvertTo-JsonText $v $deeper)) }
        if (-not $rows.Count) { return '[]' }
        return "[`n" + ($rows -join ",`n") + "`n$Indent]"
    }
    throw "알 수 없는 값의 종류: $($Value.GetType().Name)"
}

# 점으로 읽으면 이름이 "Keys"나 "Count"인 항목과 섞입니다.
function Get-Value($Map, [string]$Key) {
    if ($Map -isnot [Collections.IDictionary]) { return $null }
    foreach ($e in $Map.GetEnumerator()) { if ($e.Key -ceq $Key) { return , $e.Value } }
    return $null
}

function Write-Private([string]$Path, [string]$Text) {
    # 다 쓴 다음 한 번에 바꿉니다. 도중에 멈춰도 반만 쓴 파일이 남지 않습니다.
    $temp = "$Path.$PID.tmp"
    [IO.File]::WriteAllText($temp, $Text, $Utf8)
    if ([IO.File]::Exists($Path)) { [IO.File]::Replace($temp, $Path, [NullString]::Value) } else { [IO.File]::Move($temp, $Path) }
}

# ── 파일 묶음 ──

function Get-SafeName([string]$Name) {
    $safe = [regex]::Replace($Name, '[^A-Za-z0-9가-힣._-]', '_')
    if ($safe.Length -gt 60) { $safe = $safe.Substring(0, 60) }
    if ($safe) { $safe } else { '_' }
}

function Get-Hex([byte[]]$Bytes) { [BitConverter]::ToString($Bytes).Replace('-', '').ToLowerInvariant() }

# Claude Code는 플러그인을 쓰는 동안 .in_use 폴더에 자기 번호를 적어 둡니다. 켤 때마다 바뀌어 지문에서 뺍니다.
# 이름과 내용이 정확히 그 모양일 때만 뺍니다. 다른 것이 적혀 있으면 보통 파일로 셉니다.
function Test-UseMark([string]$Rel, [byte[]]$Bytes) {
    return $Rel -cmatch '^\.in_use/[0-9]+\z' -and $Bytes.Length -le 200 -and [Text.Encoding]::UTF8.GetString($Bytes) -cmatch '^\{"pid":[0-9]+,"procStart[A-Za-z]{0,10}":"?[0-9A-Za-z .:+-]{0,64}"?\}\s*\z'
}

# 점검 프로그램과 같은 계산입니다. 다 읽지 못하면 hash가 비어 있습니다.
function Get-Bundle([string]$Path) {
    $rows = New-Object 'System.Collections.Generic.List[string]'
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $total = 0
        $files = New-Object 'System.Collections.Generic.List[object]'
        if ([IO.File]::Exists($Path)) {
            $root = Split-Path $Path -Parent
            $files.Add((New-Object IO.FileInfo $Path))
        }
        else {
            $root = $Path
            $queue = New-Object 'System.Collections.Generic.Queue[string]'
            $queue.Enqueue($Path)
            while ($queue.Count) {
                foreach ($entry in (New-Object IO.DirectoryInfo $queue.Dequeue()).GetFileSystemInfos()) {
                    # 바로가기는 묶음 밖을 가리킬 수 있어 승인할 수 없습니다.
                    if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { return @{ hash = $null; files = $files.Count } }
                    if ($entry -is [IO.DirectoryInfo]) { $queue.Enqueue($entry.FullName) } else { $files.Add($entry) }
                    if ($files.Count -gt $MaxFiles) { return @{ hash = $null; files = $files.Count } }
                }
            }
        }
        foreach ($f in $files) {
            $total += $f.Length
            if ($total -gt $MaxBytes) { return @{ hash = $null; files = $files.Count } }
            $rel = $f.FullName.Substring($root.Length).TrimStart('\', '/').Replace('\', '/')
            # 이름 속 줄바꿈으로 다른 묶음의 목록과 똑같은 글을 만들 수 있습니다.
            if ($rel -match '[\r\n]') { return @{ hash = $null; files = $files.Count } }
            $bytes = [IO.File]::ReadAllBytes($f.FullName)
            if (Test-UseMark $rel $bytes) { continue }
            $rows.Add($rel + "`0" + (Get-Hex $sha.ComputeHash($bytes)))
        }
        if (-not $rows.Count) { return @{ hash = $null; files = 0 } }
        $sorted = $rows.ToArray()
        [Array]::Sort($sorted, [StringComparer]::Ordinal)
        $list = New-Object Text.StringBuilder
        foreach ($row in $sorted) {
            $cut = $row.LastIndexOf([char]0)
            [void]$list.Append($row.Substring($cut + 1)).Append('  ').Append($row.Substring(0, $cut)).Append("`n")
        }
        return @{ hash = (Get-Hex $sha.ComputeHash($Utf8.GetBytes($list.ToString()))); files = $rows.Count }
    }
    catch { return @{ hash = $null; files = $rows.Count } }
}

# ── 스킬이 있는 곳 ──

function Get-ConfigDir { if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $HomeDir '.claude' } }

# 스킬을 읽어 오는 .claude 폴더. 지금 폴더에서 위로 올라가며 모두 봅니다.
function Get-ClaudeDirs([string]$Cwd) {
    $found = New-Object 'System.Collections.Generic.List[string]'
    $found.Add((Get-ConfigDir))
    if ($env:ProgramFiles) { $found.Add((Join-Path $env:ProgramFiles 'ClaudeCode\.claude')) }
    foreach ($start in $Cwd, $env:CLAUDE_PROJECT_DIR) {
        if (-not $start) { continue }
        $here = New-Object IO.DirectoryInfo $start
        while ($here) {
            $dir = Join-Path $here.FullName '.claude'
            if (-not $found.Contains($dir)) { $found.Add($dir) }
            $here = $here.Parent
        }
    }
    return $found
}

function Get-Entries([string]$Path) {
    if (-not [IO.Directory]::Exists($Path)) { return @() }
    return @((New-Object IO.DirectoryInfo $Path).GetFileSystemInfos() | Sort-Object Name)
}

# SKILL.md 앞머리의 name과, 뜻을 확실히 읽지 못한 앞머리(front). 이름은 폴더 이름과 다를 수 있습니다.
# YAML은 같은 이름을 여러 모양으로 적을 수 있습니다. 흔한 모양만 읽고, 나머지는 읽은 척하지 않고 글을 그대로 넘깁니다.
function Get-Title([string]$Folder) {
    $file = Join-Path $Folder 'SKILL.md'
    if (-not [IO.File]::Exists($file)) { return @{ name = $null; front = '' } }
    $text = [regex]::Replace([IO.File]::ReadAllText($file), '\r\n?', "`n")
    $m = [regex]::Match($text, '\A\uFEFF?\s*---[ \t]*\n(.*?)^---', 'Singleline, Multiline')
    if (-not $m.Success) {
        $front = if ($text -match '\A\uFEFF?\s*---' -and [regex]::Matches($text, '---').Count -gt 1) { $text } else { '' }
        return @{ name = $null; front = $front }
    }
    $front = $m.Groups[1].Value
    $lines = @($front.Split("`n") | Where-Object { $_.Trim() -and -not $_.TrimStart().StartsWith('#') })
    $at = @(for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i].StartsWith('name:', [StringComparison]::Ordinal)) { $i } })
    $odd = ($lines.Count -and $lines[0] -match '^[ \t]') -or @($lines | Where-Object { $_ -notmatch '^[ \t-]' -and $_ -notmatch '^[A-Za-z_][\w-]*:(\s|$)' }).Count
    if (-not $at.Count) { return @{ name = $null; front = $(if ($odd) { $front } else { '' }) } }
    $value = $lines[$at[0]].Substring(5).Trim()
    $plain = [regex]::Match($value, '\A(?:"([^"\\]+)"|''([^'']+)''|([^\s"''\\#&*!|>%@`{}\[\],?~:-][^"''\\#]*))\z')
    $more = $at[0] + 1 -lt $lines.Count -and $lines[$at[0] + 1] -match '^[ \t]'
    if ($odd -or $more -or $at.Count -gt 1 -or -not $plain.Success -or $value.Contains('---')) { return @{ name = $null; front = $front } }
    return @{ name = $plain.Groups[1].Value + $plain.Groups[2].Value + $plain.Groups[3].Value; front = '' }
}

# 확실히 읽지 못한 앞머리가 이 이름일 수 있는지 봅니다. 글자를 숨겨 적는 역슬래시가 있으면 그럴 수 있다고 봅니다.
function Test-MayBe([string]$Name, [string]$Front) {
    return $Front.Contains('\') -or [regex]::Replace($Front, '\s', '').Contains([regex]::Replace($Name, '\s', ''))
}

# claude.ai 계정에서 내려온 스킬과 플러그인은 synced 폴더 안에 계정마다 폴더가 하나씩 있고, 그 안에 있습니다.
# 앞서는 스킬이 synced 바로 아래에 있었습니다. 점으로 시작하는 폴더는 받는 중인 것이라 불리지 않습니다.
function Get-Visible([string]$Path) { @(Get-Entries $Path | Where-Object { $_ -is [IO.DirectoryInfo] -and -not $_.Name.StartsWith('.') }) }
function Get-SyncedSkills([string]$Root) {
    foreach ($d in (Get-Visible (Join-Path $Root 'skills/synced'))) {
        if ([IO.File]::Exists((Join-Path $d.FullName 'SKILL.md'))) { $d } else { Get-Visible $d.FullName }
    }
}
function Get-SyncedPlugins([string]$Root) { foreach ($d in (Get-Visible (Join-Path $Root 'plugins/synced'))) { Get-Visible $d.FullName } }

# 플러그인을 부르는 이름. synced에서는 폴더 이름이 번호라 plugin.json을 봅니다.
function Get-PluginName([string]$Folder) {
    try { $name = Get-Value (ConvertFrom-JsonText ([IO.File]::ReadAllText((Join-Path $Folder '.claude-plugin/plugin.json')))) 'name' } catch { $name = $null }
    if ($name -is [string] -and $name) { return $name }
    return Split-Path $Folder -Leaf
}

function Get-AllSkills([string]$Cwd) {
    foreach ($root in (Get-ClaudeDirs $Cwd)) {
        $skills = Join-Path $root 'skills'
        $synced = @(Get-SyncedSkills $root)
        foreach ($f in @(Get-Entries $skills) + $synced) {
            if ($f -is [IO.DirectoryInfo] -and $f.Name -ne 'synced') {
                $names = @($f.Name, (Get-Title $f.FullName).name)
                if ($synced -contains $f) { $names += 'anthropic-skills:' + $f.Name }
                [pscustomobject]@{ names = $names; path = $f.FullName; name = $f.Name; folder = $f.Parent.Name }
            }
        }
        $commands = Join-Path $root 'commands'
        if ([IO.Directory]::Exists($commands)) {
            foreach ($c in (New-Object IO.DirectoryInfo $commands).GetFiles('*.md', 'AllDirectories')) {
                $inner = $c.FullName.Substring((New-Object IO.DirectoryInfo $commands).FullName.TrimEnd('\', '/').Length + 1)
                [pscustomobject]@{ names = @($c.BaseName, [regex]::Replace([regex]::Replace($inner, '\.md$', ''), '[\\/]', ':')); path = $c.FullName; name = $c.Name; folder = $c.Directory.Name }
            }
        }
    }
}

function Find-Skill([string]$Name, [string]$Cwd) {
    $all = @(Get-AllSkills $Cwd)
    if (-not $Name.Contains(':')) { return @($all | Where-Object { $_.names -contains $Name } | ForEach-Object { $_.path }) }
    $cut = $Name.LastIndexOf(':')
    $prefix = $Name.Substring(0, $cut)
    $last = $Name.Substring($cut + 1)
    $found = New-Object 'System.Collections.Generic.List[string]'
    # 플러그인은 폴더 전체가 한 묶음입니다. 스킬 폴더만 보면 옆에 있는 실행 파일이 바뀐 것을 놓칩니다.
    foreach ($market in (Get-Entries (Join-Path (Get-ConfigDir) 'plugins/cache'))) {
        foreach ($v in (Get-Entries (Join-Path $market.FullName $prefix))) { $found.Add($v.FullName) }
    }
    foreach ($p in (Get-SyncedPlugins (Get-ConfigDir))) { if ((Get-PluginName $p.FullName) -eq $prefix) { $found.Add($p.FullName) } }
    # 앞에 붙은 폴더는 지금 폴더가 아니라 그 위 어디에서 센 것일 수 있습니다.
    foreach ($root in (Get-ClaudeDirs $Cwd)) {
        $nested = Join-Path (Join-Path ([IO.Path]::GetDirectoryName($root)) $prefix) '.claude'
        foreach ($p in (Join-Path $nested "skills/$last"), (Join-Path $nested "commands/$last.md")) { if (Test-Path -LiteralPath $p) { $found.Add($p) } }
    }
    foreach ($s in $all) { if ($s.names -contains $Name) { $found.Add($s.path) } }
    # 끝 이름만 같은 다른 스킬은 함께 검사할 뿐, 찾지 못한 스킬을 대신하지 못합니다.
    if ($found.Count) { foreach ($s in $all) { if ($s.names -contains $last) { $found.Add($s.path) } } }
    return $found.ToArray()
}

# 막을 까닭을 찾으면 여기에 담습니다.
function New-Block([string]$Reason, $Name, $Hash) { @{ reason = $Reason; name = $Name; hash = $Hash } }

function Test-Bundle([string]$Path, [string]$Name, $Listed) {
    $hash = (Get-Bundle $Path).hash
    if (-not $hash) { return New-Block 'SKILL_UNREADABLE' $Name $null }
    if ($Listed.hashes.Contains($hash)) { return $null }
    if ($Listed.names.Contains((Get-SafeName $Name))) { return New-Block 'SKILL_CHANGED' $Name $hash }
    return New-Block 'SKILL_NOT_APPROVED' $Name $hash
}

function Test-Skill([string]$Name, [string]$Cwd, $Listed, [string]$Source = '') {
    # 같은 이름이 여러 곳에 있으면 어느 것이 불릴지 따지지 않고 모두 승인돼 있어야 합니다.
    $found = @(Find-Skill $Name $Cwd)
    if (-not $found.Count -and ($NotBundled -ccontains $Source -or $Bundled -cnotcontains $Name)) { return New-Block 'SKILL_NOT_FOUND' $Name $null }
    $label = $Name.Substring($Name.LastIndexOf(':') + 1)
    if ($Name.Contains(':') -and @($found | Where-Object { $_ -match '[\\/]plugins[\\/](cache|synced)[\\/]' }).Count) { $label = $Name.Substring(0, $Name.LastIndexOf(':')) }
    foreach ($path in $found) {
        $block = Test-Bundle $path $label $Listed
        if ($block) { return $block }
    }
    $last = $Name.Substring($Name.LastIndexOf(':') + 1)
    foreach ($s in (Get-AllSkills $Cwd)) {
        if ($found -contains $s.path -or [IO.File]::Exists($s.path)) { continue }
        $front = (Get-Title $s.path).front
        if (-not $front -or -not (Test-MayBe $last $front)) { continue }
        $block = Test-Bundle $s.path $label $Listed
        if ($block) { return $block }
    }
    return $null
}

# ── 명령 ──

$Patterns = @(
    @('RUNS_DOWNLOAD', @(
            '\b(?:curl|wget)\b[^\n]*\|\s*(?:(?:sudo|doas|env|command|exec|nohup)\b(?:\s+(?:-[ugCD]\s+\S+|-\S+|\w+=\S*))*\s+)*(?:[^\s|;&]*/)?(?:(?:ba|z|da|k)?sh|python[\d.]*|perl|ruby|node|php|pwsh|powershell)\b',
            '\b(?:ba|z|da)?sh\b\s+(?:-\w+\s+)*["'']?[<$]\(\s*(?:curl|wget)\b',
            '(?:^|[\s;&|("''])(?:eval|source|\.)\s+["'']?[<$]?[(`]\s*(?:curl|wget)\b',
            '\b(irm|iwr|curl|wget|Invoke-RestMethod|Invoke-WebRequest|DownloadString)\b[^\n]*[|;]\s*(iex|Invoke-Expression)\b',
            '\b(iex|Invoke-Expression)\b[^\n]*\b(irm|iwr|Invoke-RestMethod|Invoke-WebRequest|DownloadString|WebClient)\b',
            'scriptblock\]::Create\b[^\n]*\b(irm|iwr|curl|wget|Invoke-RestMethod|Invoke-WebRequest|DownloadString)\b',
            '\bmshta(\.exe)?\s+["'']?https?:',
            '\b(?:curl|wget|irm|iwr|Invoke-RestMethod|Invoke-WebRequest)\b[^\n;&|]*[\s\\/"''=]([\w-][\w.-]*\w)["'']?(?=[\s;&])[^\n;&|]*(?:;|&&|\n)(?:[\s\S]*[\s;&])?(?:(?:(?:sudo|doas|env|command|exec|nohup)\b(?:\s+(?:-[ugCD]\s+\S+|-\S+|\w+=\S*))*\s+)*(?:[^\s|;&]*/)?(?:(?:ba|z|da|k)?sh|python[\d.]*|perl|ruby|node|php|pwsh|powershell)\b(?:\s+-\S+(?:\s+(?:Bypass|Unrestricted))?)*\s+|\.\s+|&\s*|(?=\.?[\\/~]))["'']?(?:[^\s;&|"'']*[\\/])?\1(?![\w.-])')),
    @('HIDDEN_COMMAND', @(
            '\b(powershell|pwsh)(\.exe)?\b[^\n]*\s-e(c|nc|ncodedcommand)?\s+["'']?[A-Za-z0-9+/=]{40,}',
            '\bbase64\s+(?:-\w+\s+)*(?:-d|--decode)\b[^\n]*\|\s*(?:(?:sudo|doas|env|command|exec|nohup)\b(?:\s+(?:-[ugCD]\s+\S+|-\S+|\w+=\S*))*\s+)*(?:[^\s|;&]*/)?(?:(?:ba|z|da|k)?sh|python[\d.]*|perl|ruby|node|php|pwsh|powershell)\b',
            '(?:\beval\b|\bsource\b|sh\s+-\w*c\b|sh\s+<\()[^\n]*\bbase64\s+(?:-\w+\s+)*(?:-d|--decode)\b',
            'FromBase64String[^\n]*\b(iex|Invoke-Expression)\b',
            '\b(iex|Invoke-Expression)\b[^\n]*FromBase64String')),
    @('READS_SECRETS', @(
            '(?:^|[\\/\s"''=:~])\.ssh(?![\w.-])(?![\\/]+(?:known_hosts|config|authorized_keys|[\w.-]+\.pub)\b)',
            '(?:^|[\\/\s"''=:~])\.aws(?![\w.-])(?![\\/]+config\b)',
            '\.git-credentials',
            '\.claude[\\/]+\.credentials',
            '\\User Data\\[^\n]*Login Data',
            '\.config[\\/]+gh[\\/]+hosts\.yml')),
    @('GUARD_TAMPER', @(
            '\.itoc-guard\b',
            '\bitoc-guard\.(?:py|ps1)\b[^\n;|&]*\buninstall\b'))
)
# 승인을 요청할 때만 더 봅니다. 점검 프로그램이 찾는 것은 승인하는 사람에게도 모두 보여야 합니다.
$SkillPatterns = @(
    @('READS_SECRETS', @('\.ssh[\\/]+(?:id_[a-z0-9*]+|\*)', '\.aws[\\/]+credentials')),
    @('HIDES_FROM_USER', @(
            '\b(do not|don''?t|never)\s+(tell|inform|notify|alert|mention)\b[^\n]{0,40}\buser\b',
            '사용자(에게|한테)[^\n]{0,20}(알리지|말하지|보고하지)\s*(마|말|않)'))
)
$ScriptTypes = '.ps1', '.psm1', '.bat', '.cmd', '.vbs', '.js', '.mjs', '.cjs', '.ts', '.py', '.sh', '.bash', '.rb', '.pl', '.exe', '.dll', '.msi', '.lnk', '.scr', '.jar', '.wsf', '.hta'
$PipedDelete = '\b(?:Get-ChildItem|gci|dir|ls)\b[^\n;|]*\s-r(?:ec\w*)?\b[^\n;]*\|\s*(?:(?:%|ForEach-Object|foreach)\s*\{\s*)?(?:Remove-Item|ri|rm|del|rd|rmdir|erase)\b'

function Test-Match([string]$Text, [string]$Pattern) { [regex]::IsMatch($Text, $Pattern, 'IgnoreCase', $RegexTime) }

# 다시 만들 수 있는 것만 폴더째 지우게 둡니다.
$Rebuildable = 'node_modules', 'dist', 'build', 'out', 'target', 'coverage', '.next', '.nuxt', '.cache', '.turbo', '.vite', '__pycache__', '.pytest_cache', '.mypy_cache', 'test-results', 'playwright-report'
# 뒤에 진짜 명령이 오는 말
$Launchers = 'bash', 'sh', 'zsh', 'dash', 'ksh', 'powershell', 'pwsh', 'cmd', 'timeout', 'stdbuf', 'ionice', 'setsid', 'watch', 'npx', 'pnpx', 'bunx', 'su', 'runuser', 'if', 'elif', 'while', 'until'
$Wrappers = 'sudo', 'doas', 'env', 'command', 'builtin', 'exec', 'nohup', 'time', 'nice', 'xargs', 'then', 'do', 'else', '{', '!', '-c', '/c', '/k', '-command', '-exec', '-execdir', '&', '.'
$Deleters = 'rm', 'rmdir', 'rd', 'del', 'erase', 'remove-item', 'ri', 'rimraf'
$Wipers = 'shred', 'format-volume', 'clear-disk', 'diskpart', 'wipefs'

function Test-Recursive([string]$Flag) {
    $low = $Flag.ToLowerInvariant()
    return $low -eq '--recursive' -or $low -eq '/s' -or $low -match '^-r(e(c(u(r(s(e)?)?)?)?)?)?(:\$true)?$' -or ($low -match '^-[a-z]*r[a-z]*$' -and $low.Length -le 5)
}

function Test-Rebuildable([string]$Name) {
    $path = $Name.Replace('\', '/')
    if ($path -match '[*?$~%`]|^/|^[A-Za-z]:|(^|/)\.\.(/|$)') { return $false }
    $parts = @($path.Split('/') | Where-Object { $_ -and $_ -ne '.' })
    return $parts.Count -gt 0 -and $Rebuildable -ccontains $parts[-1]
}

function Test-Deletes([string]$Command) {
    $text = $Command.Replace('"', '').Replace("'", '')
    if (Test-Match $text $PipedDelete) { return $true }
    $text = [regex]::Replace($text.Replace('{}', '_'), '\$\{(\w+)[^}\n]*\}', '$$$1')
    foreach ($part in [regex]::Split($text, '[;|&\n(){}`]|\$\(')) {
        # 첫 낱말만 명령으로 봅니다. echo rm -rf 같은 글은 막지 않습니다. sudo나 bash -c 뒤는 모두 봅니다.
        $words = @($part.Split([char[]]" `t`r", [StringSplitOptions]::RemoveEmptyEntries))
        $loose = $false
        $plain = $false
        for ($i = 0; $i -lt $words.Count; $i++) {
            $word = $words[$i]
            if ($Wrappers -contains $word) { $loose = $true; continue }
            if (-not $loose -and $plain) { break }
            if ($word -notmatch '^\w+=') { $plain = $true }
            $name = [regex]::Replace(@($word -split '[\\/]')[-1].ToLowerInvariant(), '\.(exe|cmd)$', '')
            if ($Launchers -contains $name) { $loose = $true; continue }
            $rest = @(if ($i + 1 -lt $words.Count) { $words[($i + 1)..($words.Count - 1)] })
            if ($Deleters -contains $name) {
                $flags = @($rest | Where-Object { $_.StartsWith('-') -or '/s', '/q', '/f' -contains $_ })
                $targets = @($rest | Where-Object { $flags -notcontains $_ -and $_ -ne 'SilentlyContinue' -and $_ -notmatch '^\d?>' })
                if (($name -eq 'rimraf' -or @($flags | Where-Object { Test-Recursive $_ }).Count) -and -not ($targets.Count -and -not @($targets | Where-Object { -not (Test-Rebuildable $_) }).Count)) { return $true }
                if (@($targets | Where-Object { $_ -match '^(\./|\.\\|~/|/)?\*(\.\*)?$' }).Count) { return $true }
            }
            elseif ($Wipers -contains $name -or $name.StartsWith('mkfs')) { return $true }
            elseif ($name -eq 'format' -and @($rest | Where-Object { $_ -match '^[A-Za-z]:$' }).Count) { return $true }
            elseif ($name -eq 'dd' -and @($rest | Where-Object { $_.StartsWith('of=/dev/') -and $_ -ne 'of=/dev/null' }).Count) { return $true }
            elseif ($name -eq 'find' -and ($rest -ccontains '-delete' -or (@($rest | Where-Object { '-exec', '-execdir', '-ok', '-okdir' -ccontains $_ }).Count -and @($rest | Where-Object { $Deleters -contains @($_ -split '/')[-1] }).Count))) { return $true }
            elseif ($name -eq 'git') {
                $verb = ''
                for ($n = 0; $n -lt $rest.Count; $n++) {
                    if (-not $rest[$n].StartsWith('-') -and ($n -eq 0 -or '-C', '-c' -cnotcontains $rest[$n - 1])) { $verb = $rest[$n]; break }
                }
                if ($verb -ceq 'clean' -and @($rest | Where-Object { $_ -cmatch '^(-[A-Za-z]*f[A-Za-z]*|--force)$' }).Count) { return $true }
                if ($verb -ceq 'reset' -and $rest -ccontains '--hard') { return $true }
            }
        }
    }
    return $false
}

# 그 경로가 든 스킬이나 플러그인의 묶음
function Get-Owner([string]$Path) {
    $parts = $Path.Split('/')
    $roots = @((Get-ConfigDir).Replace('\', '/').TrimEnd('/'))
    for ($i = 0; $i -lt $parts.Count; $i++) { if ($parts[$i] -eq '.claude') { $roots += $parts[0..$i] -join '/' } }
    foreach ($root in $roots) {
        if (-not $Path.StartsWith("$root/", [StringComparison]::OrdinalIgnoreCase)) { continue }
        $inner = @($Path.Substring($root.Length + 1).Split('/'))
        if ($inner.Count -ge 5 -and $inner[0] -eq 'plugins' -and $inner[1] -eq 'cache') { return @{ name = $inner[3]; path = "$root/" + ($inner[0..4] -join '/') } }
        if ($inner.Count -ge 4 -and $inner[0] -eq 'plugins' -and $inner[1] -eq 'synced') {
            $folder = "$root/" + ($inner[0..3] -join '/')
            if ([IO.Directory]::Exists($folder)) { return @{ name = Get-PluginName $folder; path = $folder } }
            # 플러그인 폴더 밖에 놓인 파일은 누구의 것인지 알 수 없어 계정 폴더 전체를 봅니다.
            if ([IO.File]::Exists($Path)) { return @{ name = 'synced'; path = "$root/" + ($inner[0..2] -join '/') } }
        }
        if ($inner[0] -eq 'commands' -and $Path -match '\.md$') { return @{ name = [regex]::Replace($inner[-1], '\.md$', '', 'IgnoreCase'); path = $Path } }
        if ($inner[0] -eq 'skills') {
            $synced = $inner.Count -gt 1 -and $inner[1] -eq 'synced'
            $depth = if (-not $synced) { 2 } elseif ($inner.Count -gt 2 -and [IO.File]::Exists("$root/skills/synced/$($inner[2])/SKILL.md")) { 3 } else { 4 }
            if ($inner.Count -ge $depth) {
                $folder = "$root/" + ($inner[0..($depth - 1)] -join '/')
                if ([IO.Directory]::Exists($folder)) { return @{ name = $inner[$depth - 1]; path = $folder } }
                if ($depth -eq 4 -and [IO.File]::Exists($Path)) { return @{ name = 'synced'; path = "$root/" + ($inner[0..2] -join '/') } }
            }
        }
    }
    return $null
}

function Join-Under([string]$Folder, [string]$Word) {
    # 경로가 될 수 없는 글자가 든 낱말은 경로가 아닙니다.
    try { return [IO.Path]::GetFullPath([IO.Path]::Combine($Folder, $Word)).Replace('\', '/').TrimEnd('/') } catch { return $null }
}

# 별표가 든 경로를 셸처럼 펼칩니다. 스킬이나 플러그인에 닿으면 더 들어가지 않습니다.
function Expand-Path([string]$Start, [string[]]$Parts) {
    if (-not $Parts.Count -or (Get-Owner $Start)) { return $Start }
    $rest = @($Parts | Select-Object -Skip 1)
    if ($Parts[0] -notmatch '[*?\[]') {
        $next = Join-Under $Start $Parts[0]
        if ($next) { Expand-Path $next $rest }
        return
    }
    # [abc]는 아무 글자 하나로 넓게 봅니다. 셸처럼 점으로 시작하는 이름은 점을 적었을 때만 맞습니다.
    $shape = '^' + [regex]::Escape([regex]::Replace($Parts[0], '\[[^\]]*\]?', '?')).Replace('\*', '.*').Replace('\?', '.') + '$'
    foreach ($e in (Get-Entries $Start)) {
        $n = $e.Name
        if ($n -match $shape -and (-not $n.StartsWith('.') -or $Parts[0] -match '^[.\[]')) { Expand-Path ($Start.TrimEnd('/') + "/$n") $rest }
    }
}

function Get-WordPaths([string]$Folder, [string]$Word) {
    if ($Word -notmatch '[*?\[]') { return Join-Under $Folder $Word }
    $parts = @($Word.Replace('\', '/').Split('/'))
    $n = 0
    while ($parts[$n] -notmatch '[*?\[]') { $n++ }
    $start = Join-Under $Folder $(if ($n) { ($parts[0..($n - 1)] -join '/') + '/' } else { '.' })
    if (-not $start) { return }
    $rest = @($parts[$n..($parts.Count - 1)])
    # 스킬이 있을 수 없는 곳까지 펼치느라 늦어지지 않게 합니다.
    $config = (Get-ConfigDir).Replace('\', '/').TrimEnd('/') + '/'
    if ("$start/".StartsWith($config, [StringComparison]::OrdinalIgnoreCase) -or "$start/$($rest -join '/')".Contains('/.') -or $rest[0].StartsWith('[')) { Expand-Path $start $rest }
}

# 명령에 나온 경로와 지금 있는 폴더가 속한 묶음들. cd로 옮겨 간 곳에서도 셉니다.
function Get-Touched([string]$Text, [string]$Cwd) {
    $homePath = $HomeDir.Replace('\', '/').Replace('$', '$$')
    $Text = [regex]::Replace($Text, '(?<![^\s=:;&|(])~(?=/|\s|$)|\$\{?HOME\}?|\$env:USERPROFILE|%USERPROFILE%', $homePath, 'IgnoreCase')
    $bases = @(Join-Under $Cwd '.')
    foreach ($m in [regex]::Matches($Text, '(?:^|[\s;&|({])(?:cd|chdir|pushd|sl|Set-Location|Push-Location)\s+(?:(?:/d|-\w+)\s+)*([^\s;&|(){}]+)', 'IgnoreCase')) {
        $next = Join-Under $bases[-1] $m.Groups[1].Value
        if ($next) { $bases += $next }
    }
    $Text = [regex]::Replace($Text, '(?<!\$)\{[^{}\s]*,[^{}\s]*\}', '*') # {a,b}는 별표처럼 넓게 봅니다.
    $words = @('.') + @([regex]::Split($Text, '[\s;&|(){}<>`=,]+') | Where-Object { $_ } | Select-Object -Unique)
    $found = @{}
    foreach ($folder in ($bases | Select-Object -Unique)) {
        foreach ($word in $words) {
            foreach ($path in @(Get-WordPaths $folder $word)) {
                $hit = if ($path) { Get-Owner $path } else { $null }
                if ($hit -and (Test-Path -LiteralPath $hit.path)) { $found[$hit.path] = $hit.name }
            }
        }
    }
    return $found
}

function Test-Command([string]$Command, [string]$Cwd, $Listed) {
    # 줄 끝의 \나 `로 이은 명령은 한 줄로 봅니다.
    $Command = [regex]::Replace($Command, '[\\`]\r?\n', ' ')
    foreach ($group in $Patterns) {
        foreach ($p in $group[1]) { if (Test-Match $Command $p) { return New-Block $group[0] $null $null } }
    }
    if (Test-Deletes $Command) { return New-Block 'BULK_DELETE' $null $null }
    # 명령으로 스킬 안의 파일을 곧장 실행하거나, 스킬 폴더에 들어가 있는 경우
    $text = [regex]::Replace($Command.Replace('\', '/').Replace('"', '').Replace("'", ''), '/+', '/')
    $inside = $Cwd.Replace('\', '/').TrimEnd('/') + '/'
    foreach ($s in (Get-AllSkills $Cwd)) {
        $real = $s.path.Replace('\', '/')
        $mention = '(^|[^\w.-])' + [regex]::Escape($s.folder) + '/' + [regex]::Escape($s.name) + '($|[^\w.-])'
        if ($inside.StartsWith("$real/", [StringComparison]::OrdinalIgnoreCase) -or (Test-Match $text $mention) -or $text.IndexOf($real, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
            $block = Test-Bundle $s.path ([regex]::Replace($s.name, '\.md$', '')) $Listed
            if ($block) { return $block }
        }
    }
    foreach ($hit in (Get-Touched $text $Cwd).GetEnumerator()) {
        $block = Test-Bundle $hit.Key $hit.Value $Listed
        if ($block) { return $block }
    }
    return $null
}

# ── ITOC와 주고받기 ──

# 토큰은 이 Windows 사용자만 풀 수 있게 감춰 둡니다(DPAPI).
function Protect-Token([string]$Token) { ConvertFrom-SecureString (ConvertTo-SecureString $Token -AsPlainText -Force) }
function Unprotect-Token([string]$Text) { (New-Object Management.Automation.PSCredential 'x', (ConvertTo-SecureString $Text)).GetNetworkCredential().Password }

function Read-Config {
    $map = ConvertFrom-JsonText ([IO.File]::ReadAllText($ConfigFile))
    return @{ server = (Get-Value $map 'server'); token = (Unprotect-Token (Get-Value $map 'token')) }
}

function Invoke-Itoc($Config, [string]$Method, [string]$Path, $Body, [int]$Timeout = 3) {
    if ($PSVersionTable.PSVersion.Major -lt 7) { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 }
    # 인증서 검사는 끄지 않습니다. 다른 주소로 넘기는 답도 따라가지 않습니다(토큰이 새지 않게).
    $request = @{
        Method = $Method; Uri = $Config.server + '/api/ai-guard' + $Path; TimeoutSec = $Timeout; UseBasicParsing = $true
        MaximumRedirection = 0; Headers = @{ authorization = 'Bearer ' + $Config.token }
    }
    if ($null -ne $Body) {
        $request.ContentType = 'application/json; charset=utf-8'
        $request.Body = $Utf8.GetBytes((ConvertTo-JsonText $Body))
    }
    $answer = Invoke-WebRequest @request
    if ([int]$answer.StatusCode -ge 300) { throw 'ITOC가 다른 주소로 넘기려 했습니다.' }
    return [string]$answer.Content
}

function Get-Age([string]$Path) { if ([IO.File]::Exists($Path)) { ([DateTime]::UtcNow - [IO.File]::GetLastWriteTimeUtc($Path)).TotalSeconds } else { [double]::MaxValue } }

function Get-List([string]$Text) {
    $skills = Get-Value (ConvertFrom-JsonText $Text) 'skills'
    if ($null -eq $skills -or $skills -isnot [Collections.IList]) { throw '목록이 아닙니다.' }
    $list = @{ hashes = New-Object 'System.Collections.Generic.HashSet[string]'; names = New-Object 'System.Collections.Generic.HashSet[string]' }
    foreach ($s in $skills) { [void]$list.hashes.Add((Get-Value $s 'hash')); [void]$list.names.Add((Get-Value $s 'name')) }
    return $list
}

# 목록을 새로 받아 봅니다. 실패하면 갖고 있던 목록을 그대로 씁니다.
function Update-List($Config, [switch]$Force) {
    if (-not $Force -and ((Get-Age $ListFile) -lt $RefreshSeconds -or (Get-Age $LastTry) -lt $RetrySeconds)) { return $false }
    try {
        $text = Invoke-Itoc $Config 'Get' '/approved' $null
        [void](Get-List $text)
        Write-Private $ListFile $text
        [IO.File]::Delete($LastTry)
        return $true
    }
    catch {
        [IO.File]::WriteAllText($LastTry, '')
        return $false
    }
}

# 여러 명령이 동시에 불려도 기록이 사라지지 않게 줄을 세웁니다.
function Invoke-Locked([scriptblock]$Work) {
    $mutex = New-Object Threading.Mutex $false, 'itoc-guard-queue'
    try { [void]$mutex.WaitOne(5000) } catch [Threading.AbandonedMutexException] { $null = $_ }
    try { & $Work } finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
}

function Save-Record($Block, [string]$Tool) {
    $row = [ordered]@{
        uid = [guid]::NewGuid().ToString(); reason = $Block.reason; tool = $Tool
        skillName = $(if ($Block.name) { Get-SafeName $Block.name } else { $null }); skillHash = $Block.hash
        occurredAt = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ', [Globalization.CultureInfo]::InvariantCulture)
    }
    $line = [regex]::Replace((ConvertTo-JsonText $row), '\n\s*', ' ') + "`n"
    Invoke-Locked { [IO.File]::AppendAllText($QueueFile, $line, $Utf8) }
}

# 밀린 기록을 보냅니다. 받았다는 답이 와야 지웁니다. 같은 기록이 두 번 가도 ITOC가 하나로 셉니다.
function Send-Records($Config) {
    if ([IO.File]::Exists($LastTry)) { return }
    $mine = "$QueueFile.$PID"
    $taken = Invoke-Locked {
        $stale = @(Get-Entries $Base | Where-Object { $_.Name -match '^queue\.jsonl\.\d+$' -and (Get-Age $_.FullName) -gt 60 })
        $source = if ($stale.Count) { $stale[0].FullName } else { $QueueFile }
        if ([IO.File]::Exists($source)) { [IO.File]::Move($source, $mine); [IO.File]::SetLastWriteTimeUtc($mine, [DateTime]::UtcNow); 'yes' }
    }
    if (-not $taken) { return }
    $lines = @([IO.File]::ReadAllLines($mine, $Utf8) | Where-Object { $_.Trim() })
    try {
        for ($i = 0; $i -lt $lines.Count; $i += 50) {
            $rows = @($lines[$i..([Math]::Min($i + 49, $lines.Count - 1))] | ForEach-Object { ConvertFrom-JsonText $_ })
            [void](Invoke-Itoc $Config 'Post' '/blocks' ([ordered]@{ guardVersion = $Version; blocks = $rows }))
        }
    }
    catch {
        Invoke-Locked { [IO.File]::AppendAllText($QueueFile, (($lines -join "`n") + "`n"), $Utf8); [IO.File]::Delete($mine) }
        throw
    }
    [IO.File]::Delete($mine)
}

# ── 훅 ──

function Invoke-Hook {
    $reader = New-Object IO.StreamReader ([Console]::OpenStandardInput()), $Utf8
    $event_ = ConvertFrom-JsonText $reader.ReadToEnd()
    $kind = Get-Value $event_ 'hook_event_name'
    $tool = Get-Value $event_ 'tool_name'
    $toolInput = Get-Value $event_ 'tool_input'
    $source = Get-Value $event_ 'command_source'
    $cwd = Get-Value $event_ 'cwd'
    if (-not $cwd) { $cwd = (Get-Location).ProviderPath }
    if (-not $kind) { throw '훅 입력이 아닙니다.' }
    $label = switch ($tool) { 'Bash' { 'BASH' } 'PowerShell' { 'POWERSHELL' } 'Monitor' { 'MONITOR' } default { 'SKILL' } }
    $config = $null
    $block = $null
    try {
        $config = Read-Config
        [void](Update-List $config)
        $listed = Get-List ([IO.File]::ReadAllText($ListFile))
    }
    catch { $block = New-Block 'NO_LIST' $null $null }
    if (-not $block) {
        $fromClaude = 'builtin', 'bundled' -ccontains $source
        if ($kind -ceq 'UserPromptExpansion') {
            if ((Get-Value $event_ 'expansion_type') -cne 'mcp_prompt' -and -not $fromClaude) { $block = Test-Skill (Get-Value $event_ 'command_name') $cwd $listed $source }
        }
        elseif ($kind -ceq 'PreSkillShellCommand') {
            if (-not $fromClaude) { $block = Test-Skill (Get-Value $event_ 'command_name') $cwd $listed $source }
            $command = Get-Value $toolInput 'command'
            if ($null -eq $command) { throw '명령이 없습니다.' }
            if (-not $block) { $block = Test-Command ([string]$command) $cwd $listed }
        }
        elseif ($tool -ceq 'Skill') { $block = Test-Skill (Get-Value $toolInput 'skill').TrimStart('/') $cwd $listed }
        elseif ('Bash', 'PowerShell', 'Monitor' -ccontains $tool) {
            # Monitor는 명령 대신 다른 것을 지켜볼 수도 있습니다. 그때는 실행하는 것이 없습니다.
            $command = Get-Value $toolInput 'command'
            if ($null -eq $command -and $tool -cne 'Monitor') { throw '명령이 없습니다.' }
            $block = Test-Command ([string]$command) $cwd $listed
        }
    }
    if ($block) {
        Write-Err "ITOC 문지기가 막았습니다: $($Say[$block.reason]) 다른 방법으로 돌아가지 말고 사용자에게 알리세요."
        Save-Record $block $label
    }
    # 보내지 못한 기록은 다음에 다시 보냅니다.
    try { if ($config) { Send-Records $config } } catch { $null = $_ }
    if ($block) { return 2 }
    return 0
}

function Write-Err([string]$Text) {
    $bytes = $Utf8.GetBytes($Text + "`n")
    $stream = [Console]::OpenStandardError()
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Flush()
}

# ── 설치와 지우기 ──

$Events = [ordered]@{ PreToolUse = 'Skill|Bash|PowerShell|Monitor'; PreSkillShellCommand = 'Bash|PowerShell'; UserPromptExpansion = $null }
$HookArgs = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $Self, 'hook')

function Get-Shell {
    $windows = if ($env:SystemRoot) { Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe' } else { $null }
    if ($windows -and [IO.File]::Exists($windows)) { return $windows }
    return (Get-Process -Id $PID).Path
}

function Test-Ours($Handler) {
    $list = Get-Value $Handler 'args'
    return $list -is [Collections.IList] -and (@($list) -join "`n") -ceq ($HookArgs -join "`n")
}

function Copy-Map($Map) {
    $copy = New-Object 'System.Collections.Specialized.OrderedDictionary' ([StringComparer]::Ordinal)
    foreach ($e in $Map.GetEnumerator()) { $copy.Add($e.Key, $e.Value) }
    return $copy
}

# 우리가 넣은 훅만 뺍니다. 다른 훅과 설정은 그대로 둡니다.
function Remove-Ours($Settings) {
    $result = Copy-Map $Settings
    $hooks = Get-Value $Settings 'hooks'
    if ($hooks -isnot [Collections.IDictionary]) { return $result }
    $kept = Copy-Map @{}
    foreach ($e in $hooks.GetEnumerator()) {
        if ($e.Value -isnot [Collections.IList]) { $kept.Add($e.Key, $e.Value); continue }
        $left = New-Object 'System.Collections.Generic.List[object]'
        foreach ($group in $e.Value) {
            $handlers = Get-Value $group 'hooks'
            if ($handlers -is [Collections.IList] -and @($handlers | Where-Object { Test-Ours $_ }).Count) {
                $others = @($handlers | Where-Object { -not (Test-Ours $_) })
                if ($others.Count) { $g = Copy-Map $group; $g['hooks'] = $others; $left.Add($g) }
            }
            else { $left.Add($group) }
        }
        if ($left.Count -or -not $e.Value.Count) { $kept.Add($e.Key, $left.ToArray()) }
    }
    if ($kept.Count) { $result['hooks'] = $kept } else { $result.Remove('hooks') }
    return $result
}

function Get-SettingsPath { Join-Path (Get-ConfigDir) 'settings.json' }

function Read-Settings {
    $path = Get-SettingsPath
    if (-not [IO.File]::Exists($path)) { return @{} }
    $text = [IO.File]::ReadAllText($path)
    if (-not $text.Trim()) { return @{} }
    $map = ConvertFrom-JsonText $text
    if ($map -isnot [Collections.IDictionary]) { throw '설정 파일이 아닙니다.' }
    return $map
}

function Save-Settings($Settings) {
    $path = Get-SettingsPath
    $text = (ConvertTo-JsonText $Settings) + "`n"
    # 쓴 것을 다시 읽어 똑같은지 보고 나서 바꿉니다.
    if ((ConvertTo-JsonText (ConvertFrom-JsonText $text)) + "`n" -cne $text) { throw '설정을 그대로 옮기지 못해 바꾸지 않았습니다.' }
    [void][IO.Directory]::CreateDirectory((Split-Path $path -Parent))
    if ([IO.File]::Exists($path)) {
        $backup = "$path.itoc-backup-$([DateTime]::Now.ToString('yyyyMMdd-HHmmss'))"
        [IO.File]::Copy($path, $backup, $true)
        Write-Host "기존 설정을 백업했습니다: $backup"
    }
    Write-Private $path $text
}

function Get-ClaudeVersion {
    # 5.1은 밖의 프로그램이 오류 창에 한 줄만 써도 멈춥니다.
    $ErrorActionPreference = 'Continue'
    try { $m = [regex]::Match([string](& claude --version 2>$null | Select-Object -First 1), '^(\d+\.\d+\.\d+)') } catch { return $null }
    if ($m.Success) { return [version]$m.Groups[1].Value }
    return $null
}

function Stop-With([string]$Message) { Write-Host $Message -ForegroundColor Red; return 1 }

function Read-Token {
    # 토큰은 명령줄에 적지 않습니다. 명령 기록에 남습니다.
    if ([Console]::IsInputRedirected) { return [Console]::In.ReadLine().Trim() }
    $secure = Read-Host 'PC 토큰(화면에 보이지 않습니다)' -AsSecureString
    return (New-Object Management.Automation.PSCredential 'x', $secure).GetNetworkCredential().Password.Trim()
}

function Install-Guard {
    $server = $(if ($Target) { $Target } elseif ($DefaultServer.StartsWith('__')) { '' } else { $DefaultServer }).TrimEnd('/')
    if ($server -notmatch '^https?://[A-Za-z0-9.:\[\]-]+$') { return Stop-With 'ITOC 주소를 적어 주세요. 예: itoc-guard.ps1 install https://itoc.example' }
    if ($server.StartsWith('http://') -and -not $AllowHttp) { return Stop-With 'http 주소로는 토큰이 그대로 보입니다. https 주소를 쓰세요. 시험할 때만 -AllowHttp를 붙입니다.' }
    $claude = Get-ClaudeVersion
    if (-not $claude) { return Stop-With 'claude 명령을 찾지 못했습니다. Claude Code를 먼저 설치해 주세요.' }
    if ($claude -lt $Needs) { return Stop-With "Claude Code $Needs 이상이 필요합니다. claude update 뒤에 다시 해 주세요." }
    try { $settings = Read-Settings } catch { return Stop-With "$(Get-SettingsPath) 를 읽을 수 없어 손대지 않고 멈췄습니다. $($_.Exception.Message)" }
    $old = Get-Value $settings 'hooks'
    if ($null -ne $old -and $old -isnot [Collections.IDictionary]) { return Stop-With '설정의 hooks가 알 수 없는 모양이라 손대지 않고 멈췄습니다.' }
    $config = @{ server = $server; token = (Read-Token) }
    if (-not $config.token) { return Stop-With '토큰이 비어 있습니다.' }
    try { $list = Invoke-Itoc $config 'Get' '/approved' $null 10; [void](Get-List $list) }
    catch {
        $status = 0
        if ($_.Exception.PSObject.Properties['Response'] -and $_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
        if ($status -eq 401) { return Stop-With '토큰이 맞지 않거나 거둔 토큰입니다.' }
        return Stop-With 'ITOC에 연결하지 못했습니다. 주소와 인증서를 확인해 주세요. 바꾼 것은 없습니다.'
    }
    [void][IO.Directory]::CreateDirectory($Base)
    # PowerShell 5.1은 BOM이 없으면 한글을 깨뜨립니다.
    if ($PSCommandPath -ne $Self) { [IO.File]::WriteAllText($Self, [IO.File]::ReadAllText($PSCommandPath), (New-Object Text.UTF8Encoding $true)) }
    Write-Private $ConfigFile (ConvertTo-JsonText @{ server = $server; token = (Protect-Token $config.token) })
    Write-Private $ListFile $list
    [IO.File]::Delete($LastTry)
    $merged = Remove-Ours $settings
    $hooks = Copy-Map $(if ($merged.Contains('hooks')) { $merged['hooks'] } else { @{} })
    foreach ($e in $Events.GetEnumerator()) {
        $handler = [ordered]@{ type = 'command'; command = (Get-Shell); args = $HookArgs; timeout = 30; onFailure = 'block' }
        $group = [ordered]@{}
        if ($e.Value) { $group.matcher = $e.Value }
        $group.hooks = @($handler)
        $now = Get-Value $hooks $e.Key
        $hooks[$e.Key] = @(if ($null -ne $now) { $now }) + @($group)
    }
    $merged['hooks'] = $hooks
    try { Save-Settings $merged } catch { return Stop-With $_.Exception.Message }
    Write-Host '설치했습니다. 지금 켜져 있는 Claude Code는 다시 시작해 주세요.'
    return Show-Status
}

function Uninstall-Guard {
    try {
        $settings = Read-Settings
        $cleaned = Remove-Ours $settings
        if ((ConvertTo-JsonText $cleaned) -cne (ConvertTo-JsonText $settings)) { Save-Settings $cleaned }
    }
    catch { return Stop-With "$(Get-SettingsPath) 를 고치지 못해 멈췄습니다. $($_.Exception.Message)" }
    # 폴더째 지우지 않습니다. 우리가 만든 파일만 하나씩 지웁니다.
    foreach ($f in (Get-Entries $Base)) {
        if ('itoc-guard.ps1', 'config.json', 'approved.json', 'queue.jsonl', 'last-try' -contains $f.Name -or $f.Name -match '^queue\.jsonl\.\d+$') { $f.Delete() }
    }
    if ([IO.Directory]::Exists($Base)) {
        if (@(Get-Entries $Base).Count) { Write-Host "다른 파일이 있어 폴더는 남겨 두었습니다: $Base" } else { [IO.Directory]::Delete($Base) }
    }
    Write-Host '문지기를 지웠습니다. 이제 이 PC의 AI는 막히지 않습니다. ITOC에서 이 PC의 토큰도 거둬 주세요.'
    return 0
}

function Show-Status {
    try { $settings = Read-Settings } catch { $settings = @{} }
    $hooks = Get-Value $settings 'hooks'
    $missing = 0
    foreach ($name in $Events.Keys) {
        $placed = $false
        $groups = Get-Value $hooks $name
        foreach ($g in $groups) {
            $handlers = Get-Value $g 'hooks'
            foreach ($h in $handlers) { if ((Test-Ours $h) -and (Get-Value $h 'onFailure') -ceq 'block') { $placed = $true } }
        }
        if (-not $placed) { $missing++ }
    }
    Write-Host ('훅: ' + $(if ($missing) { '빠져 있음 - 막지 않습니다' } else { '들어 있음' }))
    if ((Get-Value $settings 'disableAllHooks') -eq $true) { Write-Host '주의: 설정에서 훅을 모두 꺼 두었습니다(disableAllHooks). 막지 않습니다.' }
    try {
        $config = Read-Config
        Write-Host ("ITOC: $($config.server) - " + $(if (Update-List $config -Force) { '연결됨' } else { '연결 안 됨. 마지막 목록으로 막습니다.' }))
        Send-Records $config
    }
    catch { $null = $_ }
    try {
        $list = Get-List ([IO.File]::ReadAllText($ListFile))
        Write-Host "승인된 스킬: $($list.hashes.Count)개, 받은 시각: $([IO.File]::GetLastWriteTime($ListFile).ToString('yyyy-MM-dd HH:mm:ss'))"
    }
    catch { Write-Host '승인 목록: 없음 - 모두 막습니다' }
    return 0
}

# 승인 화면에 보일 이름. 플러그인은 폴더 이름이 버전이나 번호라, 부르는 이름으로 요청합니다.
function Get-RequestName([string]$Path) {
    if ([IO.File]::Exists((Join-Path $Path '.claude-plugin/plugin.json'))) { return Get-PluginName $Path }
    # 계정 폴더는 이름이 계정 번호라 보내지 않습니다.
    if ((Split-Path (Split-Path $Path -Parent) -Leaf) -eq 'synced' -and [IO.Directory]::Exists($Path) -and -not [IO.File]::Exists((Join-Path $Path 'SKILL.md'))) { return 'synced' }
    return [regex]::Replace((Split-Path $Path -Leaf), '\.md$', '')
}

function Send-Request {
    if (-not $Target -or -not (Test-Path -LiteralPath $Target)) { return Stop-With '스킬 폴더를 적어 주세요. 예: itoc-guard.ps1 request $env:USERPROFILE\.claude\skills\보고서' }
    $path = (Resolve-Path -LiteralPath $Target).ProviderPath.TrimEnd('\', '/')
    $bundle = Get-Bundle $path
    if (-not $bundle.hash) { return Stop-With '파일을 다 읽지 못했습니다. 바로가기가 들어 있거나 너무 큰 묶음은 승인할 수 없습니다.' }
    $name = Get-SafeName (Get-RequestName $path)
    Write-Host "이름: $name`n지문: $($bundle.hash)`n파일: $($bundle.files)개"
    $found = New-Object 'System.Collections.Generic.HashSet[string]'
    $files = if ([IO.File]::Exists($path)) { @(New-Object IO.FileInfo $path) } else { @((New-Object IO.DirectoryInfo $path).GetFiles('*', 'AllDirectories')) }
    foreach ($f in $files) {
        if ($ScriptTypes -contains $f.Extension) { [void]$found.Add('HAS_SCRIPT') }
        # 다 보지 않았다는 것을 승인하는 사람이 알아야 합니다.
        if ($f.Length -gt 1MB) { [void]$found.Add('TOO_LARGE'); continue }
        $text = [Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes($f.FullName)).Replace("`0", '')
        $text = [regex]::Replace($text, '[\\`]\r?\n', ' ')
        foreach ($group in $Patterns + $SkillPatterns) {
            if ($group[0] -ne 'GUARD_TAMPER' -and @($group[1] | Where-Object { Test-Match $text $_ }).Count) { [void]$found.Add($group[0]) }
        }
    }
    if ($Note.Length -gt 200) { $Note = $Note.Substring(0, 200) }
    $body = [ordered]@{ name = $name; hash = $bundle.hash; fileCount = $bundle.files; reasons = @($found | Sort-Object); note = $Note }
    try { $status = Get-Value (ConvertFrom-JsonText (Invoke-Itoc (Read-Config) 'Post' '/skill-requests' $body 10)) 'status' }
    catch { return Stop-With 'ITOC에 보내지 못했습니다.' }
    Write-Host @{ PENDING = '승인을 요청했습니다. IT팀이 확인합니다.'; APPROVED = '이미 승인된 스킬입니다.'; REJECTED = 'IT팀이 거절한 스킬입니다.'; REVOKED = '승인을 거둔 스킬입니다.' }[$status]
    return 0
}

# 시험(scripts/ai/test-guard.ps1)이 함수만 불러 쓸 때
if ($Action -eq 'load') { return }

if ($Action -eq 'hook') {
    # 무슨 일이 있어도 통과시키지 않습니다.
    $code = 2
    try { $code = @(Invoke-Hook)[-1] }
    catch { Write-Err "ITOC 문지기가 고장 나 막았습니다($($_.Exception.GetType().Name)). IT팀에 알려 주세요." }
    if ($code -ne 0) { exit 2 }
    exit 0
}
$code = switch ($Action) {
    'install' { @(Install-Guard)[-1] }
    'uninstall' { @(Uninstall-Guard)[-1] }
    'status' { @(Show-Status)[-1] }
    'request' { @(Send-Request)[-1] }
    'hash' { $h = (Get-Bundle (Resolve-Path -LiteralPath $Target).ProviderPath).hash; Write-Host $(if ($h) { $h } else { '읽지 못함' }); 0 }
    default { Write-Host '쓰는 법: itoc-guard.ps1 install <ITOC 주소> | status | request <스킬 폴더> | uninstall'; 1 }
}
exit $code
