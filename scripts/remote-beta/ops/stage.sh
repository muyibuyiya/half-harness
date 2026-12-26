set -eu
cd deploy
umask 077
test "$(sha256sum tunwg|cut -d' ' -f1)" = c1a7e08d956d9ee1087b8bf3b651d5dc32aee80eee1052c11218189fd5635768
test "$(sha256sum edge.cfg|cut -d' ' -f1)" = b4517e0cd6a280d7b95e1e4a1e1c976c15195a8876f02e9db4bdef69a0b7aac6
test "$(sha256sum compose.beta.yaml|cut -d' ' -f1)" = 245b5fe4d8477eec579d7acee93d9d53ee49fcfa3db79ea2dc0cef19d2617da9
mkdir -p ../data/devices
python3 - <<'PY'
import secrets,os,ipaddress
from pathlib import Path
secret=Path('devices.secret')
if not secret.exists():
 with secret.open('x') as f:f.write(secrets.token_hex(32))
ip=ipaddress.IPv4Address(os.environ['SSH_CONNECTION'].split()[0])
s=Path('compose.beta.yaml').read_text()
part=s[s.index('  relay:\n'):s.index('  edge:\n')]
part=part.replace('  relay:\n','  devices:\n').replace('TUNWG_AUTH','TUNWG_AUTH_SECRET').replace('./auth:', './devices.secret:').replace('../data/beta','../data/devices').replace('relay-beta.halfharness.cn','devices.relay-beta.halfharness.cn').replace('hh-beta-server','hh-devices-server')
Path('compose.g1.yaml').write_text(s.replace('  edge:\n',part+'  edge:\n').replace('./edge.cfg:', './edge.g1.cfg:').replace('depends_on: [relay]', 'depends_on: [relay, devices]'))
s=Path('edge.cfg').read_text()
s=s.replace('  tcp-request content reject if',r'''  acl register req.ssl_sni -i devices.relay-beta.halfharness.cn
  acl device req.ssl_sni -m reg -i ^[a-z2-7]{16}\.devices\.relay-beta\.halfharness\.cn$
  acl trial src 172.18.0.1 '''+str(ip)+'''
  acl validation req.ssl_alpn -m str acme-tls/1
  tcp-request content accept if { req.ssl_hello_type 1 } register trial
  tcp-request content accept if { req.ssl_hello_type 1 } register validation
  tcp-request content accept if { req.ssl_hello_type 1 } device
  tcp-request content reject if''')
s=s.replace('  default_backend tunnel','  use_backend g1 if register or device\n  default_backend tunnel')
s+='\nbackend g1\n  server devices devices:443\n'
Path('edge.g1.cfg').write_text(s)
PY
sudo docker compose -f compose.g1.yaml config --quiet
sudo docker compose -f compose.g1.yaml up -d --no-deps devices
sudo docker compose -f compose.g1.yaml run -T --rm --no-deps --entrypoint haproxy edge -c -f /edge.cfg </dev/null
sudo docker compose -f compose.g1.yaml ps --format '{{.Name}} {{.Status}}'
