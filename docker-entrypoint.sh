#!/bin/sh
# Make sure the data folder belongs to the app user (Docker creates bind-mounted folders as root),
# then run the server as that user instead of root.
set -e
if [ "$(id -u)" = "0" ]; then
  mkdir -p "${DATA_DIR:-/data}"
  chown -R node:node "${DATA_DIR:-/data}"
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"
