#!/bin/bash
# Turns the output of `npm test` into a few plain lines.
results="$1"
failed=$(sed '/failing tests:/q' "$results" | grep '✖' | grep -v 'failing tests' |
  sed -E 's/^ *✖ /- /; s/ \([0-9.]+m?s\)$//')
if [ -z "$failed" ]; then
  echo "### ✓ All $(grep -oE 'pass [0-9]+' "$results" | tail -1 | grep -oE '[0-9]+') checks passed"
else
  echo "### ✗ These checks failed"
  echo "$failed"
  echo
  echo "Details: open the job **Portal**, then the step **Run all checks**, and scroll to *failing tests*."
fi
