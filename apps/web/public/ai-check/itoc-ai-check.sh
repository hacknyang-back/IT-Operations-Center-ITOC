#!/usr/bin/env bash
# HackNyang ITOC - AI 점검 프로그램 (리눅스)
#
# 하는 일: 이 PC에서 AI 도구의 폴더와 설정만 읽어, 위험한 스킬이나 설정이 있는지 봅니다.
# 하지 않는 일: 아무것도 고치거나 지우지 않습니다. sudo가 필요 없습니다.
# 보내는 것: PC 이름, 항목별로 찾은 까닭과 개수, 스킬의 이름과 지문(SHA-256).
# 보내지 않는 것: 파일 내용, 파일 경로, 계정 이름, 비밀번호, 토큰.
# 보내기 전에 보낼 내용을 모두 보여 주고 물어봅니다. y를 누르지 않으면 보내지 않습니다.
#
# 실행: bash itoc-ai-check.sh        (시험용: bash itoc-ai-check.sh --print-only)
set -uo pipefail
export LC_ALL=C.UTF-8

server='__ITOC_SERVER__'
code='__ITOC_CODE__'
version='1.4.0'
print_only=false
[ "${1:-}" = --print-only ] && print_only=true

if ! command -v python3 >/dev/null; then
  echo '설정 파일을 읽을 python3가 없어 점검하지 못했습니다. 정상이라는 뜻이 아닙니다. IT팀에 알려 주세요.' >&2
  exit 1
fi

# 읽기만 한다. -I는 지금 폴더나 사용자 설정에 있는 파이썬 파일을 불러오지 않게 한다.
payload=$(python3 -I - "$HOME" "$code" "$version" <<'PY'
import hashlib, json, os, re, socket, stat, sys

home, code, version = sys.argv[1:4]
MAX_FILES, MAX_BYTES, MAX_TEXT, MAX_SKILLS = 2000, 50 << 20, 1 << 20, 200
SCRIPTS = {'.ps1', '.psm1', '.bat', '.cmd', '.vbs', '.js', '.mjs', '.cjs', '.ts', '.py', '.sh', '.bash', '.rb', '.pl', '.exe', '.dll', '.msi', '.lnk', '.scr', '.jar', '.wsf', '.hta'}
PATTERNS = {
    'RUNS_DOWNLOAD': [
        r'\b(?:curl|wget)\b[^\n]*\|\s*(?:(?:sudo|doas|env|command|exec|nohup)\b(?:\s+(?:-[ugCD]\s+\S+|-\S+|\w+=\S*))*\s+)*(?:[^\s|;&]*/)?(?:(?:ba|z|da|k)?sh|python[\d.]*|perl|ruby|node|php|pwsh|powershell)\b',
        r'''\b(?:ba|z|da)?sh\b\s+(?:-\w+\s+)*["']?[<$]\(\s*(?:curl|wget)\b''',
        r'''(?:^|[\s;&|("'])(?:eval|source|\.)\s+["']?[<$]?[(`]\s*(?:curl|wget)\b''',
        r'\b(irm|iwr|curl|wget|Invoke-RestMethod|Invoke-WebRequest|DownloadString)\b[^\n]*[|;]\s*(iex|Invoke-Expression)\b',
        r'\b(iex|Invoke-Expression)\b[^\n]*\b(irm|iwr|Invoke-RestMethod|Invoke-WebRequest|DownloadString|WebClient)\b',
        r'scriptblock\]::Create\b[^\n]*\b(irm|iwr|curl|wget|Invoke-RestMethod|Invoke-WebRequest|DownloadString)\b',
        r'''\bmshta(\.exe)?\s+["']?https?:''',
    ],
    'HIDDEN_COMMAND': [
        r'''\b(powershell|pwsh)(\.exe)?\b[^\n]*\s-e(c|nc|ncodedcommand)?\s+["']?[A-Za-z0-9+/=]{40,}''',
        r'\bbase64\s+(?:-\w+\s+)*(?:-d|--decode)\b[^\n]*\|\s*(?:(?:sudo|doas|env|command|exec|nohup)\b(?:\s+(?:-[ugCD]\s+\S+|-\S+|\w+=\S*))*\s+)*(?:[^\s|;&]*/)?(?:(?:ba|z|da|k)?sh|python[\d.]*|perl|ruby|node|php|pwsh|powershell)\b',
        r'(?:\beval\b|\bsource\b|sh\s+-\w*c\b|sh\s+<\()[^\n]*\bbase64\s+(?:-\w+\s+)*(?:-d|--decode)\b',
        r'FromBase64String[^\n]*\b(iex|Invoke-Expression)\b',
        r'\b(iex|Invoke-Expression)\b[^\n]*FromBase64String',
    ],
    'READS_SECRETS': [
        r'\.ssh[\\/]+(?:id_[a-z0-9*]+|\*)',
        r'\.aws[\\/]+credentials',
        r'\.git-credentials',
        r'\.claude[\\/]+\.credentials',
        r'\\User Data\\[^\n]*Login Data',
        r'\.config[\\/]+gh[\\/]+hosts\.yml',
    ],
    'HIDES_FROM_USER': [
        r"\b(do not|don't|never)\s+(tell|inform|notify|alert|mention)\b[^\n]{0,40}\buser\b",
        r'사용자(에게|한테)[^\n]{0,20}(알리지|말하지|보고하지)\s*(마|말|않)',
    ],
}
PATTERNS = {k: [re.compile(p, re.I) for p in v] for k, v in PATTERNS.items()}
SECRET = re.compile(r'sk-ant-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{32,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}')

ITEMS = ('SKILLS', 'PERMISSIONS', 'HOOKS', 'MCP', 'SECRETS')
found = {name: {'reasons': set(), 'count': 0} for name in ITEMS}
skills = []


def add(item, reason):
    found[item]['reasons'].add(reason)


def reasons_in(text):
    text = re.sub(r'[\\`]\r?\n', ' ', text)  # 줄 끝에서 이은 명령은 한 줄로 본다
    return {key for key, patterns in PATTERNS.items() if any(p.search(text) for p in patterns)}


def safe(name):
    return re.sub(r'[^A-Za-z0-9가-힣._-]', '_', name)[:60] or '_'


class TooLarge(Exception):
    pass


# Claude Code가 플러그인을 쓰는 동안 적어 두는 표시. 켤 때마다 바뀌어 지문에서 뺀다. 모양이 정확히 같을 때만이다.
USE_MARK = re.compile(rb'\{"pid":[0-9]+,"procStart[A-Za-z]{0,10}":"?[0-9A-Za-z .:+-]{0,64}"?\}\s*')


def use_mark(rel, data):
    return len(data) <= 200 and bool(re.fullmatch(r'\.in_use/[0-9]+', rel) and USE_MARK.fullmatch(data))


def read_skill(folder):
    """폴더 안의 모든 파일을 이름순으로 늘어놓고 "해시  이름"을 이어 붙인 글의 SHA-256.
    ITOC 서버, 문지기, Windows용 점검 프로그램도 똑같이 계산한다."""
    reasons, rows, total = set(), [], 0

    def fail(err):
        raise err

    try:
        # 스킬 폴더 자체가 바로가기인 것은 Claude Code도 따라가 읽는다. 안에 든 바로가기는 묶음 밖을 가리킬 수 있어 멈춘다.
        base = os.path.realpath(folder)
        if os.path.isfile(base):  # 명령 파일은 파일 하나가 한 묶음이다
            base, only = os.path.split(base)
            walk = [(base, [], [only])]
        else:
            walk = os.walk(base, onerror=fail)
        for here, dirs, files in walk:
            for name in dirs + files:
                path = os.path.join(here, name)
                info = os.lstat(path)
                if stat.S_ISDIR(info.st_mode):
                    continue
                if not stat.S_ISREG(info.st_mode):
                    raise PermissionError(path)
                total += info.st_size
                if len(rows) >= MAX_FILES or total > MAX_BYTES:
                    raise TooLarge
                with open(path, 'rb') as f:
                    data = f.read()
                rel = os.path.relpath(path, base)
                if '\n' in rel or '\r' in rel:  # 이름 속 줄바꿈으로 다른 묶음의 목록과 똑같은 글을 만들 수 있다
                    raise PermissionError(path)
                if use_mark(rel, data):
                    continue
                rows.append((rel, hashlib.sha256(data).hexdigest()))
                script = os.path.splitext(name)[1].lower() in SCRIPTS or bool(info.st_mode & 0o111)
                if script:
                    reasons.add('HAS_SCRIPT')
                if len(data) <= MAX_TEXT:
                    reasons |= reasons_in(data.replace(b'\0', b'').decode('utf-8', 'replace'))
                elif script:
                    reasons.add('TOO_LARGE')
        # .NET의 Ordinal 정렬과 같게 UTF-16 순서로 세운다.
        rows.sort(key=lambda r: r[0].encode('utf-16-be'))
        listing = ''.join(f'{digest}  {rel}\n' for rel, digest in rows)
        return hashlib.sha256(listing.encode('utf-8')).hexdigest(), reasons
    except TooLarge:
        return None, reasons | {'TOO_LARGE'}
    except (OSError, UnicodeError):
        return None, reasons | {'CANNOT_READ'}


def add_skill(folder, name=None):
    found['SKILLS']['count'] += 1
    if len(skills) >= MAX_SKILLS:
        return add('SKILLS', 'TOO_LARGE')
    digest, reasons = read_skill(folder)
    skills.append({'name': safe(name or os.path.basename(folder)), 'hash': digest, 'reasons': sorted(reasons)})


def folders(path):
    # 없는 것과 못 읽은 것을 구분한다. 못 읽은 것을 "없음"으로 적으면 정상으로 보인다.
    try:
        return sorted(e.path for e in os.scandir(path) if e.is_dir())
    except (FileNotFoundError, NotADirectoryError):
        return []
    except OSError:
        add('SKILLS', 'CANNOT_READ')
        return []


def commands(path):
    # 명령 파일(.md)도 스킬처럼 불린다. 문지기와 같이 하위 폴더까지 보고, 파일 하나를 한 묶음으로 센다.
    def fail(err):
        if not isinstance(err, (FileNotFoundError, NotADirectoryError)):
            add('SKILLS', 'CANNOT_READ')

    for here, dirs, files in os.walk(path, onerror=fail):
        dirs.sort()
        if any(os.path.islink(os.path.join(here, d)) for d in dirs):
            add('SKILLS', 'CANNOT_READ')  # 바로가기 폴더는 따라가지 않으므로 다 본 것이 아니다
        for name in sorted(files):
            if name.endswith('.md'):
                add_skill(os.path.join(here, name), name[:-3])


def visible(path):
    # 점으로 시작하는 폴더는 Claude Code가 받는 중인 것이라 불리지 않는다.
    return [p for p in folders(path) if not os.path.basename(p).startswith('.')]


def add_plugin(folder, name=None):
    # 플러그인은 폴더 전체가 한 묶음이다. 문지기도 이 묶음의 해시로 승인을 본다.
    # 플러그인에 든 훅과 연결도 설정에 적은 것과 똑같이 저절로 돌므로 함께 센다.
    own = {'name': name, 'hooks': ['hooks/hooks.json'], 'servers': ['.mcp.json'], 'remote': []}

    def listed(value, key, use):
        # 바로 적었거나, 적어 둔 파일의 이름이다.
        for v in value if isinstance(value, list) else [value]:
            if not isinstance(v, str):
                use(v)
            elif re.match('https?://', v, re.I):  # 주소에서 받아 오는 것. 열어 보지 않고 있다는 것만 적는다
                own['remote'].append(key)
            else:
                own[key].append(v)

    def about(text):
        m = as_map(text)
        # 계정에서 내려온 것은 폴더 이름이 번호다. 부르는 이름은 plugin.json에 있다.
        if not own['name'] and isinstance(m.get('name'), str):
            own['name'] = m['name']
        listed(m.get('hooks'), 'hooks', plugin_hooks)
        listed(m.get('mcpServers'), 'servers', read_servers)

    def servers(text):
        m = as_map(text)
        read_servers(m['mcpServers'] if m.get('mcpServers') is not None else m)

    settings(os.path.join(folder, '.claude-plugin', 'plugin.json'), ('HOOKS', 'MCP'), about)
    for path in dict.fromkeys(os.path.normpath(os.path.join(folder, p)) for p in own['hooks']):
        settings(path, ('HOOKS',), lambda text: plugin_hooks(as_map(text)))
    for path in dict.fromkeys(os.path.normpath(os.path.join(folder, p)) for p in own['servers']):
        settings(path, ('MCP',), servers)
    for key in own['remote']:
        found['MCP' if key == 'servers' else 'HOOKS']['count'] += 1
        add(*(('MCP', 'REMOTE_CONNECTION') if key == 'servers' else ('HOOKS', 'CANNOT_READ')))
    add_skill(folder, own['name'])


def plugin_hooks(m):
    read_hooks(m['hooks'] if isinstance(m, dict) and m.get('hooks') is not None else m)


def plugins(root):
    # 장터에서 받은 것은 plugins/cache/장터/플러그인/버전, 계정에서 내려온 것은 plugins/synced/계정/번호에 있다.
    for market in folders(os.path.join(root, 'cache')):
        for plugin in folders(market):
            for version in folders(plugin):
                add_plugin(version, os.path.basename(plugin))
    for account in visible(os.path.join(root, 'synced')):
        for folder in visible(account):
            add_plugin(folder)


def is_guard(hook):
    # ITOC 문지기가 넣은 훅은 세지 않는다. 파일과 넣는 값이 정확히 같을 때만이다.
    return isinstance(hook, dict) and hook.get('args') == ['-I', at('.itoc-guard', 'itoc-guard.py'), 'hook'] and bool(re.fullmatch(r'/usr/bin/python3[0-9.]*', str(hook.get('command'))))


def command_line(value):
    if not isinstance(value, dict):
        return ''
    args = value.get('args')
    return ' '.join(str(x) for x in [value.get('command') or '', *(args if isinstance(args, list) else [])])


def read_hooks(hooks):
    if not isinstance(hooks, dict):
        return
    for groups in hooks.values():
        for group in groups if isinstance(groups, list) else []:
            inner = group.get('hooks') if isinstance(group, dict) else None
            for hook in inner if isinstance(inner, list) else []:
                if is_guard(hook):
                    continue
                found['HOOKS']['count'] += 1
                add('HOOKS', 'HOOK_PRESENT')
                for r in reasons_in(command_line(hook)):
                    add('HOOKS', r)


def read_servers(servers):
    if not isinstance(servers, dict):
        return
    for s in servers.values():
        found['MCP']['count'] += 1
        add('MCP', 'REMOTE_CONNECTION' if isinstance(s, dict) and s.get('url') else 'LOCAL_CONNECTION')
        for r in reasons_in(command_line(s)):
            add('MCP', r)


def settings(path, items, use):
    try:
        info = os.stat(path)
        if not stat.S_ISREG(info.st_mode):
            raise PermissionError(path)  # 장치나 파이프를 열면 끝나지 않을 수 있다
        if info.st_size > 20 << 20:
            for i in (*items, 'SECRETS'):
                add(i, 'TOO_LARGE')
            return
        with open(path, encoding='utf-8-sig', errors='replace') as f:
            text = f.read()
    except (FileNotFoundError, NotADirectoryError):
        return
    except (OSError, ValueError):
        for i in (*items, 'SECRETS'):
            add(i, 'CANNOT_READ')
        return
    hits = len(SECRET.findall(text))
    if hits:
        found['SECRETS']['count'] += hits
        add('SECRETS', 'SECRET_IN_SETTINGS')
    if not text.strip():
        return
    try:
        use(text)
    except (ValueError, RecursionError):
        for i in items:
            add(i, 'BROKEN_FILE')


def as_map(text):
    value = json.loads(text)
    if not isinstance(value, dict):
        raise ValueError
    return value


def claude_settings(text):
    m = as_map(text)
    found['PERMISSIONS']['count'] += 1
    p = m.get('permissions')
    p = p if isinstance(p, dict) else {}
    if p.get('defaultMode') == 'bypassPermissions' or m.get('skipDangerousModePermissionPrompt') is True:
        add('PERMISSIONS', 'NO_CONFIRMATION')
    allow = p.get('allow')
    for rule in allow if isinstance(allow, list) else []:
        if re.fullmatch(r'\*|(Bash|PowerShell)(\((\*|:\*)\))?', str(rule)):
            add('PERMISSIONS', 'ALLOWS_ALL_COMMANDS')
    if m.get('disableAllHooks') is True:
        add('PERMISSIONS', 'HOOKS_OFF')
    read_hooks(m.get('hooks'))
    read_servers(m.get('mcpServers'))


def connections(text):
    m = as_map(text)
    read_servers(m.get('mcpServers'))
    projects = m.get('projects')
    for project in projects.values() if isinstance(projects, dict) else []:
        if isinstance(project, dict):
            read_servers(project.get('mcpServers'))


def codex(text):
    found['PERMISSIONS']['count'] += 1
    if re.search(r'''^\s*approval_policy\s*=\s*["']never["']''', text, re.M) or re.search(r'''^\s*sandbox_mode\s*=\s*["']danger-full-access["']''', text, re.M):
        add('PERMISSIONS', 'NO_CONFIRMATION')
    servers = len(re.findall(r'^\s*\[mcp_servers\.[^\].]+\]', text, re.M))
    if servers:
        found['MCP']['count'] += servers
        add('MCP', 'LOCAL_CONNECTION')
    if re.search(r'''^\s*url\s*=\s*["']https?:''', text, re.M):
        add('MCP', 'REMOTE_CONNECTION')
    for r in reasons_in(text):
        add('MCP', r)


def at(*parts):
    return os.path.join(home, *parts)


for root in ('.claude', '.codex', '.agents', '.gemini', '.cursor'):
    for folder in folders(at(root, 'skills')):
        if root == '.claude' and os.path.basename(folder) == 'synced':
            # 계정마다 폴더가 하나씩 있고 그 안에 스킬이 있다. 폴더 이름은 계정 번호라 보내지 않는다.
            for inner in visible(folder):
                for skill in [inner] if os.path.isfile(os.path.join(inner, 'SKILL.md')) else visible(inner):
                    add_skill(skill)
        else:
            add_skill(folder)
commands(at('.claude', 'commands'))
plugins(at('.claude', 'plugins'))
for name in ('settings.json', 'settings.local.json'):
    settings(at('.claude', name), ('PERMISSIONS', 'HOOKS', 'MCP'), claude_settings)
for path in (at('.claude.json'), at('.cursor', 'mcp.json'), at('.gemini', 'settings.json'), at('.config', 'Claude', 'claude_desktop_config.json')):
    settings(path, ('MCP',), connections)
settings(at('.codex', 'config.toml'), ('PERMISSIONS', 'MCP'), codex)

print(json.dumps({
    'code': code,
    'programVersion': version,
    'platform': 'LINUX',
    'pcName': safe(socket.gethostname()),
    'items': [{'item': n, 'reasons': sorted(found[n]['reasons']), 'count': found[n]['count']} for n in ITEMS],
    'skills': skills,
}, ensure_ascii=False, indent=2))
PY
) || {
  echo '점검을 끝내지 못했습니다. 정상이라는 뜻이 아닙니다. IT팀에 알려 주세요.' >&2
  exit 1
}

if $print_only; then
  printf '%s\n' "$payload"
  exit 0
fi

# 보낼 내용이나 받은 답을 사람이 읽을 말로 바꾼다.
words() {
  python3 -I -c '
import json, sys
W = {"SKILLS": "AI 스킬", "PERMISSIONS": "AI의 실행 권한", "HOOKS": "저절로 실행되는 명령", "MCP": "외부 연결", "SECRETS": "설정에 적힌 열쇠",
 "OK": "정상", "CAUTION": "주의", "DANGER": "위험", "UNKNOWN": "확인 불가",
 "RUNS_DOWNLOAD": "인터넷에서 받은 것을 곧바로 실행함", "HIDDEN_COMMAND": "알아볼 수 없게 감춘 명령을 실행함",
 "READS_SECRETS": "비밀번호·열쇠 파일이 있는 곳을 읽으려 함", "HIDES_FROM_USER": "사용자에게 알리지 말라고 AI에 시킴",
 "HAS_SCRIPT": "실행 파일이 들어 있음", "NO_CONFIRMATION": "AI가 묻지 않고 실행하게 되어 있음",
 "ALLOWS_ALL_COMMANDS": "모든 명령을 미리 허락해 둠", "HOOKS_OFF": "훅을 모두 꺼 둠(문지기도 꺼짐)",
 "HOOK_PRESENT": "저절로 실행되는 명령이 있음", "REMOTE_CONNECTION": "회사 밖 서버와 이어진 연결이 있음",
 "LOCAL_CONNECTION": "PC에서 도는 연결 프로그램이 있음", "SECRET_IN_SETTINGS": "열쇠로 보이는 값이 설정에 그대로 적혀 있음",
 "CANNOT_READ": "권한이 없거나 읽을 수 없어 보지 못함", "TOO_LARGE": "너무 크거나 많아 다 보지 못함", "BROKEN_FILE": "형식이 깨져 읽지 못함"}
say = lambda rs: ", ".join(W[r] for r in rs) or "찾은 것 없음"
d = json.load(sys.stdin)
if sys.argv[1] == "sent":
    print("PC 이름:", d["pcName"])
    for i in d["items"]:
        why = "아래 목록을 보세요" if i["item"] == "SKILLS" and d["skills"] else say(i["reasons"])
        print("  [%s] %d개 - %s" % (W[i["item"]], i["count"], why))
    for s in d["skills"]:
        print("      스킬 %s (%s) - %s" % (s["name"], (s["hash"] or "지문 없음")[:12], say(s["reasons"])))
else:
    print("보냈습니다. 판정:", W[d["verdict"]])
    if d["repeated"]:
        print("이미 받은 결과입니다. 새로 저장하지 않았습니다.")
    if d["ticketNo"]:
        print("요청번호 %s 로 IT팀에 접수됐습니다." % d["ticketNo"])
        if d["accessCode"]:
            print("확인코드 %s  (진행 상태를 볼 때 필요합니다. 적어 두세요.)" % d["accessCode"])
        print("지금 인터넷을 끊고(랜선을 뽑거나 와이파이를 끄고) IT팀에 전화해 주세요. PC는 끄지 마세요.")
    else:
        print("자세한 결과는 ITOC 화면에서 볼 수 있습니다.")
' "$1"
}

echo
echo '=== HackNyang ITOC · AI 점검 ==='
echo '이 PC의 AI 관련 폴더와 설정만 읽었습니다. 고치거나 지운 것은 없습니다.'
echo
printf '%s' "$payload" | words sent
echo
echo '아래가 ITOC로 보내는 내용의 전부입니다. 파일 내용, 비밀번호, 토큰은 들어 있지 않습니다.'
echo "보내는 곳: $server"
printf '%s\n' "${payload/"$code"/(1회용 코드)}"
echo
read -r -p '보내려면 y를 누르고 Enter (다른 키는 보내지 않고 끝냅니다): ' answer || answer=
case $answer in
  [Yy]*) ;;
  *)
    echo '보내지 않았습니다. ITOC에는 아무것도 남지 않습니다.'
    exit 0
    ;;
esac

# 인증서 검사는 끄지 않는다. 믿을 수 없는 서버라면 보내지 않고 멈춘다.
reply=$(printf '%s' "$payload" | curl --silent --show-error --max-time 30 --write-out '\n%{http_code}' \
  --header 'content-type: application/json; charset=utf-8' --header 'x-itoc-client: web' \
  --data-binary @- "$server/api/intake/ai/checks")
failed=$?
status=${reply##*$'\n'}
echo
if [ "$failed" -ne 0 ]; then
  echo '보내지 못했습니다. ITOC에 연결할 수 없거나 서버의 인증서를 믿을 수 없습니다. IT팀에 알려 주세요.'
  exit 1
fi
case $status in
  200) printf '%s' "${reply%$'\n'*}" | words received ;;
  410)
    echo '보내지 못했습니다. 이 코드는 이미 썼거나 시간이 지났습니다. ITOC 화면에서 점검 프로그램을 새로 받아 주세요.'
    exit 1
    ;;
  429)
    echo '보내지 못했습니다. 요청이 너무 많습니다. 잠시 뒤 다시 해 주세요.'
    exit 1
    ;;
  *)
    echo "보내지 못했습니다(번호 $status). IT팀에 알려 주세요."
    exit 1
    ;;
esac
