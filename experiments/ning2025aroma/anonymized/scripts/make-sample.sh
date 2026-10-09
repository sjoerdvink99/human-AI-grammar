#!/bin/sh
# Builds samples/sandwich.mp4: a 3-step how-to video with on-screen text and narration (macOS `say`).
set -e
cd "$(dirname "$0")/.."
FF=$(node -e "process.stdout.write(require('ffmpeg-static'))")
T=$(mktemp -d)
say -o "$T/n.aiff" "How to make a peanut butter sandwich. [[slnc 1500]] Step one. Lay two slices of bread side by side on a plate. [[slnc 2500]] Step two. Spread one tablespoon of peanut butter evenly on the left slice, all the way to the edges. [[slnc 2500]] Step three. Put the right slice on top, press gently, and cut the sandwich diagonally into two triangles. [[slnc 1500]] Enjoy."
DUR=$("$FF" -i "$T/n.aiff" 2>&1 | sed -n 's/.*Duration: \([0-9:.]*\).*/\1/p' | awk -F: '{print $1*3600+$2*60+$3+1}')
SEG=$(echo "$DUR" | awk '{print $1/4}')
"$FF" -y -loglevel error \
  -f lavfi -i "color=c=0x8d6e63:s=640x360:d=$SEG" \
  -f lavfi -i "color=c=0xffe0b2:s=640x360:d=$SEG" \
  -f lavfi -i "color=c=0xffcc80:s=640x360:d=$SEG" \
  -f lavfi -i "color=c=0xa5d6a7:s=640x360:d=$SEG" \
  -i "$T/n.aiff" \
  -filter_complex "[0]drawtext=fontfile=/System/Library/Fonts/Supplemental/Arial.ttf:text='Peanut butter sandwich':fontsize=40:fontcolor=white:x=(w-tw)/2:y=(h-th)/2[a];[1]drawtext=fontfile=/System/Library/Fonts/Supplemental/Arial.ttf:text='Step 1 - two slices of bread on a plate':fontsize=26:x=(w-tw)/2:y=(h-th)/2[b];[2]drawtext=fontfile=/System/Library/Fonts/Supplemental/Arial.ttf:text='Step 2 - spread 1 tbsp peanut butter on left slice':fontsize=24:x=(w-tw)/2:y=(h-th)/2[c];[3]drawtext=fontfile=/System/Library/Fonts/Supplemental/Arial.ttf:text='Step 3 - close and cut diagonally':fontsize=26:x=(w-tw)/2:y=(h-th)/2[d];[a][b][c][d]concat=n=4:v=1:a=0[v]" \
  -map "[v]" -map 4:a -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest -metadata title="Peanut butter sandwich" samples/sandwich.mp4
rm -rf "$T"
echo "wrote samples/sandwich.mp4"
