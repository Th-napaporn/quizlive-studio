#!/bin/bash
cd "$(dirname "$0")"
echo "🚀 กำลังเปิด QuizLive Studio..."
(sleep 1.2 && open "http://localhost:8080") &
python3 server.py
