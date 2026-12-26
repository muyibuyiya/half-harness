set -eu
umask 077
mkdir -p g1-build
cd g1-build
test -f src.tgz || curl -fsSL https://codeload.github.com/tiann/tunwg/tar.gz/122a6d0e43585bed8782ceb893394104b6640589 -o src.tgz
echo "683bab2b270afa6c88d087d3250a78635fc650d71bfdedf9372739ba946d91af  src.tgz" |sha256sum -c -
tar xzf src.tgz --strip-components=1
python3 - <<'PY'
from pathlib import Path
p=Path('internal/tls.go')
s=p.read_text()
s=s[:s.index('if cert, err := le.GetCertificate')]+'return le.GetCertificate(hello)\n'+s[s.index('\t\t},\n\t}\n}',s.index('return zs.GetCertificate')):]
p.write_text(s.replace('"net"','').replace('Email:      SSLCertificateEmail(),','').replace('var zs *autocert.Manager',''))
PY
mkdir -p cache
sudo docker run --rm --cpus=1.4 --memory=1700m --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges -e HOME=/src/cache -e GOPATH=/src/cache/go -e CGO_ENABLED=0 -v "$PWD:/src" -w /src golang@sha256:4d2cf55d41880773be5cf6ad35fbdd53d3555d44e476a7892594482eac973bbe sh -ec '
go mod download
go mod verify
GOOS=windows GOARCH=amd64 go build -p 2 -trimpath -buildvcs=false -ldflags="-s -w -buildid=" -o hh-tunwg.exe ./tunwg
go list -m -f "{{if .Dir}}{{.Dir}}{{end}}" all >/tmp/modules
cp LICENSE NOTICES.txt
while read dir; do if test -f "$dir/LICENSE";then printf "\n%s\n" "$dir" >>NOTICES.txt; cat "$dir/LICENSE" >> NOTICES.txt;fi;done </tmp/modules
cat /usr/local/go/LICENSE >>NOTICES.txt
sha256sum hh-tunwg.exe
'
