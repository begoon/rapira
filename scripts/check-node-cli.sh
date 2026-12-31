#!/usr/bin/env bash
# Run dist/rapira.js under the current `node` on every text snippet and compare
# the output. Build the bundle first with `bun run cli:build`.
set -uo pipefail
cd "$(dirname "$0")/.."

checked=0 failed=0
for expected in tests/snippets/*.expected.txt; do
  program="${expected%.expected.txt}.rap"
  checked=$((checked + 1))
  if ! node dist/rapira.js "$program" </dev/null | diff -u "$expected" -; then
    echo "FAILED: $program" >&2
    failed=$((failed + 1))
  fi
done

echo "node $(node --version): $((checked - failed)) of $checked snippets passed"
[ "$checked" -gt 0 ] && [ "$failed" -eq 0 ]
