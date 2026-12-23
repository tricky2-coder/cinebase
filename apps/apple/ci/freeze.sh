#!/usr/bin/env bash
# Runs next to the tests: when the app keeps a whole processor busy for 20 seconds, it writes down what it is doing.
# Usage: freeze.sh <folder for the notes>
busy=0; n=0
while [ $n -lt 3 ]; do
  sleep 4
  read -r pid cpu <<< "$(ps -Ao pid,%cpu,comm | awk '/\/CineBase(TV)?\.app\/CineBase(TV)?$/ { print $1, int($2); exit }')"
  if [ -n "$pid" ] && [ "${cpu:-0}" -ge 85 ]; then busy=$((busy + 1)); else busy=0; fi
  if [ $busy -ge 5 ]; then n=$((n + 1)); busy=0; sample "$pid" 2 -file "$1/freeze$n.txt" > /dev/null 2>&1; fi
done
