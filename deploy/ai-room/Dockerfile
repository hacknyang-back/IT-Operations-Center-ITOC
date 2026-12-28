# 처음 보는 스킬을 돌려 보는 작업방. 도구만 들어 있고, 스킬은 돌릴 때 읽기 전용으로 붙인다.
FROM debian:bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends bash python3 nodejs strace \
  && rm -rf /var/lib/apt/lists/*
COPY observe.py /room/observe.py
USER 65534:65534
ENTRYPOINT ["python3", "-I", "/room/observe.py"]
