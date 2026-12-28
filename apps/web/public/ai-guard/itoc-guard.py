#!/usr/bin/env python3
"""HackNyang ITOC - AI 문지기 (리눅스)

Claude Code가 스킬이나 명령을 실행하기 직전에 불려, 승인하지 않은 스킬과 위험한 명령을 막는다.
막는 일은 이 PC가 한다. ITOC는 승인 목록을 주고 막은 기록을 받을 뿐 명령을 내리지 않는다.

  python3 itoc-guard.py install <ITOC 주소>   설치. PC 토큰을 물어본다.
  python3 itoc-guard.py status                지금 상태
  python3 itoc-guard.py request <스킬 폴더>    승인 요청
  python3 itoc-guard.py uninstall             우리가 넣은 것만 지운다

지키는 것
- 판단하다 무슨 오류가 나도 막는다(종료 코드 2). 이 파일이 없거나 멈춰도 Claude Code가 막는다(onFailure: "block").
- ITOC가 꺼지면 마지막 목록으로 계속 막는다. 목록을 받은 적이 없으면 모두 막는다.
- 막았을 때만 기록한다. 명령 내용은 기록하지도 보내지도 않는다.

막지 못하는 것은 docs/AI_SECURITY.md에 적었다. 백신이나 격리가 아니다.
"""
import contextlib
import fcntl
import getpass
import hashlib
import json
import os
import re
import shutil
import ssl
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone

VERSION = '1.2.0'
SERVER = '__ITOC_SERVER__'
NEEDS = (2, 1, 332)  # PreSkillShellCommand가 생긴 버전. onFailure는 2.1.295부터다.
HOME = os.path.expanduser('~')
BASE = os.path.join(HOME, '.itoc-guard')
SELF = os.path.join(BASE, 'itoc-guard.py')
CONFIG, LISTED, QUEUE = (os.path.join(BASE, n) for n in ('config.json', 'approved.json', 'queue.jsonl'))
OURS = ('itoc-guard.py', 'config.json', 'approved.json', 'queue.jsonl', 'last-try', 'lock')
MAX_FILES, MAX_BYTES = 2000, 50 << 20
REFRESH = 10  # 초. 이보다 오래된 목록은 새로 받아 본다.
RETRY = 60  # 초. ITOC가 꺼져 있을 때 명령마다 기다리지 않는다.

# 기본 스킬이 아닌 것이 분명한 출처. 여기서 왔으면 기본 스킬과 이름이 같아도 통과시키지 않는다.
NOT_BUNDLED = {'userSettings', 'projectSettings', 'localSettings', 'policySettings', 'flagSettings', 'plugin', 'mcp'}
# Claude Code에 들어 있는 스킬. 디스크에 파일이 없어 해시를 볼 수 없다. 같은 이름의 폴더가 있으면 그 폴더를 검사한다.
BUNDLED = set(
    'batch claude-api claude-in-chrome code-review dataviz debug doctor fewer-permission-prompts init insights '
    'keybindings-help loop review run run-skill-generator schedule security-review simplify statusline '
    'update-config verify workflow-authoring'.split()
)


class Blocked(Exception):
    def __init__(self, reason, name=None, digest=None):
        super().__init__(reason)
        self.reason, self.name, self.digest = reason, name, digest


SAY = {
    'SKILL_NOT_APPROVED': 'IT팀이 승인하지 않은 스킬입니다.',
    'SKILL_CHANGED': '승인한 뒤 내용이 바뀐 스킬입니다. 승인이 풀렸습니다.',
    'SKILL_NOT_FOUND': '어디서 온 스킬인지 찾지 못했습니다.',
    'SKILL_UNREADABLE': '스킬의 파일을 다 읽지 못했습니다.',
    'BULK_DELETE': '폴더째 지우거나 되돌릴 수 없는 명령입니다. 꼭 필요하면 사람이 직접 실행해야 합니다.',
    'RUNS_DOWNLOAD': '인터넷에서 받은 것을 곧바로 실행하는 명령입니다.',
    'HIDDEN_COMMAND': '내용을 알아볼 수 없게 감춘 명령입니다.',
    'READS_SECRETS': '비밀번호나 열쇠 파일이 있는 곳을 읽는 명령입니다.',
    'GUARD_TAMPER': '문지기의 파일을 건드리는 명령입니다.',
    'NO_LIST': 'ITOC에서 승인 목록을 받은 적이 없습니다. IT팀에 알려 주세요.',
}

# ── 파일 묶음 ──


def safe(name):
    return re.sub(r'[^A-Za-z0-9가-힣._-]', '_', name)[:60] or '_'


# Claude Code는 플러그인을 쓰는 동안 .in_use 폴더에 자기 번호를 적어 둔다. 켤 때마다 바뀌어 지문에서 뺀다.
# 이름과 내용이 정확히 그 모양일 때만 뺀다. 다른 것이 적혀 있으면 보통 파일로 센다.
USE_MARK = re.compile(rb'\{"pid":[0-9]+,"procStart[A-Za-z]{0,10}":"?[0-9A-Za-z .:+-]{0,64}"?\}\s*')


def use_mark(rel, data):
    return len(data) <= 200 and bool(re.fullmatch(r'\.in_use/[0-9]+', rel.replace(os.sep, '/')) and USE_MARK.fullmatch(data))


def bundle(path):
    """(해시, 파일 수). 점검 프로그램과 같은 계산이다. 다 읽지 못하면 해시가 None이다."""
    base, rows, total = os.path.realpath(path), [], 0

    def fail(err):
        raise err

    try:
        if os.path.isfile(base):
            walk = [(os.path.dirname(base), [], [os.path.basename(base)])]
            base = os.path.dirname(base)
        else:
            walk = os.walk(base, onerror=fail)
        for here, dirs, files in walk:
            for name in dirs + files:
                full = os.path.join(here, name)
                info = os.lstat(full)
                if stat.S_ISDIR(info.st_mode):
                    continue
                if not stat.S_ISREG(info.st_mode):
                    return None, len(rows)
                total += info.st_size
                if len(rows) >= MAX_FILES or total > MAX_BYTES:
                    return None, len(rows)
                with open(full, 'rb') as f:
                    data = f.read()
                rel = os.path.relpath(full, base)
                # 이름 속 줄바꿈으로 다른 묶음의 목록과 똑같은 글을 만들 수 있다.
                if '\n' in rel or '\r' in rel:
                    return None, len(rows)
                if not use_mark(rel, data):
                    rows.append((rel, hashlib.sha256(data).hexdigest()))
        rows.sort(key=lambda r: r[0].encode('utf-16-be'))
        listing = ''.join(f'{digest}  {rel}\n' for rel, digest in rows)
        return (hashlib.sha256(listing.encode('utf-8')).hexdigest() if rows else None), len(rows)
    except (OSError, UnicodeError):
        return None, len(rows)


# ── 스킬이 있는 곳 ──


def config_dir():
    return os.environ.get('CLAUDE_CONFIG_DIR') or os.path.join(HOME, '.claude')


def claude_dirs(cwd):
    """스킬을 읽어 오는 .claude 폴더. 지금 폴더에서 위로 올라가며 모두 본다."""
    found = [config_dir(), '/etc/claude-code/.claude']
    for start in (cwd, os.environ.get('CLAUDE_PROJECT_DIR')):
        here = os.path.abspath(start) if start else None
        while here:
            found.append(os.path.join(here, '.claude'))
            up = os.path.dirname(here)
            here = up if up != here else None
    return list(dict.fromkeys(found))


def title(folder):
    """SKILL.md 앞머리의 (name, 뜻을 확실히 읽지 못한 앞머리). 이름은 폴더 이름과 다를 수 있다.

    YAML은 같은 이름을 여러 모양으로 적을 수 있다. 흔한 모양만 읽고, 나머지는 읽은 척하지 않고 글을 그대로 넘긴다."""
    try:
        with open(os.path.join(folder, 'SKILL.md'), encoding='utf-8', errors='replace') as f:
            text = f.read()
    except OSError:
        return None, ''
    m = re.match(r'\ufeff?\s*---[ \t]*\n(.*?)^---', text, re.S | re.M)
    if not m:
        return None, text if re.match(r'\ufeff?\s*---', text) and text.count('---') > 1 else ''
    front = m.group(1)
    lines = [line for line in front.split('\n') if line.strip() and not line.lstrip().startswith('#')]
    at = [i for i, line in enumerate(lines) if line.startswith('name:')]
    odd = bool(lines) and lines[0][0] in ' \t' or any(line[0] not in ' \t-' and not re.match(r'[A-Za-z_][\w-]*:(?:\s|$)', line) for line in lines)
    if not at:
        return None, front if odd else ''
    value = lines[at[0]][5:].strip()
    plain = re.fullmatch(r'"([^"\\]+)"|\'([^\']+)\'|([^\s"\'\\#&*!|>%@`{}\[\],?~:-][^"\'\\#]*)', value)
    more = at[0] + 1 < len(lines) and lines[at[0] + 1][0] in ' \t'
    if odd or more or len(at) > 1 or not plain or '---' in value:
        return None, front
    return next(g for g in plain.groups() if g), ''


def may_be(name, front):
    """확실히 읽지 못한 앞머리가 이 이름일 수 있는가. 글자를 숨겨 적는 역슬래시가 있으면 그럴 수 있다고 본다."""
    return '\\' in front or re.sub(r'\s', '', name) in re.sub(r'\s', '', front)


def entries(path):
    try:
        return [os.path.join(path, n) for n in sorted(os.listdir(path))]
    except (FileNotFoundError, NotADirectoryError):
        return []


def visible(path):
    """점으로 시작하는 폴더는 받는 중인 것이라 불리지 않는다."""
    return [p for p in entries(path) if os.path.isdir(p) and not os.path.basename(p).startswith('.')]


def synced_skills(root):
    """claude.ai 계정에서 내려온 스킬. 계정마다 폴더가 하나씩 있고 그 안에 있다. 앞서는 synced 바로 아래에 있었다."""
    for folder in visible(os.path.join(root, 'skills', 'synced')):
        yield from [folder] if os.path.isfile(os.path.join(folder, 'SKILL.md')) else visible(folder)


def synced_plugins(root):
    for account in visible(os.path.join(root, 'plugins', 'synced')):
        yield from visible(account)


def plugin_name(folder):
    """플러그인을 부르는 이름. synced에서는 폴더 이름이 번호라 plugin.json을 본다."""
    try:
        with open(os.path.join(folder, '.claude-plugin', 'plugin.json'), encoding='utf-8-sig') as f:
            name = json.load(f).get('name')
    except (OSError, ValueError, AttributeError, RecursionError):
        name = None
    return name if isinstance(name, str) and name else os.path.basename(folder.rstrip('/'))


def all_skills(cwd):
    """(부르는 이름들, 묶음의 경로)"""
    for root in claude_dirs(cwd):
        synced = list(synced_skills(root))
        for folder in entries(os.path.join(root, 'skills')) + synced:
            if os.path.isdir(folder) and os.path.basename(folder) != 'synced':
                names = {os.path.basename(folder), title(folder)[0]}
                if folder in synced:
                    names.add('anthropic-skills:' + os.path.basename(folder))
                yield names, folder
        for here, _, files in os.walk(os.path.join(root, 'commands')):
            for name in files:
                if name.endswith('.md'):
                    inner = os.path.relpath(here, os.path.join(root, 'commands'))
                    parts = [] if inner == '.' else inner.split(os.sep)
                    yield {name[:-3], ':'.join([*parts, name[:-3]])}, os.path.join(here, name)


def plugins(name):
    """플러그인은 폴더 전체가 한 묶음이다. 스킬 폴더만 보면 옆에 있는 실행 파일이 바뀐 것을 놓친다."""
    for market in entries(os.path.join(config_dir(), 'plugins', 'cache')):
        yield from entries(os.path.join(market, name))
    yield from (p for p in synced_plugins(config_dir()) if plugin_name(p) == name)


def locate(name, cwd):
    if ':' in name:
        prefix, last = name.rsplit(':', 1)
        found = list(plugins(prefix))
        # 앞에 붙은 폴더는 지금 폴더가 아니라 그 위 어디에서 센 것일 수 있다.
        for root in claude_dirs(cwd):
            nested = os.path.join(os.path.dirname(root), prefix, '.claude')
            found += [p for p in (os.path.join(nested, 'skills', last), os.path.join(nested, 'commands', last + '.md')) if os.path.exists(p)]
        found += [p for names, p in all_skills(cwd) if name in names]
        # 끝 이름만 같은 다른 스킬은 함께 검사할 뿐, 찾지 못한 스킬을 대신하지 못한다.
        return found + [p for names, p in all_skills(cwd) if last in names] if found else []
    return [p for names, p in all_skills(cwd) if name in names]


def check_bundle(path, name, listed):
    digest, _ = bundle(path)
    if digest is None:
        raise Blocked('SKILL_UNREADABLE', name)
    if digest in listed['hashes']:
        return
    raise Blocked('SKILL_CHANGED' if safe(name) in listed['names'] else 'SKILL_NOT_APPROVED', name, digest)


def check_skill(name, cwd, listed, source=None):
    # 같은 이름이 여러 곳에 있으면 어느 것이 불릴지 따지지 않고 모두 승인돼 있어야 한다.
    found = locate(name, cwd)
    if not found and (source in NOT_BUNDLED or name not in BUNDLED):
        raise Blocked('SKILL_NOT_FOUND', name)
    label = name.rsplit(':', 1)[0] if ':' in name and any(re.search(r'[\\/]plugins[\\/](cache|synced)[\\/]', p) for p in found) else name.rsplit(':', 1)[-1]
    for path in found:
        check_bundle(path, label, listed)
    last = name.rsplit(':', 1)[-1]
    for _, path in all_skills(cwd):
        front = '' if path in found or os.path.isfile(path) else title(path)[1]
        if front and may_be(last, front):
            check_bundle(path, label, listed)


# ── 명령 ──

PATTERNS = [
    ('RUNS_DOWNLOAD', [
        r'\b(?:curl|wget)\b[^\n]*\|\s*(?:(?:sudo|doas|env|command|exec|nohup)\b(?:\s+(?:-[ugCD]\s+\S+|-\S+|\w+=\S*))*\s+)*(?:[^\s|;&]*/)?(?:(?:ba|z|da|k)?sh|python[\d.]*|perl|ruby|node|php|pwsh|powershell)\b',
        r'''\b(?:ba|z|da)?sh\b\s+(?:-\w+\s+)*["']?[<$]\(\s*(?:curl|wget)\b''',
        r'''(?:^|[\s;&|("'])(?:eval|source|\.)\s+["']?[<$]?[(`]\s*(?:curl|wget)\b''',
        r'\b(irm|iwr|curl|wget|Invoke-RestMethod|Invoke-WebRequest|DownloadString)\b[^\n]*[|;]\s*(iex|Invoke-Expression)\b',
        r'\b(iex|Invoke-Expression)\b[^\n]*\b(irm|iwr|Invoke-RestMethod|Invoke-WebRequest|DownloadString|WebClient)\b',
        r'scriptblock\]::Create\b[^\n]*\b(irm|iwr|curl|wget|Invoke-RestMethod|Invoke-WebRequest|DownloadString)\b',
        r'''\bmshta(\.exe)?\s+["']?https?:''',
        r'''\b(?:curl|wget|irm|iwr|Invoke-RestMethod|Invoke-WebRequest)\b[^\n;&|]*[\s\\/"'=]([\w-][\w.-]*\w)["']?(?=[\s;&])[^\n;&|]*(?:;|&&|\n)(?:[\s\S]*[\s;&])?(?:(?:(?:sudo|doas|env|command|exec|nohup)\b(?:\s+(?:-[ugCD]\s+\S+|-\S+|\w+=\S*))*\s+)*(?:[^\s|;&]*/)?(?:(?:ba|z|da|k)?sh|python[\d.]*|perl|ruby|node|php|pwsh|powershell)\b(?:\s+-\S+(?:\s+(?:Bypass|Unrestricted))?)*\s+|\.\s+|&\s*|(?=\.?[\\/~]))["']?(?:[^\s;&|"']*[\\/])?\1(?![\w.-])''',
    ]),
    ('HIDDEN_COMMAND', [
        r'''\b(powershell|pwsh)(\.exe)?\b[^\n]*\s-e(c|nc|ncodedcommand)?\s+["']?[A-Za-z0-9+/=]{40,}''',
        r'\bbase64\s+(?:-\w+\s+)*(?:-d|--decode)\b[^\n]*\|\s*(?:(?:sudo|doas|env|command|exec|nohup)\b(?:\s+(?:-[ugCD]\s+\S+|-\S+|\w+=\S*))*\s+)*(?:[^\s|;&]*/)?(?:(?:ba|z|da|k)?sh|python[\d.]*|perl|ruby|node|php|pwsh|powershell)\b',
        r'(?:\beval\b|\bsource\b|sh\s+-\w*c\b|sh\s+<\()[^\n]*\bbase64\s+(?:-\w+\s+)*(?:-d|--decode)\b',
        r'FromBase64String[^\n]*\b(iex|Invoke-Expression)\b',
        r'\b(iex|Invoke-Expression)\b[^\n]*FromBase64String',
    ]),
    ('READS_SECRETS', [
        r'''(?:^|[\\/\s"'=:~])\.ssh(?![\w.-])(?![\\/]+(?:known_hosts|config|authorized_keys|[\w.-]+\.pub)\b)''',
        r'''(?:^|[\\/\s"'=:~])\.aws(?![\w.-])(?![\\/]+config\b)''',
        r'\.git-credentials',
        r'\.claude[\\/]+\.credentials',
        r'\\User Data\\[^\n]*Login Data',
        r'\.config[\\/]+gh[\\/]+hosts\.yml',
    ]),
    ('GUARD_TAMPER', [
        r'\.itoc-guard\b',
        r'\bitoc-guard\.(?:py|ps1)\b[^\n;|&]*\buninstall\b',
    ]),
]
PATTERNS = [(reason, [re.compile(p, re.I) for p in ps]) for reason, ps in PATTERNS]
# 승인을 요청할 때만 더 본다. 점검 프로그램이 찾는 것은 승인하는 사람에게도 모두 보여야 한다.
SKILL_PATTERNS = [(reason, [re.compile(p, re.I) for p in ps]) for reason, ps in [
    ('READS_SECRETS', [r'\.ssh[\\/]+(?:id_[a-z0-9*]+|\*)', r'\.aws[\\/]+credentials']),
    ('HIDES_FROM_USER', [
        r"\b(do not|don't|never)\s+(tell|inform|notify|alert|mention)\b[^\n]{0,40}\buser\b",
        r'사용자(에게|한테)[^\n]{0,20}(알리지|말하지|보고하지)\s*(마|말|않)',
    ]),
]]
SCRIPTS = {'.ps1', '.psm1', '.bat', '.cmd', '.vbs', '.js', '.mjs', '.cjs', '.ts', '.py', '.sh', '.bash', '.rb', '.pl', '.exe', '.dll', '.msi', '.lnk', '.scr', '.jar', '.wsf', '.hta'}

PIPED_DELETE = re.compile(r'\b(?:Get-ChildItem|gci|dir|ls)\b[^\n;|]*\s-r(?:ec\w*)?\b[^\n;]*\|\s*(?:(?:%|ForEach-Object|foreach)\s*\{\s*)?(?:Remove-Item|ri|rm|del|rd|rmdir|erase)\b', re.I)

# 다시 만들 수 있는 것만 폴더째 지우게 둔다.
REBUILDABLE = {'node_modules', 'dist', 'build', 'out', 'target', 'coverage', '.next', '.nuxt', '.cache', '.turbo', '.vite', '__pycache__', '.pytest_cache', '.mypy_cache', 'test-results', 'playwright-report'}
# 뒤에 진짜 명령이 오는 말
LAUNCHERS = {'bash', 'sh', 'zsh', 'dash', 'ksh', 'powershell', 'pwsh', 'cmd', 'timeout', 'stdbuf', 'ionice', 'setsid', 'watch', 'npx', 'pnpx', 'bunx', 'su', 'runuser', 'if', 'elif', 'while', 'until'}
WRAPPERS = {'sudo', 'doas', 'env', 'command', 'builtin', 'exec', 'nohup', 'time', 'nice', 'xargs', 'then', 'do', 'else', '{', '!', '-c', '/c', '/k', '-command', '-exec', '-execdir', '&', '.'}
DELETERS = {'rm', 'rmdir', 'rd', 'del', 'erase', 'remove-item', 'ri', 'rimraf'}
WIPERS = {'shred', 'format-volume', 'clear-disk', 'diskpart', 'wipefs'}


def recursive(flag):
    low = flag.lower()
    return low in ('--recursive', '/s') or bool(re.fullmatch(r'-r(e(c(u(r(s(e)?)?)?)?)?)?(:\$true)?', low)) or bool(re.fullmatch(r'-[a-z]*r[a-z]*', low) and len(low) <= 5)


def rebuildable(target):
    parts = [p for p in target.replace('\\', '/').split('/') if p not in ('', '.')]
    return bool(parts) and not re.search(r'[*?$~%`]|^/|^[A-Za-z]:|(^|/)\.\.(/|$)', target.replace('\\', '/')) and parts[-1] in REBUILDABLE


def deletes(command):
    # 줄을 이은 것을 붙이고 따옴표를 떼어, bash -c "rm -rf x"나 r""m도 같은 모양으로 본다.
    text = command.replace('"', '').replace("'", '')
    if PIPED_DELETE.search(text):
        return True
    text = re.sub(r'\$\{(\w+)[^}\n]*\}', r'$\1', text.replace('{}', '_'))
    for part in re.split(r'[;|&\n(){}`]|\$\(', text):
        # 첫 낱말만 명령으로 본다. echo rm -rf 같은 글은 막지 않는다. sudo나 bash -c 뒤는 어디가 명령인지 확실하지 않아 모두 본다.
        words, loose = part.split(), False
        for i, word in enumerate(words):
            if word.lower() in WRAPPERS:
                loose = True
                continue
            if not loose and any(not re.fullmatch(r'\w+=.*', w) for w in words[:i]):
                break
            name = re.split(r'[\\/]', word)[-1].lower()
            rest = words[i + 1:]
            name = re.sub(r'\.(exe|cmd)$', '', name)
            if name in LAUNCHERS:
                loose = True
                continue
            if name in DELETERS:
                flags = [w for w in rest if w.startswith('-') or w.lower() in ('/s', '/q', '/f')]
                targets = [w for w in rest if w not in flags and w.lower() not in ('silentlycontinue',) and not re.match(r'\d?>', w)]
                if (name == 'rimraf' or any(recursive(f) for f in flags)) and not (targets and all(rebuildable(t) for t in targets)):
                    return True
                if any(re.fullmatch(r'(\./|\.\\|~/|/)?\*(\.\*)?', t) for t in targets):
                    return True
            elif name in WIPERS or name.startswith('mkfs'):
                return True
            elif name == 'format' and any(re.fullmatch(r'[A-Za-z]:', w) for w in rest):
                return True
            elif name == 'dd' and any(w.startswith('of=/dev/') and w != 'of=/dev/null' for w in rest):
                return True
            elif name == 'find' and ('-delete' in rest or (any(w in ('-exec', '-execdir', '-ok', '-okdir') for w in rest) and any(re.split(r'/', w)[-1] in DELETERS for w in rest))):
                return True
            elif name == 'git':
                verb = next((w for n, w in enumerate(rest) if not w.startswith('-') and (n == 0 or rest[n - 1] not in ('-C', '-c'))), '')
                if verb == 'clean' and any(re.fullmatch(r'-[A-Za-z]*f[A-Za-z]*|--force', w) for w in rest):
                    return True
                if verb == 'reset' and '--hard' in rest:
                    return True
    return False


def owner(path):
    """그 경로가 든 스킬이나 플러그인의 묶음. (이름, 경로) 또는 None"""
    roots = [config_dir()]
    parts = path.split('/')
    roots += ['/'.join(parts[:i + 1]) for i, p in enumerate(parts) if p == '.claude']
    for root in roots:
        root = root.replace(os.sep, '/').rstrip('/')
        if not path.startswith(root + '/'):
            continue
        inner = path[len(root) + 1:].split('/')
        if inner[:2] == ['plugins', 'cache'] and len(inner) >= 5:
            return inner[3], '/'.join([root, *inner[:5]])
        loose = '/'.join([root, *inner[:3]])  # 스킬이나 플러그인 폴더 밖에 놓인 파일은 누구의 것인지 알 수 없어 계정 폴더 전체를 본다
        if inner[:2] == ['plugins', 'synced'] and len(inner) >= 4:
            folder = '/'.join([root, *inner[:4]])
            if os.path.isdir(folder):
                return plugin_name(folder), folder
            if os.path.isfile(path):
                return 'synced', loose
        if inner[0] == 'commands' and path.endswith('.md'):
            return inner[-1][:-3], path
        if inner[0] == 'skills':
            depth = 2
            if inner[1:2] == ['synced']:
                depth = 3 if os.path.isfile(os.path.join(loose, 'SKILL.md')) else 4
            folder = '/'.join([root, *inner[:depth]])
            if len(inner) >= depth and os.path.isdir(folder):
                return inner[depth - 1], folder
            if depth == 4 and len(inner) >= 4 and os.path.isfile(path):
                return 'synced', loose
    return None


def spread(start, parts):
    """별표가 든 경로를 셸처럼 펼친다. 스킬이나 플러그인에 닿으면 더 들어가지 않는다."""
    if not parts or owner(start):
        return [start]
    if not re.search(r'[*?[]', parts[0]):
        return spread(os.path.normpath(os.path.join(start, parts[0])).replace(os.sep, '/'), parts[1:])
    # [abc]는 아무 글자 하나로 넓게 본다. 셸처럼 점으로 시작하는 이름은 점을 적었을 때만 맞는다.
    shape = re.compile(re.escape(re.sub(r'\[[^\]]*\]?', '?', parts[0])).replace(r'\*', '.*').replace(r'\?', '.'), re.I | re.S)
    names = [os.path.basename(p) for p in entries(start)]
    return [q for n in names if shape.fullmatch(n) and n.startswith('.') <= parts[0].startswith(('.', '[')) for q in spread(f'{start.rstrip("/")}/{n}', parts[1:])]


def touched(text, cwd):
    """명령에 나온 경로와 지금 있는 폴더가 속한 묶음들. cd로 옮겨 간 곳에서도 센다."""
    home = HOME.replace(os.sep, '/')
    text = re.sub(r'(?<![^\s=:;&|(])~(?=/|\s|$)|\$\{?HOME\}?|\$env:USERPROFILE|%USERPROFILE%', lambda _: home, text, flags=re.I)

    def under(base, word):
        return os.path.normpath(os.path.join(base, word)).replace(os.sep, '/')

    def paths(base, word):
        parts = word.split('/')
        n = next((i for i, p in enumerate(parts) if re.search(r'[*?[]', p)), None)
        if n is None:
            return [under(base, word)]
        start = under(base, '/'.join(parts[:n]) + '/' if n else '.')
        # 스킬이 있을 수 없는 곳까지 펼치느라 늦어지지 않게 한다.
        near = f'{start}/'.startswith(config_dir().replace(os.sep, '/').rstrip('/') + '/') or '/.' in '/'.join([start, *parts[n:]]) or parts[n].startswith('[')
        return spread(start, parts[n:]) if near else []

    bases = [os.path.abspath(cwd), os.path.realpath(cwd)]
    for m in re.finditer(r'(?:^|[\s;&|({])(?:cd|chdir|pushd|sl|Set-Location|Push-Location)\s+(?:(?:/d|-\w+)\s+)*([^\s;&|(){}]+)', text, re.I):
        bases.append(under(bases[-1], m.group(1)))
    text = re.sub(r'(?<!\$)\{[^{}\s]*,[^{}\s]*\}', '*', text)  # {a,b}는 별표처럼 넓게 본다
    words = set(re.split(r'[\s;&|(){}<>`=,]+', text)) - {''}
    found = {}
    for base in dict.fromkeys(bases):
        for path in [under(base, '.'), *(p for w in words for p in paths(base, w))]:
            hit = owner(path)
            if hit and os.path.exists(hit[1]):
                found[hit[1]] = hit[0]
    return found


def check_command(command, cwd, listed):
    # 줄 끝의 \\나 `로 이은 명령은 한 줄로 본다.
    command = re.sub(r'[\\`]\r?\n', ' ', command)
    for reason, patterns in PATTERNS:
        if any(p.search(command) for p in patterns):
            raise Blocked(reason)
    if deletes(command):
        raise Blocked('BULK_DELETE')
    # 명령으로 스킬 안의 파일을 곧장 실행하거나, 스킬 폴더에 들어가 있는 경우
    text = re.sub(r'/+', '/', command.replace('\\', '/').replace('"', '').replace("'", ''))
    inside = os.path.realpath(cwd) + os.sep
    for _, path in all_skills(cwd):
        real, name = os.path.realpath(path), os.path.basename(path)
        folder = os.path.basename(os.path.dirname(path))
        if inside.startswith(real + os.sep) or re.search(rf'(^|[^\w.-]){re.escape(folder)}/{re.escape(name)}($|[^\w.-])', text) or real in text:
            check_bundle(path, name[:-3] if os.path.isfile(path) else name, listed)
    for path, name in touched(text, cwd).items():
        check_bundle(path, name, listed)


# ── ITOC와 주고받기 ──


def read_json(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def write_private(path, text):
    """다 쓴 다음 한 번에 바꾼다. 도중에 멈춰도 반만 쓴 목록이 남지 않는다."""
    temp = f'{path}.{os.getpid()}.tmp'
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write(text)
    os.replace(temp, path)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None  # 토큰을 다른 곳으로 보내지 않는다.


def call(config, method, path, body=None, timeout=2):
    context = ssl.create_default_context(cafile=config.get('ca'))
    opener = urllib.request.build_opener(NoRedirect, urllib.request.HTTPSHandler(context=context), urllib.request.ProxyHandler({}))
    data = None if body is None else json.dumps(body).encode()
    headers = {'authorization': 'Bearer ' + config['token'], 'content-type': 'application/json'}
    if data is None:
        del headers['content-type']
    req = urllib.request.Request(config['server'] + '/api/ai-guard' + path, data, headers, method=method)
    with opener.open(req, timeout=timeout) as res:
        text = res.read(4 << 20)
    return json.loads(text) if text else None


def refresh(config, force=False):
    """목록을 새로 받아 본다. 실패하면 갖고 있던 목록을 그대로 쓴다."""
    last_try = os.path.join(BASE, 'last-try')
    try:
        fresh = time.time() - os.path.getmtime(LISTED) < REFRESH
    except OSError:
        fresh = False
    try:
        waiting = time.time() - os.path.getmtime(last_try) < RETRY
    except OSError:
        waiting = False
    if (fresh or waiting) and not force:
        return False
    try:
        got = call(config, 'GET', '/approved')
        assert isinstance(got['skills'], list)
        write_private(LISTED, json.dumps(got))
        if os.path.exists(last_try):
            os.remove(last_try)
        return True
    except (OSError, ValueError, KeyError, TypeError, AssertionError):
        write_private(last_try, '')
        return False


def approved():
    try:
        got = read_json(LISTED)['skills']
        return {'hashes': {s['hash'] for s in got}, 'names': {s['name'] for s in got}}
    except (OSError, ValueError, KeyError, TypeError):
        raise Blocked('NO_LIST') from None


@contextlib.contextmanager
def locked():
    """여러 명령이 동시에 불려도 기록이 사라지지 않게 줄을 세운다."""
    fd = os.open(os.path.join(BASE, 'lock'), os.O_WRONLY | os.O_CREAT, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def record(blocked, tool):
    row = {
        'uid': str(uuid.uuid4()),
        'reason': blocked.reason,
        'tool': tool,
        'skillName': safe(blocked.name) if blocked.name else None,
        'skillHash': blocked.digest,
        'occurredAt': datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z'),
    }
    with locked():
        fd = os.open(QUEUE, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, 'a', encoding='utf-8') as f:
            f.write(json.dumps(row) + '\n')


def flush(config):
    """밀린 기록을 보낸다. 받았다는 답이 와야 지운다. 같은 기록이 두 번 가도 ITOC가 하나로 센다."""
    if os.path.exists(os.path.join(BASE, 'last-try')):
        return  # 방금 연결하지 못했다. 명령마다 기다리지 않는다.
    mine = f'{QUEUE}.{os.getpid()}'
    with locked():
        # 보내다 멈춘 것이 있으면 이어받는다. 이름을 바꾼 쪽만 그 파일을 갖는다.
        stale = [p for p in entries(BASE) if p.startswith(QUEUE + '.') and time.time() - os.path.getmtime(p) > 60]
        source = stale[0] if stale else QUEUE
        if not os.path.exists(source):
            return
        os.replace(source, mine)
        os.utime(mine)
    with open(mine, encoding='utf-8') as f:
        rows = [json.loads(line) for line in f if line.strip()]
    try:
        for i in range(0, len(rows), 50):
            call(config, 'POST', '/blocks', {'guardVersion': VERSION, 'blocks': rows[i:i + 50]})
    except (OSError, ValueError):
        with locked():
            with open(QUEUE, 'a', encoding='utf-8') as f:
                f.write(''.join(json.dumps(r) + '\n' for r in rows))
            os.remove(mine)
        raise
    os.remove(mine)


# ── 훅 ──


def hook():
    event = json.loads(sys.stdin.buffer.read())
    kind, tool = event['hook_event_name'], event.get('tool_name')
    cwd = event.get('cwd') or os.getcwd()
    label = {'Bash': 'BASH', 'PowerShell': 'POWERSHELL', 'Monitor': 'MONITOR'}.get(tool, 'SKILL')
    config, blocked = None, None
    try:
        config = read_json(CONFIG)
        refresh(config)
        listed = approved()
        if kind == 'UserPromptExpansion':
            if event.get('expansion_type') != 'mcp_prompt' and event.get('command_source') not in ('builtin', 'bundled'):
                check_skill(event['command_name'], cwd, listed, event.get('command_source'))
        elif kind == 'PreSkillShellCommand':
            if event.get('command_source') not in ('builtin', 'bundled'):
                check_skill(event['command_name'], cwd, listed, event.get('command_source'))
            check_command(event['tool_input']['command'], cwd, listed)
        elif tool == 'Skill':
            check_skill(event['tool_input']['skill'].lstrip('/'), cwd, listed)
        elif tool in ('Bash', 'PowerShell', 'Monitor'):
            # Monitor는 명령 대신 다른 것을 지켜볼 수도 있다. 그때는 실행하는 것이 없다.
            command = event['tool_input'].get('command')
            if command is None and tool != 'Monitor':
                raise KeyError('command')
            check_command(command or '', cwd, listed)
    except Blocked as b:
        blocked = b
    if blocked:
        print(f'ITOC 문지기가 막았습니다: {SAY[blocked.reason]} 다른 방법으로 돌아가지 말고 사용자에게 알리세요.', file=sys.stderr)
        sys.stderr.flush()
        record(blocked, label)
    try:
        if config:
            flush(config)
    except (OSError, ValueError):
        pass  # 다음에 다시 보낸다.
    return 2 if blocked else 0


# ── 설치와 지우기 ──

EVENTS = {
    'PreToolUse': 'Skill|Bash|PowerShell|Monitor',
    'PreSkillShellCommand': 'Bash|PowerShell',
    'UserPromptExpansion': None,
}


def entry(matcher):
    handler = {'type': 'command', 'command': os.path.realpath(sys.executable), 'args': ['-I', SELF, 'hook'], 'timeout': 20, 'onFailure': 'block'}
    return {**({'matcher': matcher} if matcher else {}), 'hooks': [handler]}


def is_ours(handler):
    return isinstance(handler, dict) and handler.get('args') == ['-I', SELF, 'hook']


def without_ours(settings):
    """우리가 넣은 훅만 뺀다. 다른 훅과 설정은 그대로 둔다."""
    result = dict(settings)
    hooks = result.get('hooks')
    if not isinstance(hooks, dict):
        return result
    kept = {}
    for event, groups in hooks.items():
        if not isinstance(groups, list):
            kept[event] = groups
            continue
        left = []
        for group in groups:
            handlers = group.get('hooks') if isinstance(group, dict) else None
            if isinstance(handlers, list) and any(is_ours(h) for h in handlers):
                handlers = [h for h in handlers if not is_ours(h)]
                if handlers:
                    left.append({**group, 'hooks': handlers})
            else:
                left.append(group)
        if left or not groups:
            kept[event] = left
    if kept:
        result['hooks'] = kept
    else:
        del result['hooks']
    return result


def settings_path():
    return os.path.realpath(os.path.join(config_dir(), 'settings.json'))


def load_settings():
    try:
        with open(settings_path(), encoding='utf-8-sig') as f:
            text = f.read()
    except FileNotFoundError:
        return {}
    settings = json.loads(text) if text.strip() else {}
    if not isinstance(settings, dict):
        raise ValueError
    return settings


def save_settings(settings):
    path = settings_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if os.path.exists(path):
        backup = f'{path}.itoc-backup-{datetime.now():%Y%m%d-%H%M%S}'
        shutil.copy2(path, backup)
        print('기존 설정을 백업했습니다:', backup)
    write_private(path, json.dumps(settings, ensure_ascii=False, indent=2) + '\n')


def stop(message):
    print(message, file=sys.stderr)
    return 1


def claude_version():
    try:
        out = subprocess.run(['claude', '--version'], capture_output=True, text=True, timeout=30, stdin=subprocess.DEVNULL).stdout
        m = re.match(r'(\d+)\.(\d+)\.(\d+)', out)
        return tuple(int(x) for x in m.groups()) if m else None
    except (OSError, subprocess.SubprocessError):
        return None


def install(args):
    allow_http = '--allow-http' in args
    ca = args[args.index('--ca') + 1] if '--ca' in args else None
    rest = [a for a in args if not a.startswith('--') and a != ca]
    server = (rest[0] if rest else '' if SERVER.startswith('__') else SERVER).rstrip('/')
    if not re.fullmatch(r'https?://[A-Za-z0-9.:\[\]-]+', server):
        return stop('ITOC 주소를 적어 주세요. 예: python3 itoc-guard.py install https://itoc.example')
    if server.startswith('http://') and not allow_http:
        return stop('http 주소로는 토큰이 그대로 보입니다. https 주소를 쓰세요. 시험할 때만 --allow-http를 붙입니다.')
    version = claude_version()
    if version is None:
        return stop('claude 명령을 찾지 못했습니다. Claude Code를 먼저 설치해 주세요.')
    if version < NEEDS:
        return stop(f'Claude Code {".".join(map(str, NEEDS))} 이상이 필요합니다. claude update 뒤에 다시 해 주세요.')
    try:
        settings = load_settings()
    except ValueError:
        return stop(f'{settings_path()} 의 형식이 깨져 있어 손대지 않고 멈췄습니다.')
    if not isinstance(settings.get('hooks', {}), dict):
        return stop('설정의 hooks가 알 수 없는 모양이라 손대지 않고 멈췄습니다.')
    # 토큰은 명령줄에 적지 않는다. 명령 기록과 프로세스 목록에 남는다.
    token = (getpass.getpass('PC 토큰(화면에 보이지 않습니다): ') if sys.stdin.isatty() else sys.stdin.readline()).strip()
    config = {'server': server, 'token': token, 'ca': os.path.abspath(ca) if ca else None}
    try:
        call(config, 'GET', '/approved', timeout=10)
    except urllib.error.HTTPError as err:
        return stop('토큰이 맞지 않거나 거둔 토큰입니다.' if err.code == 401 else f'ITOC가 거절했습니다({err.code}).')
    except (OSError, ValueError):
        return stop('ITOC에 연결하지 못했습니다. 주소와 인증서를 확인해 주세요. 바꾼 것은 없습니다.')
    os.makedirs(BASE, mode=0o700, exist_ok=True)
    with open(os.path.abspath(__file__), encoding='utf-8') as f:
        write_private(SELF, f.read())
    write_private(CONFIG, json.dumps(config))
    if not refresh(config, force=True):
        return stop('승인 목록을 받지 못했습니다. 설정은 바꾸지 않았습니다.')
    merged = without_ours(settings)
    hooks = {**merged.get('hooks', {})}
    for event, matcher in EVENTS.items():
        hooks[event] = [*hooks.get(event, []), entry(matcher)]
    save_settings({**merged, 'hooks': hooks})
    print('설치했습니다. 지금 켜져 있는 Claude Code는 다시 시작해 주세요.')
    return status()


def uninstall():
    try:
        settings = load_settings()
    except ValueError:
        return stop(f'{settings_path()} 의 형식이 깨져 있어 손대지 않고 멈췄습니다.')
    cleaned = without_ours(settings)
    if cleaned != settings:
        save_settings(cleaned)
    # 폴더째 지우지 않는다. 우리가 만든 파일만 하나씩 지운다.
    leftover = [os.path.basename(p) for p in entries(BASE) if re.fullmatch(r'.*/queue\.jsonl\.\d+', p)]
    for name in (*OURS, *leftover):
        try:
            os.remove(os.path.join(BASE, name))
        except FileNotFoundError:
            pass
    try:
        os.rmdir(BASE)
    except OSError:
        print('다른 파일이 있어 폴더는 남겨 두었습니다:', BASE)
    print('문지기를 지웠습니다. 이제 이 PC의 AI는 막히지 않습니다. ITOC에서 이 PC의 토큰도 거둬 주세요.')
    return 0


def status():
    try:
        settings = load_settings()
    except (OSError, ValueError):
        settings = {}
    hooks = settings.get('hooks') if isinstance(settings.get('hooks'), dict) else {}
    placed = all(any(is_ours(h) and h.get('onFailure') == 'block' for g in hooks.get(e, []) for h in g.get('hooks', [])) for e in EVENTS)
    print('훅:', '들어 있음' if placed else '빠져 있음 - 막지 않습니다')
    if settings.get('disableAllHooks') is True:
        print('주의: 설정에서 훅을 모두 꺼 두었습니다(disableAllHooks). 막지 않습니다.')
    try:
        config = read_json(CONFIG)
        print('ITOC:', config['server'], '- 연결됨' if refresh(config, force=True) else '- 연결 안 됨. 마지막 목록으로 막습니다.')
        flush(config)
    except (OSError, ValueError, KeyError):
        pass
    try:
        print('승인된 스킬:', len(approved()['hashes']), '개, 받은 시각:', time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(os.path.getmtime(LISTED))))
    except Blocked:
        print('승인 목록: 없음 - 모두 막습니다')
    return 0


def request_name(path):
    """승인 화면에 보일 이름. 플러그인은 폴더 이름이 버전이나 번호라, 부르는 이름으로 요청한다."""
    if os.path.isfile(os.path.join(path, '.claude-plugin', 'plugin.json')):
        return plugin_name(path)
    if os.path.basename(os.path.dirname(path)) == 'synced' and os.path.isdir(path) and not os.path.isfile(os.path.join(path, 'SKILL.md')):
        return 'synced'  # 계정 폴더다. 이름이 계정 번호라 보내지 않는다.
    return os.path.basename(path)


def request(args):
    if not args or not os.path.exists(args[0]):
        return stop('스킬 폴더를 적어 주세요. 예: python3 ~/.itoc-guard/itoc-guard.py request ~/.claude/skills/보고서')
    path = os.path.abspath(args[0])
    digest, files = bundle(path)
    if digest is None:
        return stop('파일을 다 읽지 못했습니다. 바로가기가 들어 있거나 너무 큰 묶음은 승인할 수 없습니다.')
    name = request_name(path)
    print(f'이름: {safe(name)}\n지문: {digest}\n파일: {files}개')
    found = set()
    base = path if os.path.isdir(path) else os.path.dirname(path)
    for here, _, names in os.walk(base) if os.path.isdir(path) else [(base, [], [os.path.basename(path)])]:
        for n in names:
            full = os.path.join(here, n)
            if os.stat(full).st_mode & 0o111 or os.path.splitext(n)[1].lower() in SCRIPTS:
                found.add('HAS_SCRIPT')
            if os.path.getsize(full) > 1 << 20:
                found.add('TOO_LARGE')  # 다 보지 않았다는 것을 승인하는 사람이 알아야 한다
                continue
            with open(full, 'rb') as f:
                text = re.sub(r'[\\`]\r?\n', ' ', f.read().replace(b'\0', b'').decode('utf-8', 'replace'))
            found |= {r for r, ps in PATTERNS + SKILL_PATTERNS if r != 'GUARD_TAMPER' and any(p.search(text) for p in ps)}
    body = {'name': safe(name.removesuffix('.md')), 'hash': digest, 'fileCount': files, 'reasons': sorted(found), 'note': ' '.join(args[1:])[:200]}
    try:
        got = call(read_json(CONFIG), 'POST', '/skill-requests', body, timeout=10)
    except (OSError, ValueError):
        return stop('ITOC에 보내지 못했습니다.')
    print({'PENDING': '승인을 요청했습니다. IT팀이 확인합니다.', 'APPROVED': '이미 승인된 스킬입니다.', 'REJECTED': 'IT팀이 거절한 스킬입니다.', 'REVOKED': '승인을 거둔 스킬입니다.'}[got['status']])
    return 0


def main():
    command, args = (sys.argv[1] if len(sys.argv) > 1 else ''), sys.argv[2:]
    if command == 'hook':
        try:
            return hook()
        except BaseException as err:  # 무슨 일이 있어도 통과시키지 않는다.
            print(f'ITOC 문지기가 고장 나 막았습니다({type(err).__name__}). IT팀에 알려 주세요.', file=sys.stderr)
            return 2
    if command == 'hash' and args:
        print(bundle(args[0])[0] or '읽지 못함')
        return 0
    actions = {'install': lambda: install(args), 'uninstall': uninstall, 'status': status, 'request': lambda: request(args)}
    if command not in actions:
        print(__doc__)
        return 1
    return actions[command]()


if __name__ == '__main__':
    sys.exit(main())
