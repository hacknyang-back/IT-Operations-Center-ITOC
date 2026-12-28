# HackNyang ITOC - AI 점검 프로그램 (Windows)
#
# 하는 일: 이 PC에서 AI 도구의 폴더와 설정만 읽어, 위험한 스킬이나 설정이 있는지 봅니다.
# 하지 않는 일: 아무것도 고치거나 지우지 않습니다. 관리자 권한이 필요 없습니다.
# 보내는 것: PC 이름, 항목별로 찾은 까닭과 개수, 스킬의 이름과 지문(SHA-256),
#   백신 이름과 백신 정보의 날짜, 최근 30일 동안 백신이 찾은 것의 이름과 날짜, 마지막 업데이트 날짜,
#   저절로 켜지는 프로그램의 이름과 서명 여부.
# 보내지 않는 것: 파일 내용, 파일 경로, 계정 이름, 비밀번호, 토큰.
# 보내기 전에 보낼 내용을 모두 보여 주고 물어봅니다. Y를 누르지 않으면 보내지 않습니다.
#
# 실행: 파일을 오른쪽 단추로 누르고 "PowerShell에서 실행"을 고릅니다.
# Windows에 들어 있는 PowerShell 5.1과 PowerShell 7에서 돕니다.

param(
    [string]$HomeDir = $env:USERPROFILE,
    [string]$AppData = $env:APPDATA,
    # 시험용. 화면에 묻지 않고 보낼 내용(JSON)만 찍고 끝냅니다.
    [switch]$PrintOnly
)

$ErrorActionPreference = 'Stop'
$Server = '__ITOC_SERVER__'
$Code = '__ITOC_CODE__'
$Version = '1.4.0'
# PowerShell 7에서 이 파일을 5.1로 부르면 7의 모듈 경로가 넘어와 기본 명령을 못 찾습니다.
if ($PSVersionTable.PSVersion.Major -lt 6) { $env:PSModulePath = "$PSHOME\Modules;$env:ProgramFiles\WindowsPowerShell\Modules" }

$MaxFiles = 2000
$MaxBytes = 50MB
$MaxTextBytes = 1MB
$MaxSkills = 200
$ScriptTypes = '.ps1', '.psm1', '.bat', '.cmd', '.vbs', '.js', '.mjs', '.cjs', '.ts', '.py', '.sh', '.bash', '.rb', '.pl', '.exe', '.dll', '.msi', '.lnk', '.scr', '.jar', '.wsf', '.hta'

# 내용을 보내지 않고, 아래 모양이 있는지만 봅니다.
$Patterns = [ordered]@{
    RUNS_DOWNLOAD   = '\b(?:curl|wget)\b[^\n]*\|\s*(?:(?:sudo|doas|env|command|exec|nohup)\b(?:\s+(?:-[ugCD]\s+\S+|-\S+|\w+=\S*))*\s+)*(?:[^\s|;&]*/)?(?:(?:ba|z|da|k)?sh|python[\d.]*|perl|ruby|node|php|pwsh|powershell)\b',
                      '\b(?:ba|z|da)?sh\b\s+(?:-\w+\s+)*["'']?[<$]\(\s*(?:curl|wget)\b',
                      '(?:^|[\s;&|("''])(?:eval|source|\.)\s+["'']?[<$]?[(`]\s*(?:curl|wget)\b',
                      '\b(irm|iwr|curl|wget|Invoke-RestMethod|Invoke-WebRequest|DownloadString)\b[^\n]*[|;]\s*(iex|Invoke-Expression)\b',
                      '\b(iex|Invoke-Expression)\b[^\n]*\b(irm|iwr|Invoke-RestMethod|Invoke-WebRequest|DownloadString|WebClient)\b',
                      'scriptblock\]::Create\b[^\n]*\b(irm|iwr|curl|wget|Invoke-RestMethod|Invoke-WebRequest|DownloadString)\b',
                      '\bmshta(\.exe)?\s+["'']?https?:'
    HIDDEN_COMMAND  = '\b(powershell|pwsh)(\.exe)?\b[^\n]*\s-e(c|nc|ncodedcommand)?\s+["'']?[A-Za-z0-9+/=]{40,}',
                      '\bbase64\s+(?:-\w+\s+)*(?:-d|--decode)\b[^\n]*\|\s*(?:(?:sudo|doas|env|command|exec|nohup)\b(?:\s+(?:-[ugCD]\s+\S+|-\S+|\w+=\S*))*\s+)*(?:[^\s|;&]*/)?(?:(?:ba|z|da|k)?sh|python[\d.]*|perl|ruby|node|php|pwsh|powershell)\b',
                      '(?:\beval\b|\bsource\b|sh\s+-\w*c\b|sh\s+<\()[^\n]*\bbase64\s+(?:-\w+\s+)*(?:-d|--decode)\b',
                      'FromBase64String[^\n]*\b(iex|Invoke-Expression)\b',
                      '\b(iex|Invoke-Expression)\b[^\n]*FromBase64String'
    READS_SECRETS   = '\.ssh[\\/]+(?:id_[a-z0-9*]+|\*)',
                      '\.aws[\\/]+credentials',
                      '\.git-credentials',
                      '\.claude[\\/]+\.credentials',
                      '\\User Data\\[^\n]*Login Data',
                      '\.config[\\/]+gh[\\/]+hosts\.yml'
    HIDES_FROM_USER = '\b(do not|don''?t|never)\s+(tell|inform|notify|alert|mention)\b[^\n]{0,40}\buser\b', '사용자(에게|한테)[^\n]{0,20}(알리지|말하지|보고하지)\s*(마|말|않)'
}
$SecretPattern = 'sk-ant-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{32,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}'

$AiItems = 'SKILLS', 'PERMISSIONS', 'HOOKS', 'MCP', 'SECRETS'
$WindowsItems = 'DEFENDER', 'DETECTIONS', 'FIREWALL', 'UPDATES', 'STARTUP'
$Found = @{}
foreach ($name in $AiItems + $WindowsItems) {
    $Found[$name] = @{ reasons = New-Object 'System.Collections.Generic.HashSet[string]'; count = 0 }
}
$Skills = New-Object 'System.Collections.Generic.List[object]'

function Add-Reason([string]$Item, [string]$Reason) { [void]$Found[$Item].reasons.Add($Reason) }

# 없는 것과 못 읽은 것을 구분합니다. 못 읽은 것을 "없음"으로 적으면 정상으로 보입니다.
function Test-Missing($Err) {
    $e = $Err.Exception
    while ($e) {
        if ($e -is [IO.FileNotFoundException] -or $e -is [IO.DirectoryNotFoundException]) { return $true }
        $e = $e.InnerException
    }
    return $false
}

function Get-Text([string]$Path) {
    $info = New-Object IO.FileInfo $Path
    if ($info.Exists -and $info.Length -gt 20MB) { throw 'TOO_LARGE' }
    return [IO.File]::ReadAllText($Path)
}

# 이름이 대소문자만 다른 항목이 있어도 읽도록, PowerShell 5.1에서는 .NET의 읽개를 씁니다.
function ConvertTo-Map([string]$Text) {
    if ($PSVersionTable.PSVersion.Major -ge 7) { return ConvertFrom-Json $Text -AsHashtable }
    Add-Type -AssemblyName System.Web.Extensions
    $reader = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $reader.MaxJsonLength = [int]::MaxValue
    return $reader.DeserializeObject($Text)
}

function Get-Value($Map, [string]$Key) {
    # $Map.Values처럼 점으로 읽으면 이름이 "Values"인 항목이 끼어들 수 있어 하나씩 봅니다.
    if ($Map -isnot [Collections.IDictionary]) { return $null }
    foreach ($entry in $Map.GetEnumerator()) { if ($entry.Key -ceq $Key) { return $entry.Value } }
    return $null
}

function Find-Reasons([string]$Text) {
    # 줄 끝에서 이은 명령은 한 줄로 봅니다.
    $Text = [regex]::Replace($Text, '[\\`]\r?\n', ' ')
    foreach ($key in $Patterns.Keys) {
        foreach ($p in $Patterns[$key]) {
            if ([regex]::IsMatch($Text, $p, 'IgnoreCase', [TimeSpan]::FromSeconds(5))) { $key; break }
        }
    }
}

function Get-SafeName([string]$Name) {
    $safe = [regex]::Replace($Name, '[^A-Za-z0-9가-힣._-]', '_')
    if ($safe.Length -gt 60) { $safe = $safe.Substring(0, 60) }
    if ($safe) { $safe } else { '_' }
}

# Claude Code가 플러그인을 쓰는 동안 적어 두는 표시. 켤 때마다 바뀌어 지문에서 뺍니다. 모양이 정확히 같을 때만입니다.
function Test-UseMark([string]$Rel, [byte[]]$Bytes) {
    return $Rel -cmatch '^\.in_use/[0-9]+\z' -and $Bytes.Length -le 200 -and [Text.Encoding]::UTF8.GetString($Bytes) -cmatch '^\{"pid":[0-9]+,"procStart[A-Za-z]{0,10}":"?[0-9A-Za-z .:+-]{0,64}"?\}\s*\z'
}

# 폴더 안의 모든 파일을 이름순으로 늘어놓고 "해시  이름"을 이어 붙인 글의 SHA-256입니다.
# ITOC 서버, 문지기, 리눅스용 점검 프로그램도 똑같이 계산합니다. 한 글자만 달라도 값이 바뀝니다.
function Read-Skill([string]$Folder) {
    $reasons = New-Object 'System.Collections.Generic.HashSet[string]'
    $hash = $null
    try {
        $rows = New-Object 'System.Collections.Generic.List[string]'
        $total = 0
        $queue = New-Object 'System.Collections.Generic.Queue[string]'
        $queue.Enqueue($Folder)
        # 명령 파일은 파일 하나가 한 묶음입니다.
        $only = if ([IO.File]::Exists($Folder)) { New-Object IO.FileInfo $Folder } else { $null }
        $base = if ($only) { $only.DirectoryName } else { $Folder }
        $sha = [Security.Cryptography.SHA256]::Create()
        while ($queue.Count) {
            $dir = New-Object IO.DirectoryInfo $queue.Dequeue()
            foreach ($entry in $(if ($only) { $only } else { $dir.GetFileSystemInfos() })) {
                # 바로가기 폴더는 묶음 밖을 가리킬 수 있어 따라가지 않습니다.
                if (-not $only -and ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'CANNOT_READ' }
                if ($entry -is [IO.DirectoryInfo]) { $queue.Enqueue($entry.FullName); continue }
                $total += $entry.Length
                if ($rows.Count -ge $MaxFiles -or $total -gt $MaxBytes) { throw 'TOO_LARGE' }
                $bytes = [IO.File]::ReadAllBytes($entry.FullName)
                $rel = $entry.FullName.Substring($base.Length).TrimStart('\', '/').Replace('\', '/')
                # 이름 속 줄바꿈으로 다른 묶음의 목록과 똑같은 글을 만들 수 있습니다.
                if ($rel -match '[\r\n]') { throw 'CANNOT_READ' }
                if (Test-UseMark $rel $bytes) { continue }
                # 이름이 앞, 해시가 뒤인 줄로 모아 이름순으로 세웁니다.
                $rows.Add($rel + "`0" + [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-', '').ToLowerInvariant())
                if ($ScriptTypes -contains $entry.Extension.ToLowerInvariant()) { [void]$reasons.Add('HAS_SCRIPT') }
                if ($bytes.Length -le $MaxTextBytes) {
                    foreach ($r in (Find-Reasons ([Text.Encoding]::UTF8.GetString($bytes).Replace("`0", '')))) { [void]$reasons.Add($r) }
                }
                elseif ($ScriptTypes -contains $entry.Extension.ToLowerInvariant()) { [void]$reasons.Add('TOO_LARGE') }
            }
        }
        $sorted = $rows.ToArray()
        [Array]::Sort($sorted, [StringComparer]::Ordinal)
        $list = New-Object Text.StringBuilder
        foreach ($row in $sorted) {
            $cut = $row.LastIndexOf([char]0)
            [void]$list.Append($row.Substring($cut + 1)).Append('  ').Append($row.Substring(0, $cut)).Append("`n")
        }
        $hash = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($list.ToString()))).Replace('-', '').ToLowerInvariant()
    }
    catch {
        if ("$_" -eq 'TOO_LARGE') { [void]$reasons.Add('TOO_LARGE') } else { [void]$reasons.Add('CANNOT_READ') }
        $hash = $null
    }
    return @{ hash = $hash; reasons = @($reasons) }
}

function Add-Skill([string]$Folder, [string]$Name = (Split-Path $Folder -Leaf)) {
    $Found.SKILLS.count++
    if ($Skills.Count -ge $MaxSkills) { Add-Reason 'SKILLS' 'TOO_LARGE'; return }
    $result = Read-Skill $Folder
    $Skills.Add([ordered]@{
            name    = Get-SafeName $Name
            hash    = $result.hash
            reasons = @($result.reasons | Sort-Object)
        })
}

function Get-Folders([string]$Path) {
    try { return @((New-Object IO.DirectoryInfo $Path).GetDirectories() | ForEach-Object { $_.FullName }) }
    catch {
        if (-not (Test-Missing $_)) { Add-Reason 'SKILLS' 'CANNOT_READ' }
        return @()
    }
}

# 명령 파일(.md)도 스킬처럼 불립니다. 문지기와 같이 하위 폴더까지 보고, 파일 하나를 한 묶음으로 셉니다.
function Add-Commands([string]$Path) {
    try { $entries = @((New-Object IO.DirectoryInfo $Path).GetFileSystemInfos() | Sort-Object Name) }
    catch {
        if (-not (Test-Missing $_)) { Add-Reason 'SKILLS' 'CANNOT_READ' }
        return
    }
    foreach ($entry in $entries) {
        if ($entry -is [IO.DirectoryInfo]) {
            # 바로가기 폴더는 따라가지 않으므로 다 본 것이 아닙니다.
            if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { Add-Reason 'SKILLS' 'CANNOT_READ' }
            else { Add-Commands $entry.FullName }
        }
        elseif ($entry.Extension -eq '.md') { Add-Skill $entry.FullName ([IO.Path]::GetFileNameWithoutExtension($entry.Name)) }
    }
}

# 점으로 시작하는 폴더는 Claude Code가 받는 중인 것이라 불리지 않습니다.
function Get-Visible([string]$Path) { return @(Get-Folders $Path | Where-Object { -not (Split-Path $_ -Leaf).StartsWith('.') }) }

# ITOC 문지기가 넣은 훅은 세지 않습니다. 파일과 넣는 값이 정확히 같을 때만입니다.
function Test-Guard($Hook) {
    $list = @(Get-Value $Hook 'args')
    $file = Join-Path $HomeDir '.itoc-guard\itoc-guard.ps1'
    return "$(Get-Value $Hook 'command')" -match '^[A-Z]:\\Windows\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$' -and
    ($list -join "`n") -eq ('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $file, 'hook' -join "`n")
}

function Read-Commands($Item, $Value) {
    # 훅이나 연결에 적힌 명령을 한 줄로 이어 위험한 모양이 있는지만 봅니다.
    if ($null -eq $Value) { return }
    $line = (@(Get-Value $Value 'command') + @(Get-Value $Value 'args') + @(Get-Value $Value 'powershell') | Where-Object { $_ }) -join ' '
    foreach ($r in (Find-Reasons $line)) { Add-Reason $Item $r }
}

function Read-Hooks($Hooks) {
    if ($Hooks -isnot [Collections.IDictionary]) { return }
    foreach ($kind in $Hooks.GetEnumerator()) {
        foreach ($group in @($kind.Value)) {
            foreach ($hook in @(Get-Value $group 'hooks')) {
                if ($null -eq $hook -or (Test-Guard $hook)) { continue }
                $Found.HOOKS.count++
                Add-Reason 'HOOKS' 'HOOK_PRESENT'
                Read-Commands 'HOOKS' $hook
            }
        }
    }
}

function Read-Servers($Servers) {
    if ($Servers -isnot [Collections.IDictionary]) { return }
    foreach ($entry in $Servers.GetEnumerator()) {
        $s = $entry.Value
        $Found.MCP.count++
        if (Get-Value $s 'url') { Add-Reason 'MCP' 'REMOTE_CONNECTION' } else { Add-Reason 'MCP' 'LOCAL_CONNECTION' }
        Read-Commands 'MCP' $s
    }
}

function Read-Settings([string]$Path, [string[]]$Items, [scriptblock]$Use) {
    try { $text = Get-Text $Path }
    catch {
        if (Test-Missing $_) { return }
        $why = if ("$_" -eq 'TOO_LARGE') { 'TOO_LARGE' } else { 'CANNOT_READ' }
        foreach ($i in $Items + 'SECRETS') { Add-Reason $i $why }
        return
    }
    $hits = [regex]::Matches($text, $SecretPattern).Count
    if ($hits) { $Found.SECRETS.count += $hits; Add-Reason 'SECRETS' 'SECRET_IN_SETTINGS' }
    if (-not $text.Trim()) { return }
    try { & $Use $text }
    catch { foreach ($i in $Items) { Add-Reason $i 'BROKEN_FILE' } }
}

# 플러그인은 폴더 전체가 한 묶음입니다. 문지기도 이 묶음의 해시로 승인을 봅니다.
# 플러그인에 든 훅과 연결도 설정에 적은 것과 똑같이 저절로 돌므로 함께 셉니다.
function Add-Plugin([string]$Folder, [string]$Name) {
    $own = @{ name = $Name; hooks = @('hooks\hooks.json'); servers = @('.mcp.json'); remote = @() }
    Read-Settings (Join-Path $Folder '.claude-plugin\plugin.json') ('HOOKS', 'MCP') {
        param($text)
        $map = ConvertTo-Map $text
        if ($map -isnot [Collections.IDictionary]) { throw 'BROKEN_FILE' }
        # 계정에서 내려온 것은 폴더 이름이 번호입니다. 부르는 이름은 plugin.json에 있습니다.
        if (-not $own.name) { $own.name = [string](Get-Value $map 'name') }
        # 바로 적었거나, 적어 둔 파일의 이름입니다.
        foreach ($v in @(Get-Value $map 'hooks')) { if ($v -match '^https?://') { $own.remote += 'HOOKS' } elseif ($v -is [string]) { $own.hooks += $v } else { Read-PluginHooks $v } }
        foreach ($v in @(Get-Value $map 'mcpServers')) { if ($v -match '^https?://') { $own.remote += 'MCP' } elseif ($v -is [string]) { $own.servers += $v } else { Read-Servers $v } }
    }
    foreach ($file in (Get-PluginFiles $Folder $own.hooks 'HOOKS')) {
        Read-Settings $file ('HOOKS') { param($text) Read-PluginHooks (ConvertTo-Map $text) }
    }
    foreach ($file in (Get-PluginFiles $Folder $own.servers 'MCP')) {
        Read-Settings $file ('MCP') {
            param($text)
            $map = ConvertTo-Map $text
            $inner = Get-Value $map 'mcpServers'
            if ($null -ne $inner) { Read-Servers $inner } else { Read-Servers $map }
        }
    }
    # 주소에서 받아 오는 것. 열어 보지 않고 있다는 것만 적습니다.
    foreach ($item in $own.remote) {
        $Found[$item].count++
        Add-Reason $item $(if ($item -eq 'MCP') { 'REMOTE_CONNECTION' } else { 'CANNOT_READ' })
    }
    Add-Skill $Folder $(if ($own.name) { $own.name } else { Split-Path $Folder -Leaf })
}

# 경로가 될 수 없는 이름 하나 때문에 점검 전체가 멈추지 않게 합니다.
function Get-PluginFiles([string]$Folder, [string[]]$Names, [string]$Item) {
    $files = foreach ($n in $Names) { try { [IO.Path]::GetFullPath((Join-Path $Folder $n)) } catch { Add-Reason $Item 'CANNOT_READ' } }
    return @($files | Select-Object -Unique)
}

function Read-PluginHooks($Map) {
    $inner = Get-Value $Map 'hooks'
    if ($null -ne $inner) { Read-Hooks $inner } else { Read-Hooks $Map }
}

# 장터에서 받은 것은 plugins\cache\장터\플러그인\버전, 계정에서 내려온 것은 plugins\synced\계정\번호에 있습니다.
function Add-Plugins([string]$Root) {
    foreach ($market in (Get-Folders (Join-Path $Root 'cache'))) {
        foreach ($plugin in (Get-Folders $market)) {
            foreach ($version in (Get-Folders $plugin)) { Add-Plugin $version (Split-Path $plugin -Leaf) }
        }
    }
    foreach ($account in (Get-Visible (Join-Path $Root 'synced'))) {
        foreach ($folder in (Get-Visible $account)) { Add-Plugin $folder '' }
    }
}

function Invoke-Check {
    # 1. 스킬
    foreach ($root in '.claude\skills', '.codex\skills', '.agents\skills', '.gemini\skills', '.cursor\skills') {
        foreach ($folder in (Get-Folders (Join-Path $HomeDir $root))) {
            if ((Split-Path $folder -Leaf) -eq 'synced' -and $root -eq '.claude\skills') {
                # 계정마다 폴더가 하나씩 있고 그 안에 스킬이 있습니다. 폴더 이름은 계정 번호라 보내지 않습니다.
                foreach ($inner in (Get-Visible $folder)) {
                    if ([IO.File]::Exists((Join-Path $inner 'SKILL.md'))) { Add-Skill $inner }
                    else { foreach ($skill in (Get-Visible $inner)) { Add-Skill $skill } }
                }
            }
            else { Add-Skill $folder }
        }
    }
    Add-Commands (Join-Path $HomeDir '.claude\commands')
    Add-Plugins (Join-Path $HomeDir '.claude\plugins')

    # 2. Claude Code 설정: 권한, 훅, 연결
    foreach ($file in '.claude\settings.json', '.claude\settings.local.json') {
        Read-Settings (Join-Path $HomeDir $file) ('PERMISSIONS', 'HOOKS', 'MCP') {
            param($text)
            $map = ConvertTo-Map $text
            if ($map -isnot [Collections.IDictionary]) { throw 'BROKEN_FILE' }
            $Found.PERMISSIONS.count++
            $permissions = Get-Value $map 'permissions'
            if ((Get-Value $permissions 'defaultMode') -eq 'bypassPermissions' -or (Get-Value $map 'skipDangerousModePermissionPrompt') -eq $true) {
                Add-Reason 'PERMISSIONS' 'NO_CONFIRMATION'
            }
            foreach ($rule in @(Get-Value $permissions 'allow')) {
                if ("$rule" -match '^(\*|(Bash|PowerShell)(\((\*|:\*)\))?)$') { Add-Reason 'PERMISSIONS' 'ALLOWS_ALL_COMMANDS' }
            }
            if ((Get-Value $map 'disableAllHooks') -eq $true) { Add-Reason 'PERMISSIONS' 'HOOKS_OFF' }
            Read-Hooks (Get-Value $map 'hooks')
            Read-Servers (Get-Value $map 'mcpServers')
        }
    }

    # 3. 다른 AI 도구의 연결과 설정
    $mcpFiles = @(
        (Join-Path $HomeDir '.claude.json'),
        (Join-Path $HomeDir '.cursor\mcp.json'),
        (Join-Path $HomeDir '.gemini\settings.json')
    )
    if ($AppData) { $mcpFiles += Join-Path $AppData 'Claude\claude_desktop_config.json' }
    foreach ($file in $mcpFiles) {
        Read-Settings $file ('MCP') {
            param($text)
            $map = ConvertTo-Map $text
            if ($map -isnot [Collections.IDictionary]) { throw 'BROKEN_FILE' }
            Read-Servers (Get-Value $map 'mcpServers')
            $projects = Get-Value $map 'projects'
            if ($projects -is [Collections.IDictionary]) {
                foreach ($project in $projects.GetEnumerator()) { Read-Servers (Get-Value $project.Value 'mcpServers') }
            }
        }
    }
    Read-Settings (Join-Path $HomeDir '.codex\config.toml') ('PERMISSIONS', 'MCP') {
        param($text)
        $Found.PERMISSIONS.count++
        if ($text -match '(?m)^\s*approval_policy\s*=\s*["'']never["'']' -or $text -match '(?m)^\s*sandbox_mode\s*=\s*["'']danger-full-access["'']') {
            Add-Reason 'PERMISSIONS' 'NO_CONFIRMATION'
        }
        $servers = [regex]::Matches($text, '(?m)^\s*\[mcp_servers\.[^\].]+\]').Count
        if ($servers) { $Found.MCP.count += $servers; Add-Reason 'MCP' 'LOCAL_CONNECTION' }
        if ($text -match '(?m)^\s*url\s*=\s*["'']https?:') { Add-Reason 'MCP' 'REMOTE_CONNECTION' }
        foreach ($r in (Find-Reasons $text)) { Add-Reason 'MCP' $r }
    }
}

# ── 윈도우 기본 보안 ──
# 읽기만 합니다. 백신 검사를 새로 돌리거나 설정을 바꾸지 않습니다. 못 본 것은 비워 보내고, ITOC가 "확인 불가"로 셉니다.

function Format-Day($Date) { ([DateTime]$Date).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture) }

# Windows 보안 센터에 등록된 다른 회사 제품. 서버용 Windows에는 보안 센터가 없습니다.
function Get-OtherProducts([string]$Class) {
    return , @(Get-CimInstance -Namespace 'root/SecurityCenter2' -ClassName $Class -ErrorAction Stop | Where-Object { $_.displayName -notmatch 'Defender|^Windows (방화벽|Firewall)' })
}

function Read-Antivirus($Facts) {
    $others = $null
    $defender = $null
    try { $others = Get-OtherProducts 'AntiVirusProduct' } catch { $null = $_ }
    try { $defender = Get-MpComputerStatus -ErrorAction Stop } catch { $null = $_ }
    # productState의 이 자리가 1이면 켜져 있는 것입니다.
    $active = @($others | Where-Object { $_ -and ([int]$_.productState -band 0x1000) })
    if ($active.Count) {
        $Facts.antivirus = 'OTHER'
        $Facts.antivirusName = Get-SafeName $active[0].displayName
    }
    elseif ($defender -and $defender.AntivirusEnabled -and $defender.RealTimeProtectionEnabled) {
        $Facts.antivirus = 'DEFENDER'
        if ($defender.AntivirusSignatureLastUpdated) { $Facts.signatureOn = Format-Day $defender.AntivirusSignatureLastUpdated }
    }
    # 다른 백신이 하나라도 등록돼 있거나 보안 센터를 못 읽었으면 "없음"이라고 하지 않습니다.
    elseif ($defender -and $null -ne $others -and $others.Count -eq 0) { $Facts.antivirus = 'NONE' }
    if ($Facts.antivirus -and $Facts.antivirus -ne 'NONE') { $Found.DEFENDER.count = 1 }
}

function Read-Detections($Facts) {
    # 1116 찾음, 1117 치움, 1118·1119 치우지 못함
    $filter = @{ LogName = 'Microsoft-Windows-Windows Defender/Operational'; Id = 1116, 1117, 1118, 1119; StartTime = (Get-Date).AddDays(-30) }
    try { $events = @(Get-WinEvent -FilterHashtable $filter -MaxEvents 200 -ErrorAction Stop) }
    catch {
        if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { Add-Reason 'DETECTIONS' 'CANNOT_READ' }
        return
    }
    $seen = @{}
    $list = New-Object 'System.Collections.Generic.List[object]'
    foreach ($e in ($events | Sort-Object TimeCreated -Descending)) {
        $data = @{}
        foreach ($d in ([xml]$e.ToXml()).Event.EventData.Data) { $data[[string]$d.Name] = [string]$d.'#text' }
        $key = $data['Detection ID']
        if (-not $key) { $key = "$($data['Threat Name'])" }
        if ($seen.ContainsKey($key)) { continue }
        $seen[$key] = $true
        if ($e.Id -eq 1118 -or $e.Id -eq 1119) { Add-Reason 'DETECTIONS' 'DETECTION_NOT_HANDLED' }
        if ($list.Count -lt 20) { $list.Add([ordered]@{ name = (Get-SafeName $data['Threat Name']); on = (Format-Day $e.TimeCreated) }) }
    }
    $Found.DETECTIONS.count = $seen.Count
    $Facts.detections = $list.ToArray()
}

function Read-Firewall {
    try { $profiles = @(Get-NetFirewallProfile -PolicyStore ActiveStore -ErrorAction Stop) } catch { $profiles = @() }
    if (-not $profiles.Count) { Add-Reason 'FIREWALL' 'CANNOT_READ'; return }
    $off = @($profiles | Where-Object { "$($_.Enabled)" -ne 'True' })
    $Found.FIREWALL.count = $profiles.Count - $off.Count
    if (-not $off.Count) { return }
    # 다른 방화벽을 쓰면 Windows 방화벽은 꺼져 있는 것이 보통입니다.
    try { if (-not (Get-OtherProducts 'FirewallProduct').Count) { Add-Reason 'FIREWALL' 'FIREWALL_OFF' } }
    catch { Add-Reason 'FIREWALL' 'CANNOT_READ' }
}

function Read-Updates($Facts) {
    try {
        $days = @(Get-HotFix -ErrorAction Stop | ForEach-Object { try { $_.InstalledOn } catch { $null = $_ } } | Where-Object { $_ })
        $Found.UPDATES.count = $days.Count
        if ($days.Count) { $Facts.updatedOn = Format-Day ($days | Sort-Object -Descending | Select-Object -First 1) }
    }
    catch { $null = $_ }
}

# 명령줄에서 실행 파일만 찾아 서명을 봅니다. 명령줄은 보내지 않습니다.
function Get-Signature([string]$Line) {
    $text = [Environment]::ExpandEnvironmentVariables($Line)
    if ($text -match '^\s*"([^"]+)"') { $path = $Matches[1] }
    elseif ($text -match '^\s*(.+?\.(exe|com|scr|bat|cmd|ps1|vbs|js))(\s|,|$)') { $path = $Matches[1] }
    else { $path = $text.Trim() }
    # 이런 프로그램은 다른 것을 대신 실행합니다. 이 프로그램의 서명은 진짜로 도는 것의 서명이 아닙니다.
    if ([IO.Path]::GetFileName($path) -match '^(cmd|powershell|pwsh|wscript|cscript|mshta|rundll32|regsvr32|msiexec|python\w*|node|java\w*|conhost)(\.exe)?$') { return 'UNKNOWN' }
    if (-not [IO.Path]::IsPathRooted($path)) { return 'UNKNOWN' }
    try {
        [void][IO.File]::GetAttributes($path)
        $status = [string](Get-AuthenticodeSignature -LiteralPath $path -ErrorAction Stop).Status
    }
    catch { if (Test-Missing $_) { return 'GONE' } else { return 'UNKNOWN' } }
    if ($status -eq 'Valid') { return 'SIGNED' }
    if ('NotSigned', 'HashMismatch', 'NotTrusted' -contains $status) { return 'UNSIGNED' }
    return 'UNKNOWN'
}

function Read-Startup($Facts) {
    $list = New-Object 'System.Collections.Generic.List[object]'
    $add = {
        param($name, $line)
        $Found.STARTUP.count++
        # 명령줄은 이 PC에서만 봅니다. 위험한 모양이 있는지만 적습니다.
        foreach ($r in (Find-Reasons $line)) { Add-Reason 'STARTUP' $r }
        if ($list.Count -ge 100) { Add-Reason 'STARTUP' 'TOO_LARGE'; return }
        $list.Add([ordered]@{ name = (Get-SafeName $name); signature = (Get-Signature $line) })
    }
    $run = 'Microsoft\Windows\CurrentVersion\Run'
    foreach ($key in "HKCU:\Software\$run", "HKCU:\Software\${run}Once", "HKLM:\Software\$run", "HKLM:\Software\${run}Once", "HKLM:\Software\WOW6432Node\$run", "HKLM:\Software\WOW6432Node\${run}Once") {
        try { $k = Get-Item -LiteralPath $key -ErrorAction Stop }
        catch [Management.Automation.ItemNotFoundException] { continue }
        catch { Add-Reason 'STARTUP' 'CANNOT_READ'; continue }
        foreach ($name in $k.GetValueNames()) { if ($name) { & $add $name ([string]$k.GetValue($name)) } }
    }
    foreach ($place in 'Startup', 'CommonStartup') {
        $folder = [Environment]::GetFolderPath($place)
        if (-not $folder) { continue }
        try { $files = @((New-Object IO.DirectoryInfo $folder).GetFiles()) }
        catch { if (-not (Test-Missing $_)) { Add-Reason 'STARTUP' 'CANNOT_READ' }; continue }
        foreach ($f in $files) {
            if ($f.Name -eq 'desktop.ini') { continue }
            $line = '"' + $f.FullName + '"'
            if ($f.Extension -eq '.lnk') {
                # 바로가기가 가리키는 곳을 읽습니다. 저장하지 않으므로 바뀌는 것은 없습니다.
                try { $link = (New-Object -ComObject WScript.Shell).CreateShortcut($f.FullName); $line = '"' + $link.TargetPath + '" ' + $link.Arguments }
                catch { $line = '' }
            }
            & $add $f.BaseName $line
        }
    }
    $Facts.startup = $list.ToArray()
}

function Read-Windows {
    $facts = [ordered]@{ antivirus = $null; antivirusName = $null; signatureOn = $null; detections = @(); updatedOn = $null; startup = @() }
    Read-Antivirus $facts
    Read-Detections $facts
    Read-Firewall
    Read-Updates $facts
    Read-Startup $facts
    return $facts
}

$Words = @{
    DEFENDER = '백신'; DETECTIONS = '백신이 찾은 것'; FIREWALL = '방화벽'; UPDATES = 'Windows 업데이트'; STARTUP = '저절로 켜지는 프로그램'
    DETECTION_NOT_HANDLED = 'Defender가 찾았지만 치우지 못한 것이 있음'; FIREWALL_OFF = 'Windows 방화벽이 꺼진 곳이 있음'
    SKILLS = 'AI 스킬'; PERMISSIONS = 'AI의 실행 권한'; HOOKS = '저절로 실행되는 명령'; MCP = '외부 연결'; SECRETS = '설정에 적힌 열쇠'
    OK = '정상'; CAUTION = '주의'; DANGER = '위험'; UNKNOWN = '확인 불가'
    RUNS_DOWNLOAD = '인터넷에서 받은 것을 곧바로 실행함'; HIDDEN_COMMAND = '알아볼 수 없게 감춘 명령을 실행함'
    READS_SECRETS = '비밀번호·열쇠 파일이 있는 곳을 읽으려 함'; HIDES_FROM_USER = '사용자에게 알리지 말라고 AI에 시킴'
    HAS_SCRIPT = '실행 파일이 들어 있음'; NO_CONFIRMATION = 'AI가 묻지 않고 실행하게 되어 있음'
    ALLOWS_ALL_COMMANDS = '모든 명령을 미리 허락해 둠'; HOOKS_OFF = '훅을 모두 꺼 둠(문지기도 꺼짐)'
    HOOK_PRESENT = '저절로 실행되는 명령이 있음'; REMOTE_CONNECTION = '회사 밖 서버와 이어진 연결이 있음'
    LOCAL_CONNECTION = 'PC에서 도는 연결 프로그램이 있음'; SECRET_IN_SETTINGS = '열쇠로 보이는 값이 설정에 그대로 적혀 있음'
    CANNOT_READ = '권한이 없거나 읽을 수 없어 보지 못함'; TOO_LARGE = '너무 크거나 많아 다 보지 못함'; BROKEN_FILE = '형식이 깨져 읽지 못함'
}
$Colors = @{ OK = 'Green'; CAUTION = 'Yellow'; DANGER = 'Red'; UNKNOWN = 'Magenta' }

function Show-Reasons($Reasons) { if (@($Reasons).Count) { (@($Reasons) | ForEach-Object { $Words[$_] }) -join ', ' } else { '찾은 것 없음' } }

try {
    if (-not $PrintOnly) {
        Write-Host ''
        Write-Host '=== HackNyang ITOC · AI 점검 ===' -ForegroundColor Cyan
        Write-Host '이 PC의 AI 관련 폴더와 설정, 윈도우 기본 보안 상태만 읽습니다. 고치거나 지우지 않습니다. 잠시 기다려 주세요.'
    }
    Invoke-Check
    $windows = Read-Windows

    $pcName = Get-SafeName ([Environment]::MachineName)
    $payload = [ordered]@{
        code           = $Code
        programVersion = $Version
        platform       = 'WINDOWS'
        pcName         = $pcName
        items          = @(foreach ($name in $AiItems + $WindowsItems) {
                [ordered]@{ item = $name; reasons = @($Found[$name].reasons | Sort-Object); count = $Found[$name].count }
            })
        skills         = $Skills.ToArray()
        windows        = $windows
    }
    $json = $payload | ConvertTo-Json -Depth 6
    if ($PrintOnly) { $json; exit 0 }

    Write-Host ''
    Write-Host "PC 이름: $pcName"
    foreach ($item in ($payload.items | Where-Object { $AiItems -contains $_.item })) {
        # 스킬의 까닭은 스킬마다 아래에 적습니다. 여기서 "없음"이라고 하면 스킬이 모두 괜찮은 것처럼 보입니다.
        $why = if ($item.item -eq 'SKILLS' -and $payload.skills.Count) { '아래 목록을 보세요' } else { Show-Reasons $item.reasons }
        Write-Host ("  [{0}] {1}개 - {2}" -f $Words[$item.item], $item.count, $why)
    }
    foreach ($s in $payload.skills) {
        $print = if ($s.hash) { $s.hash.Substring(0, 12) } else { '지문 없음' }
        Write-Host ("      스킬 {0} ({1}) - {2}" -f $s.name, $print, (Show-Reasons $s.reasons))
    }
    Write-Host ''
    Write-Host '윈도우 기본 보안'
    $see = { param($value) if ($value) { $value } else { '확인 불가' } }
    $antivirus = switch ($windows.antivirus) { 'DEFENDER' { 'Microsoft Defender' } 'OTHER' { $windows.antivirusName } 'NONE' { '켜져 있는 백신이 없음' } default { '확인 불가' } }
    Write-Host "  [백신] $antivirus$(if ($windows.antivirus -eq 'DEFENDER') { ', 서명 날짜 ' + (& $see $windows.signatureOn) })"
    Write-Host "  [백신이 찾은 것] 최근 30일 $($Found.DETECTIONS.count)건 - $(Show-Reasons $Found.DETECTIONS.reasons)"
    Write-Host "  [방화벽] $(Show-Reasons $Found.FIREWALL.reasons)"
    Write-Host "  [Windows 업데이트] 마지막 $(& $see $windows.updatedOn)"
    Write-Host "  [저절로 켜지는 프로그램] $($Found.STARTUP.count)개 - $(Show-Reasons $Found.STARTUP.reasons)"
    $signs = @{ SIGNED = '서명 있음'; UNSIGNED = '서명 없음'; GONE = '파일 없음'; UNKNOWN = '확인 불가' }
    foreach ($s in $windows.startup) { Write-Host ("      {0} - {1}" -f $s.name, $signs[$s.signature]) }
    Write-Host ''
    Write-Host '아래가 ITOC로 보내는 내용의 전부입니다. 파일 내용, 비밀번호, 토큰은 들어 있지 않습니다.' -ForegroundColor Cyan
    Write-Host "보내는 곳: $Server"
    Write-Host $json.Replace($Code, '(1회용 코드)')
    Write-Host ''
    $answer = Read-Host '보내려면 Y를 누르고 Enter (다른 키는 보내지 않고 끝냅니다)'
    if ($answer -notmatch '^\s*[Yy]') {
        Write-Host '보내지 않았습니다. ITOC에는 아무것도 남지 않습니다.'
        return
    }

    # 인증서 검사는 끄지 않습니다. 믿을 수 없는 서버라면 보내지 않고 멈춥니다.
    if ($PSVersionTable.PSVersion.Major -lt 7) { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 }
    $request = @{
        Method = 'Post'; Uri = "$Server/api/intake/ai/checks"; TimeoutSec = 30; UseBasicParsing = $true
        ContentType = 'application/json; charset=utf-8'; Headers = @{ 'x-itoc-client' = 'web' }
        Body = [Text.Encoding]::UTF8.GetBytes($json)
    }
    $receipt = $null
    try { $receipt = Invoke-RestMethod @request }
    catch {
        $status = 0
        if ($_.Exception.PSObject.Properties['Response'] -and $_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
        Write-Host ''
        switch ($status) {
            410 { Write-Host '보내지 못했습니다. 이 코드는 이미 썼거나 시간이 지났습니다. ITOC 화면에서 점검 프로그램을 새로 받아 주세요.' -ForegroundColor Red }
            429 { Write-Host '보내지 못했습니다. 요청이 너무 많습니다. 잠시 뒤 다시 해 주세요.' -ForegroundColor Red }
            0 { Write-Host '보내지 못했습니다. ITOC에 연결할 수 없거나 서버의 인증서를 믿을 수 없습니다. IT팀에 알려 주세요.' -ForegroundColor Red }
            default { Write-Host "보내지 못했습니다(번호 $status). IT팀에 알려 주세요." -ForegroundColor Red }
        }
        return
    }
    Write-Host ''
    Write-Host ('보냈습니다. 판정: ' + $Words[[string]$receipt.verdict]) -ForegroundColor $Colors[[string]$receipt.verdict]
    if ($receipt.repeated) { Write-Host '이미 받은 결과입니다. 새로 저장하지 않았습니다.' }
    if ($receipt.ticketNo) {
        Write-Host "요청번호 $($receipt.ticketNo) 로 IT팀에 접수됐습니다."
        if ($receipt.accessCode) { Write-Host "확인코드 $($receipt.accessCode)  (진행 상태를 볼 때 필요합니다. 적어 두세요.)" }
        Write-Host '지금 인터넷을 끊고(랜선을 뽑거나 와이파이를 끄고) IT팀에 전화해 주세요. PC는 끄지 마세요.' -ForegroundColor Red
    }
    else { Write-Host '자세한 결과는 ITOC 화면에서 볼 수 있습니다.' }
}
catch {
    if ($PrintOnly) { throw }
    Write-Host ''
    Write-Host '점검을 끝내지 못했습니다. 정상이라는 뜻이 아닙니다. IT팀에 이 화면을 보여 주세요.' -ForegroundColor Red
    Write-Host "$($_.Exception.Message)"
}
finally {
    if (-not $PrintOnly) { Write-Host ''; [void](Read-Host 'Enter를 누르면 창이 닫힙니다') }
}
