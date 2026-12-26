set -eu
umask 077
cd v2-state/registry
python3 - <<'PY'
from pathlib import Path
import json,re,os
f=Path('hosts.json')
lst=json.loads(f.read_text())
new=Path('new.json')
h=json.loads(new.read_text())
assert set(h)=={'id','hash'} and re.fullmatch('[a-zA-Z0-9_-]{43}',h['id']) and re.fullmatch('[a-f0-9]{64}',h['hash'])
if h not in lst: lst.append(h)
assert len({e['id'] for e in lst})==len(lst)
temp=Path('hosts.next')
temp.write_text(json.dumps(lst))
os.replace(temp,f)
new.unlink()
print('registered hosts',len(lst))
PY
