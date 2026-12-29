#!/bin/bash
# Keeps the pictures and logs of a test in a branch of their own, test-<name>:  keep-test.sh <name> <result> <files or folders>...
name=$1 result=$2; shift 2
folder=$(mktemp -d)
for it in "$@"; do cp -r "$it" "$folder/" 2>/dev/null; done
find "$folder" -name 'orion-*.*' -size +1M -delete          # the apps themselves are in the release
cd "$folder" && echo "$result ${GITHUB_SHA::7}" > result.txt
git init -q -b "test-$name" && git add -A
git -c user.name=github-actions -c user.email=github-actions@users.noreply.github.com commit -qm "Test of ${GITHUB_SHA::7}"
git push -qf "https://x-access-token:$GH_TOKEN@github.com/$GITHUB_REPOSITORY.git" "test-$name"
