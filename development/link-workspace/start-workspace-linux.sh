#!/bin/sh
# Optional per-process allocator policy for glibc. Keep operator overrides.
set -eu
case "$(getconf GNU_LIBC_VERSION 2>/dev/null || true)" in
  glibc\ *)
    export MALLOC_ARENA_MAX="${MALLOC_ARENA_MAX-2}"
    export MALLOC_TRIM_THRESHOLD_="${MALLOC_TRIM_THRESHOLD_-131072}"
    ;;
esac
exec node "$(dirname "$0")/start-workspace.mjs" "$@"
