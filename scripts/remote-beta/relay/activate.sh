set -euo pipefail
cd deploy
umask 077
test "$(sha256sum edge.g1.cfg|cut -d' ' -f1)" = "${EXPECTED_EDGE_SHA256:?set baseline SHA-256}"
if test -f edge.pre-v2.cfg;then cmp edge.g1.cfg edge.pre-v2.cfg;fi
python3 - <<'PY'
from pathlib import Path
s=Path('edge.g1.cfg').read_text()
s=s.replace('  acl register req.ssl_sni', '  acl unified req.ssl_sni -i remote.relay-beta.halfharness.cn\n  acl register req.ssl_sni')
s=s.replace('  tcp-request content reject if', '  tcp-request content accept if { req.ssl_hello_type 1 } unified\n  tcp-request content reject if')
s=s.replace('  use_backend g1', '  use_backend unified_host if unified\n  use_backend g1')
s+="""
resolvers containerdns
  nameserver docker 127.0.0.11:53
  resolve_retries 3
  timeout resolve 1s
  timeout retry 1s
  hold valid 10s
  hold nx 1s
backend unified_host
  server gateway hh-v2-gateway:8443 send-proxy-v2 resolvers containerdns init-addr none resolve-prefer ipv4
"""
Path('edge.v2.cfg').write_text(s)
PY
sudo docker compose -f compose.g1.yaml run -T --rm --no-deps -v "$PWD/edge.v2.cfg:/test.cfg:ro" --entrypoint haproxy edge -c -f /test.cfg </dev/null
test "$(sudo nsenter -t "$(sudo docker inspect -f '{{.State.Pid}}' hh-beta-edge-1)" -n ss -Hnt state established sport = :8443|wc -l)" = 0
test -f edge.pre-v2.cfg || cp -p edge.g1.cfg edge.pre-v2.cfg
rollback(){ cat edge.pre-v2.cfg > edge.g1.cfg;sudo docker compose -f compose.g1.yaml restart -t 2 edge </dev/null; }
trap rollback ERR
cat edge.v2.cfg > edge.g1.cfg
sudo docker compose -f compose.g1.yaml restart -t 2 edge </dev/null
sleep 2
for rec in relay-beta.halfharness.cn:404 devices.relay-beta.halfharness.cn:405;do
 h=${rec%:*}
 code=$(curl --retry 2 --retry-all-errors --resolve "$h:443:127.0.0.1" --max-time 10 -sS -o /dev/null -w '%{http_code}' "https://$h/issue")
 echo "$h $code"
 test "$code" = "${rec#*:}"
done
trap - ERR
sudo docker compose -f ../hh-v2-service/compose.yaml up -d </dev/null

