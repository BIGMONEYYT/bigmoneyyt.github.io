#!/bin/bash
# sh4.sh kind dark(true|false) scene(body|fp|...) cols
cd "$(dirname "$0")"; timeout 110 python3 shot.py shots/u4_$1_$3.png ${4:-4} 0 j4_$3.js "const KIND='$1',DARK=$2;" 2>&1 | grep -v "agent-proxy\|google\|host" | tail -6
