#!/bin/bash
# Installs packages on GitHub's Ubuntu:  get-packages.sh <package>...
# The download sometimes stands still for good, so it is stopped after a while and tried again.
for _ in 1 2 3; do
  sudo timeout -k 5 90 apt-get update -q && sudo timeout -k 5 120 apt-get install -yq --no-install-recommends --download-only "$@" && break
done
sudo timeout -k 5 150 apt-get install -yq --no-install-recommends "$@"
