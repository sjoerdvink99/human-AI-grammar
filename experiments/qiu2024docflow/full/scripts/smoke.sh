#!/bin/bash
# End-to-end API smoke test against a running server (PORT default 3001).
set -e
B=http://localhost:${PORT:-3001}/api
poll() { while true; do r=$(curl -s $B/jobs/$1); s=$(echo "$r" | node -pe 'JSON.parse(require("fs").readFileSync(0)).status'); [ "$s" != running ] && { echo "$r"; return; }; sleep 2; done; }
CID=$(curl -s -X POST $B/corpus/sample | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')
echo corpus $CID
J=$(curl -s -X POST $B/encode -H 'content-type: application/json' -d "{\"corpusId\":\"$CID\",\"settings\":{\"network\":\"haiku\",\"textFields\":[\"title\",\"abstract\"]}}" | node -pe 'JSON.parse(require("fs").readFileSync(0)).jobId')
EID=$(poll $J | tee /dev/stderr | node -pe 'JSON.parse(require("fs").readFileSync(0)).result.embeddingId')
IDS=$(curl -s $B/corpus/$CID | node -pe 'JSON.stringify(JSON.parse(require("fs").readFileSync(0)).rows.map(r=>r.__id))')
J=$(curl -s -X POST $B/retrieve -H 'content-type: application/json' -d "{\"embeddingId\":\"$EID\",\"docIds\":$IDS,\"question\":\"How is COVID-19 transmitted?\"}" | node -pe 'JSON.parse(require("fs").readFileSync(0)).jobId')
R=$(poll $J); echo "$R" | node -pe 'const r=JSON.parse(require("fs").readFileSync(0)).result; JSON.stringify(r.scores.slice(0,30))'
TOP=$(echo "$R" | node -pe 'JSON.stringify(JSON.parse(require("fs").readFileSync(0)).result.scores.slice(0,25).map(s=>s.id))')
J=$(curl -s -X POST $B/categorize -H 'content-type: application/json' -d "{\"embeddingId\":\"$EID\",\"docIds\":$TOP,\"question\":\"How is COVID-19 transmitted?\",\"settings\":{\"k\":null}}" | node -pe 'JSON.parse(require("fs").readFileSync(0)).jobId')
poll $J
curl -s -X POST $B/project -H 'content-type: application/json' -d "{\"embeddingId\":\"$EID\",\"docIds\":$IDS}" | head -c 300; echo
