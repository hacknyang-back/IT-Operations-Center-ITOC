#!/usr/bin/env bash
# 사내 CA(처음 한 번)와 서버 인증서를 만든다. VM의 IP가 바뀌면 다시 실행한다. CA는 그대로라 PC에 다시 설치할 필요가 없다.
# 사용법: sudo bash deploy/make-cert.sh [추가 서버 이름…]
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib.sh"

TLS=$ETC/tls
install -d -m 700 "$TLS"
cd "$TLS"
if [ ! -f ca.key ]; then
  # PC가 신뢰하는 루트다. 키가 새어도 외부 사이트를 사칭할 수 없도록 사설 주소와 .local 이름으로 제한한다.
  (umask 077 && openssl ecparam -name prime256v1 -genkey -noout -out ca.key)
  openssl req -x509 -new -key ca.key -sha256 -days 3650 -subj "/O=HackNyang/CN=HackNyang ITOC CA" \
    -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' \
    -addext 'keyUsage=critical,keyCertSign,cRLSign' \
    -addext "nameConstraints=critical,permitted;DNS:local,permitted;DNS:localhost,permitted;DNS:$(hostname -s),permitted;IP:10.0.0.0/255.0.0.0,permitted;IP:172.16.0.0/255.240.0.0,permitted;IP:192.168.0.0/255.255.0.0,permitted;IP:127.0.0.0/255.0.0.0" \
    -out ca.crt
  info "CA를 만들었습니다."
fi
names="DNS:itoc.local,DNS:localhost,DNS:$(hostname -s),IP:127.0.0.1"
for ip in $(hostname -I); do [[ $ip != *.* ]] || names+=",IP:$ip"; done
for name in "$@"; do names+=",DNS:$name"; done
(umask 077 && openssl ecparam -name prime256v1 -genkey -noout -out server.key.new)
openssl req -new -key server.key.new -subj '/O=HackNyang/CN=itoc.local' |
  openssl x509 -req -CA ca.crt -CAkey ca.key -CAcreateserial -sha256 -days 825 -out server.crt.new -extfile <(
    printf 'basicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=%s\n' "$names"
  ) 2>/dev/null
openssl verify -CAfile ca.crt server.crt.new >/dev/null
mv server.key.new server.key
mv server.crt.new server.crt
install -m 644 ca.crt "$APP/itoc-ca.crt"
info "서버 인증서: $names (만료 $(openssl x509 -in server.crt -noout -enddate | cut -d= -f2))"
info "CA 지문(SHA-256): $(openssl x509 -in ca.crt -noout -fingerprint -sha256 | cut -d= -f2)"
if systemctl is-active --quiet nginx && [ -e "$APP/current" ]; then systemctl reload nginx; fi
