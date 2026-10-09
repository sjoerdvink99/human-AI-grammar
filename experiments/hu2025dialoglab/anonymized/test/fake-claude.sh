#!/bin/sh
# Stand-in for the claude CLI in tests: replies with JSON options or a fixed sentence.
input=$(cat)
case "$input" in
  *'"options"'*) echo '{"type":"result","is_error":false,"result":"{\"options\": [\"Hello there\", \"Where is the lantern?\", \"Give me that key\"]}"}' ;;
  *) echo '{"type":"result","is_error":false,"result":"You stand in a quiet place."}' ;;
esac
