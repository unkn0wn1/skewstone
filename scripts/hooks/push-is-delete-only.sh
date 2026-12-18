#!/bin/sh
# pre-push stdin is one line per ref: "<local ref> <local sha> <remote ref> <remote sha>".
# Git uses an all-zero local sha for a delete (40 zeros on sha-1, 64 on sha-256).
# Exit 0 only when there is at least one ref and every local sha is all zeros.
# An empty list is not a delete-only push: the caller still runs the checks.

saw=0
while read -r local_ref local_sha remote_ref remote_sha || [ -n "$local_ref" ]; do
  [ -n "$local_ref" ] || continue
  saw=1
  case $local_sha in
    *[!0]* | '') exit 1 ;;
  esac
done
[ "$saw" -eq 1 ]
