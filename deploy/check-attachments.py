"""압축을 디스크에 풀지 않고 DB 스냅샷의 첨부와 실제 파일을 대조한다.

잘못된 첨부를 '번호<탭>저장 이름<탭>까닭'으로 한 줄씩 적는다.
끝내는 코드: 0 모두 맞음, 3 잘못된 첨부가 있음, 그 밖 묶음을 읽지 못함.
"""
import hashlib
import re
import sys
import tarfile

ROW = re.compile(r"(\d+)\t([a-zA-Z0-9_-]{2,})\t(\d+)\t([0-9a-f]{64})")


def check(manifest, source):
    expected = {}
    wrong = []
    for line in manifest:
        row = ROW.fullmatch(line.rstrip("\n"))
        if row is None:
            number = line.split("\t")[0]
            wrong.append((int(number) if number.isdecimal() else 0, "-", "DB의 저장 정보가 잘못됨"))
            continue
        number, key, size, digest = row.groups()
        expected[f"attachments/{key[:2]}/{key}"] = (int(number), key, int(size), digest)
    seen = set()
    with tarfile.open(fileobj=source, mode="r|") as archive:
        for entry in archive:
            archive.members.clear()  # 이전 파일의 메타데이터를 쌓지 않는다.
            if entry.name != "attachments" and not entry.name.startswith("attachments/"):
                raise ValueError("첨부 폴더 밖의 경로가 있음")
            if entry.name in seen:
                raise ValueError("같은 첨부가 두 번 들어 있음")
            # 폴더, 관계없는 파일, DB 스냅샷을 뜬 뒤 추가된 첨부는 지나간다.
            # 첨부와 이름이 같아도 일반 파일이 아니면 지나가므로 '없음'이 된다.
            if not entry.isfile() or entry.name not in expected:
                continue
            seen.add(entry.name)
            number, key, size, expected_digest = expected.pop(entry.name)
            digest = hashlib.sha256()
            with archive.extractfile(entry) as data:
                while chunk := data.read(256 * 1024):
                    digest.update(chunk)
            if (size, expected_digest) != (entry.size, digest.hexdigest()):
                wrong.append((number, key, "비었음" if entry.size == 0 else "내용이 다름"))
    while source.read(256 * 1024):
        pass  # tar 끝의 여백까지 읽어 zstd가 무결성 확인을 마치게 한다.
    wrong += [(number, key, "없음") for number, key, _, _ in expected.values()]
    return sorted(wrong)


if __name__ == "__main__":
    try:
        with open(sys.argv[1], encoding="utf-8") as rows:
            result = check(rows, sys.stdin.buffer)
    except (ValueError, tarfile.TarError, OSError) as error:
        sys.exit(f"첨부 묶음을 읽지 못했습니다: {error}")
    for item in result:
        print(*item, sep="\t")
    sys.exit(3 if result else 0)
