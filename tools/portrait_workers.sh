#!/usr/bin/env bash
# Launch one ephemeral Pi context per bird. Optional Pi provider/model flags
# can be passed through, e.g. bash tools/portrait_workers.sh --model NAME.
set -u
root=$(cd "$(dirname "$0")/.." && pwd)
command -v pi >/dev/null || { echo 'Pi CLI not found.' >&2; exit 1; }
logdir=$(mktemp -d "${TMPDIR:-/tmp}/pocket-portraits.XXXXXX") || exit 1
printf 'Worker drafts and logs: %s\n' "$logdir"
# Select a set explicitly; preserve the original default batch.
batch=2
if [[ ${1:-} == --batch ]]; then batch=${2:-}; shift 2 || exit 2; fi
flags=("$@")
paint() (
  set -e
  slug=$1 species=$2 direction=$3 reference=$4 brief=$5
  dest="$root/assets/birds/$slug.svg"
  if [[ -e $dest ]]; then echo "Skipping existing $slug"; exit 0; fi
  mkdir "$logdir/$slug"
  cd "$logdir/$slug"
  cp "$root/assets/birds/$reference.svg" reference.svg
  pi --print --no-session --tools read,write --no-context-files --no-skills "${flags[@]}" \
    "Paint an ORIGINAL field-guide portrait of $species, facing $direction. $brief. Read reference.svg for style; match the 360 by 240 composition, generous silhouette and restrained background at 110px wide. Write only portrait.svg here. Use self-contained vector paths, no scripts, external references or embedded images. Include an accessible species title. Do not copy the reference bird. Reply with the filename." \
    </dev/null >worker.log 2>&1 || { echo "$slug failed: see $PWD/worker.log" >&2; exit 1; }
  python3 - "$dest" <<'PY'
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
svg = Path('portrait.svg').read_bytes()
root = ET.fromstring(svg)
if root.tag != '{http://www.w3.org/2000/svg}svg' or root.get('viewBox', '').split() != ['0','0','360','240']:
    raise SystemExit('Unexpected SVG root or viewBox; retaining draft for review')
# Never overwrite previously reviewed art, including if two runs overlap.
with Path(sys.argv[1]).open('xb') as f:
    f.write(svg)
PY
  echo "Created $dest"
)
case "$batch" in
2)
paint atlantic-puffin 'Atlantic Puffin (Fratercula arctica)' left barn-owl 'Breeding bill, coastal ledge.' & p1=$!
paint blue-jay 'Blue Jay (Cyanocitta cristata)' right northern-cardinal 'Blue crest, barred wing, black necklace, white cheek.' & p2=$!
paint rainbow-lorikeet 'Rainbow Lorikeet (Trichoglossus moluccanus)' left northern-cardinal 'Hooked orange bill, blue head, orange breast, green wings, flowering branch.' & p3=$!
;;
3)
paint ruby-throated-hummingbird 'Ruby-throated Hummingbird (Archilochus colubris)' right northern-cardinal 'Hovering side-on at a trumpet flower; male iridescent ruby gorget, emerald back, tapered needle bill, swept blurred wing suggested by overlapping opaque vector shapes.' & p1=$!
paint shoebill 'Shoebill (Balaeniceps rex)' left roseate-spoonbill 'Large blue-grey marsh bird, gigantic deep wooden-shoe bill with hooked nail, pale eye, long legs in papyrus; keep bill clearly outlined against light marsh sky.' & p2=$!
paint eurasian-hoopoe 'Eurasian Hoopoe (Upupa epops)' right blue-jay 'Warm cinnamon body, raised fan crest with black-tipped feathers, broad black-and-white wing bars, slender downcurved bill, low sandy grassland perch.' & p3=$!
;;
4)
paint emperor-penguin 'Emperor Penguin (Aptenodytes forsteri)' left atlantic-puffin 'Adult upright on Antarctic fast ice, sloping black head, bright golden ear patch grading to pale yellow breast, long slender black beak with orange mandibular stripe. Distinguish from a king penguin.' & p1=$!
paint pileated-woodpecker 'Pileated Woodpecker (Dryocopus pileatus)' right blue-jay 'Clinging upright to the left side of a vertical snag, tail braced on bark, triangular scarlet crest, strong chisel bill, white neck stripes against charcoal plumage; keep head readable apart from trunk.' & p2=$!
paint resplendent-quetzal 'Resplendent Quetzal (Pharomachrus mocinno)' right rainbow-lorikeet 'Adult male on a cloud forest branch, rounded green crest, yellow bill, rich red breast, long flowing emerald upper-tail coverts sweeping away from perch. Compose plumes within frame without shrinking the body too far.' & p3=$!
;;
*) echo 'Expected --batch 2, 3 or 4' >&2; exit 2;;
esac
rc=0
for pid in "$p1" "$p2" "$p3"; do wait "$pid" || rc=1; done
exit "$rc"
