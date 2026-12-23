#!/usr/bin/env bash
# Runs next to the tests: when the app keeps a whole processor busy for 20 seconds, it writes down what it is doing.
# It also does that once while the test scrolls quickly (the test leaves the file cinebase-scrolling).
# Usage: freeze.sh <folder for the notes>
busy=0; n=0; turn=0
app() { ps -Ao pid,%cpu,comm | awk '/\/CineBase(TV)?\.app\/CineBase(TV)?$/ { print $1, int($2); exit }'; }
rm -f /tmp/cinebase-scrolling
while [ $n -lt 3 ]; do
  sleep 1; turn=$((turn + 1))
  if [ -f /tmp/cinebase-scrolling ]; then
    rm -f /tmp/cinebase-scrolling; read -r pid cpu <<< "$(app)"
    [ -n "$pid" ] && sample "$pid" 12 -file "$1/scroll.txt" > /dev/null 2>&1
  fi
  [ $((turn % 4)) -eq 0 ] || continue
  read -r pid cpu <<< "$(app)"
  if [ -n "$pid" ] && [ "${cpu:-0}" -ge 85 ]; then busy=$((busy + 1)); else busy=0; fi
  if [ $busy -ge 5 ]; then n=$((n + 1)); busy=0; sample "$pid" 2 -file "$1/freeze$n.txt" > /dev/null 2>&1; fi
done
