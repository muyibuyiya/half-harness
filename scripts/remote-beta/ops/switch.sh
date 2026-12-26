set -eu
cd deploy
sudo docker compose -f compose.g1.yaml run -T --rm --no-deps --entrypoint haproxy edge -c -f /edge.cfg </dev/null
rollback(){ sudo docker compose -f compose.beta.yaml up -d --no-deps edge </dev/null; }
trap rollback ERR
sudo docker compose -f compose.g1.yaml up -d --no-deps edge </dev/null
sleep 2
curl -sS --max-time 8 -o /dev/null -w 'pilot %{http_code}\n' https://relay-beta.halfharness.cn/issue
trap - ERR
curl -sS --max-time 18 --resolve devices.relay-beta.halfharness.cn:443:127.0.0.1 -o /dev/null -w 'g1 %{http_code}\n' https://devices.relay-beta.halfharness.cn/issue
