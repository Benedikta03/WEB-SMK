@echo off
cd /d "%~dp0"
start "" "https://127.0.0.1:8098"
node server.js
pause