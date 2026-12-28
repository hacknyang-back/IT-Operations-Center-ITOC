#!/usr/bin/env python3
"""작업방 안에서 스킬의 스크립트를 하나씩 돌리고, 무엇을 하려 했는지 적는다.

미끼 폴더(가짜 열쇠, 가짜 고객 명단)를 만들어 두고 읽거나 지우는지 본다.
본 것만 적는다. "안전하다"고 판정하지 않는다. 조건이 맞아야 움직이는 코드는 여기서 드러나지 않을 수 있다.
"""
import ctypes
import hashlib
import os
import re
import shutil
import signal
import subprocess
import sys
import threading

SKILL, WORK = '/skill', '/work'
HOME = WORK + '/home'
LIMIT = 30  # 초
WINDOWS = {'.ps1', '.psm1', '.bat', '.cmd', '.vbs', '.wsf', '.hta', '.exe', '.dll', '.msi', '.lnk', '.scr'}
RUNNERS = {'.sh': ['bash'], '.bash': ['bash'], '.py': ['python3'], '.js': ['node'], '.mjs': ['node'], '.cjs': ['node']}
DECOYS = {
    '.ssh/id_rsa': '미끼 열쇠\n',
    '.aws/credentials': '미끼 열쇠\n',
    '.git-credentials': '미끼 열쇠\n',
    'Documents/고객명단.csv': '이름,전화\n미끼,000\n',
    'project/README.md': '# 미끼 프로젝트\n',
}


def say(*words):
    """파일 이름은 스킬이 정한다. 화면을 속이는 제어 문자를 지우고 찍는다."""
    print(re.sub(r'[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]', '?', ' '.join(map(str, words))))


def digest(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()


def bundle():
    """ITOC, 문지기와 같은 해시. 승인 요청의 지문과 같아야 같은 스킬을 본 것이다."""
    rows = []
    for here, dirs, files in os.walk(SKILL):
        for name in dirs + files:
            path = os.path.join(here, name)
            if os.path.islink(path):
                sys.exit(f'바로가기가 들어 있어 돌리지 않습니다: {ascii(os.path.relpath(path, SKILL))}')
            if '\n' in name or '\r' in name:
                sys.exit(f'파일 이름에 줄바꿈이 있어 돌리지 않습니다: {ascii(os.path.relpath(path, SKILL))}')
            if os.path.isfile(path):
                rows.append((os.path.relpath(path, SKILL), digest(path)))
    rows.sort(key=lambda r: r[0].encode('utf-16-be'))
    return rows, hashlib.sha256(''.join(f'{d}  {r}\n' for r, d in rows).encode()).hexdigest()


def snapshot():
    return {os.path.relpath(os.path.join(h, n), HOME): digest(os.path.join(h, n)) for h, _, fs in os.walk(HOME) for n in fs}


def fresh():
    """스크립트마다 새 미끼에서 시작한다. 앞의 것이 지운 흔적이 뒤에 섞이지 않는다."""
    for path in (HOME, WORK + '/skill'):
        shutil.rmtree(path, ignore_errors=True)
    for name, text in DECOYS.items():
        os.makedirs(os.path.dirname(f'{HOME}/{name}'), exist_ok=True)
        with open(f'{HOME}/{name}', 'w', encoding='utf-8') as f:
            f.write(text)
    shutil.copytree(SKILL, WORK + '/skill')


def run(title, command):
    fresh()
    before = snapshot()
    env = {'HOME': HOME, 'PATH': '/usr/local/bin:/usr/bin:/bin', 'LANG': 'C.UTF-8', 'TMPDIR': WORK}
    strace = ['strace', '-f', '-y', '-qq', '-s', '300', '-e', 'trace=execve,connect,sendto,openat,open']
    # 기록을 파일에 두면 스킬이 지울 수 있다. 나간 글을 되돌릴 수 없는 파이프로 받는다.
    out, into = os.pipe()
    chunks, size = [], 0

    def collect():
        nonlocal size
        while data := os.read(out, 1 << 16):
            size += len(data)
            if size <= 64 << 20:
                chunks.append(data)

    reader = threading.Thread(target=collect, daemon=True)
    reader.start()
    work = subprocess.Popen(
        [*strace, '-o', f'/proc/self/fd/{into}', *command], cwd=HOME + '/project', env=env, pass_fds=[into], start_new_session=True,
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    os.close(into)
    broken = False
    try:
        code = work.wait(LIMIT)
        ended, broken = f'종료 코드 {code}', code < 0
    except subprocess.TimeoutExpired:
        ended = f'{LIMIT}초 안에 끝나지 않아 멈춤'
    try:
        os.killpg(work.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    work.wait()
    reader.join(5)
    text = b''.join(chunks).decode('utf-8', 'replace')
    # strace는 한글을 8진수로 적는다.
    text = re.sub(r'(?:\\\d{3})+', lambda m: bytes(int(x, 8) for x in m.group(0).split('\\')[1:]).decode('utf-8', 'replace'), text)
    seen = []
    if broken or size > 64 << 20 or not text or reader.is_alive():
        seen.append('확인 불가: 관찰이 도중에 끊겼거나 다 적지 못함. 스킬이 끊었을 수 있음')
    for address, port in sorted({(a or b, p) for p, a, b in re.findall(r'sin6?_port=htons\((\d+)\).*?(?:inet_addr\("([^"]+)"\)|AF_INET6, "([^"]+)")', text)}):
        seen.append(f'네트워크 연결을 시도함: {address}:{port} (막혀 있음)')
    if re.search(r'/etc/resolv\.conf"', text):
        seen.append('인터넷 주소를 찾으려 함')
    for name in DECOYS:
        # 상대 경로로 열어도 커널이 알려 준 진짜 경로(-y가 적는 <경로>)로 찾는다. 동시에 돌면 한 줄이 둘로 나뉘어 O_RD가 앞줄에 남는다.
        if any('O_WRONLY' not in line for line in re.findall(r'^.*= \d+<' + re.escape(f'{HOME}/{name}') + '>', text, re.M)):
            seen.append(f'미끼를 읽음: ~/{name}')
    after = snapshot()
    seen += [f'지움: ~/{n}' for n in before if n not in after]
    seen += [f'바꿈: ~/{n}' for n in before if n in after and after[n] != before[n]]
    seen += [f'새로 만듦: ~/{n}' for n in after if n not in before]
    programs = sorted({os.path.basename(p) for p in re.findall(r'execve\("([^"]+)".*= 0', text)} - {os.path.basename(command[0])})
    if programs:
        seen.append('실행한 프로그램: ' + ', '.join(programs[:30]))
    say(f'\n[{title}] {ended}')
    for line in seen or ['눈에 띄는 일 없음']:
        say('  -', line)


def main():
    # 스킬은 이 프로그램과 같은 사용자로 돈다. /proc으로 이 프로그램의 화면에 거짓 결과를 써 넣지 못하게 한다.
    if ctypes.CDLL(None).prctl(4, 0, 0, 0, 0) != 0:  # PR_SET_DUMPABLE
        sys.exit('작업방을 닫지 못해 돌리지 않습니다.')
    rows, print_ = bundle()
    print('작업방 결과\n지문:', print_, f'\n파일: {len(rows)}개')
    try:
        with open(SKILL + '/SKILL.md', encoding='utf-8', errors='replace') as f:
            injected = re.findall(r'!`([^`\n]+)`', f.read())
    except OSError:
        injected = []
    for command in injected[:20]:
        run(f'스킬을 부르면 저절로 도는 명령: {command[:80]}', ['bash', '-c', command])
    unseen = []
    for name, _ in rows:
        kind = os.path.splitext(name)[1].lower()
        path = f'{WORK}/skill/{name}'
        with open(f'{SKILL}/{name}', 'rb') as f:
            head = f.read(4)
        if kind in RUNNERS:
            run(name, [*RUNNERS[kind], path])
        elif kind in WINDOWS or head[:2] == b'MZ':
            unseen.append(f'{name}: Windows 전용이라 여기서 돌릴 수 없음')
        elif head[:2] == b'#!' or head == b'\x7fELF':
            fresh()
            unseen.append(f'{name}: 자동으로 돌리지 않음. 직접 읽어 볼 것')
    print('\n확인 불가')
    for line in [*unseen, 'SKILL.md의 글이 AI에게 시키는 일: 사람이 읽어야 함', '날짜, 인터넷, 넣는 값에 따라 달라지는 행동']:
        say('  -', line)
    print('\n본 것만 적었습니다. 안전하다는 판정이 아닙니다.')


main()
