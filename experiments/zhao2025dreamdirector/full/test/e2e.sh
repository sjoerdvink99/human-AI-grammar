#!/usr/bin/env bash
# Walks every process through the HTTP API. Usage: test/e2e.sh [port]  (server must be running)
set -euo pipefail
B=http://localhost:${1:-5199}/api
j() { python3 -c "import json,sys;d=json.load(sys.stdin);print(eval(sys.argv[1]))" "$1"; }
ID=$(curl -sf -X POST $B/sessions -H 'Content-Type: application/json' -d '{"clientName":"Test client"}' | j 'd["id"]')
P() { curl -sf -X POST $B/sessions/$ID/$1 -H 'Content-Type: application/json' -d "${2:-{\}}"; }
F() { curl -sf -X PUT $B/sessions/$ID/field/$1 -H 'Content-Type: application/json' -d "{\"value\":$2}"; }
waitimg() { for i in $(seq 1 200); do n=$(curl -sf $B/sessions/$ID | j "$1"); [ "$n" = "0" ] && return; sleep 3; done; echo timeout; exit 1; }
echo "session $ID"
echo "P1 condense:"; P condense '{"nightmare_text":"I am in my childhood house at night. A dark figure chases me through the corridors, the doors are locked and I cannot scream. I wake up sweating."}' | j 'd["dream_scene"]'
echo "P1 extract:"; P extract | j '[e["text"] for e in d["dream_elements"]]'
E=$(curl -sf $B/sessions/$ID | j 'json.dumps([e["id"] for e in d["dream_elements"][:2]])')
F selected_elements "$E" >/dev/null; F initial_emotions '["afraid","helpless"]' >/dev/null
F associations '"Moved house often as a child; father worked nights."' >/dev/null
F waking_triggers '"Work deadlines, sleeping alone."' >/dev/null
echo "P2 suggest:"; P suggest | j '[(s["kind"],s["text"]) for s in d["positive_suggestions"]]'
C=$(curl -sf $B/sessions/$ID | j 'json.dumps([s["id"] for s in d["positive_suggestions"][:3]])')
F selected_changes "$C" >/dev/null
F reprocess_instruction '"The figure becomes a friendly grandfather with a lantern who opens the doors to a garden."' >/dev/null
echo "P2 ending:"; P ending | j 'd["reprocessed_ending"]'
echo "P2 image prompt:"; P image-prompt | j 'd["image_prompt"][-1]["text"]'
P images >/dev/null; waitimg 'sum(i["status"]=="pending" for r in d["dream_images"] for i in r["images"])'
curl -sf $B/sessions/$ID | j '[(i["status"],i["caption"]) for i in d["dream_images"][-1]["images"]]'
echo "P3 refine:"; P refine '{"feedback":"Make it a bright morning and show the garden more."}' | j 'd["image_prompt"][-1]["text"]'
waitimg 'sum(i["status"]=="pending" for r in d["dream_images"] for i in r["images"])'
echo "P4 choose + meditation:"; F chosen_dream_image '{"round":2,"index":0}' >/dev/null
P meditation | j 'd["meditation_text"][:300]'
F text_review '{"approved":true,"comment":"ok"}' >/dev/null
printf 'fakeaudio' | curl -sf -X POST $B/sessions/$ID/audio -H 'Content-Type: audio/webm' --data-binary @- | j 'd["spoken_meditation"]'
F review_emotions '["calm","hopeful"]' | j 'd["review_emotions"]'
echo "P5 book:"; P book >/dev/null
for i in $(seq 1 200); do st=$(curl -sf $B/sessions/$ID | j 'd["book_status"]'); [ "$st" != running ] && break; sleep 3; done
curl -sf $B/sessions/$ID | j '(d["book_status"], d["book_error"], [s["title"] for s in d["scene_segments"]], [i["status"] for i in d["book_images"]], d["picture_book"])'
