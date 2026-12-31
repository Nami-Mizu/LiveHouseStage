#!/bin/sh
# Start Nginx through the stock image entrypoint (which renders
# /etc/nginx/templates/default.conf.template), and reload Nginx periodically so
# certificates renewed by the certbot container are picked up without a
# manual restart.
#
# The reload loop is a background child; Nginx itself is PID 1 via exec. That
# way, if Nginx dies or the entrypoint fails, the container exits (instead of
# staying "up" with a dead web server) and the restart policy can recover it.
set -eu

(
  while :; do
    sleep 21600
    nginx -s reload 2>/dev/null || true
  done
) &

exec /docker-entrypoint.sh nginx -g 'daemon off;'
