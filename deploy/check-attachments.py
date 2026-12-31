"""압축을 디스크에 풀지 않고 DB 스냅샷의 첨부와 실제 파일을 대조한다."""
import hashlib
import re
import sys
import tarfile


def check(manifest, source):
    expected = {}
    for line in manifest:
        key, size, digest = line.rstrip("\n").split("\t")
        if not re.fullmatch(r"[a-zA-Z0-9_-]{2,}", key) or not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise ValueError("첨부 저장 정보 오류")
        expected[f"attachments/{key[:2]}/{key}"] = (int(size), digest)
    total = len(expected)
    seen = set()
    with tarfile.open(fileobj=source, mode="r|") as archive:
        for entry in archive:
            archive.members.clear()  # 이전 파일의 메타데이터를 쌓지 않는다.
            if entry.isdir() and re.fullmatch(r"attachments(/[a-zA-Z0-9_-]{2})?", entry.name):
                continue
            if not entry.isfile() or not re.fullmatch(r"attachments/[a-zA-Z0-9_-]{2}/[a-zA-Z0-9_-]+", entry.name):
                raise ValueError("잘못된 첨부 경로 또는 파일 형식")
            if entry.name in seen:
                raise ValueError("중복 첨부 경로")
            seen.add(entry.name)
            target = expected.pop(entry.name, None)
            if target is None:
                continue  # DB 스냅샷을 뜬 뒤 추가된 파일
            digest = hashlib.sha256()
            with archive.extractfile(entry) as data:
                while chunk := data.read(256 * 1024):
                    digest.update(chunk)
            if target != (entry.size, digest.hexdigest()):
                raise ValueError("첨부 크기 또는 SHA-256 불일치")
    while source.read(256 * 1024):
        pass  # tar 끝의 여백까지 읽어 zstd가 무결성 확인을 마치게 한다.
    if expected:
        raise ValueError(f"첨부 {len(expected)}개 누락")
    print(f"첨부: DB {total}개 경로·크기·SHA-256 일치")


if __name__ == "__main__":
    try:
        with open(sys.argv[1], encoding="utf-8") as rows:
            check(rows, sys.stdin.buffer)
    except (ValueError, tarfile.TarError, OSError) as error:
        sys.exit(f"첨부 검증 실패: {error}")
