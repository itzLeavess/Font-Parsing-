#!/bin/zsh

set -e

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
PORT=3000
URL="http://127.0.0.1:${PORT}/"
LOG_FILE="${PROJECT_DIR}/.test-server.log"

cd "$PROJECT_DIR"

if ! command -v npm >/dev/null 2>&1; then
  echo "npm was not found. Please install Node.js and npm first."
  read -r "?Press Enter to close..."
  exit 1
fi

if lsof -iTCP:"${PORT}" -sTCP:LISTEN -n -P >/dev/null 2>&1; then
  echo "Test server is already running on port ${PORT}."
else
  echo "Starting test server on port ${PORT}..."
  nohup npm run dev >"${LOG_FILE}" 2>&1 &
fi

echo "Opening ${URL}"

for _ in {1..30}; do
  if curl -fsS "${URL}" >/dev/null 2>&1; then
    open "${URL}"
    exit 0
  fi
  sleep 1
done

echo "The test server did not respond within 30 seconds."
echo "Check ${LOG_FILE} for details."
read -r "?Press Enter to close..."
exit 1
