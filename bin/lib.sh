# Shared helper for the stat-* scripts. POSIX sh compatible.

resolve_owner() {
  _p="$1"
  _dir=$(CDPATH= cd -- "$(dirname -- "$_p")" && pwd)
  _abs="$_dir/$(basename -- "$_p")"
  OWNER_REPO=$(git -C "$_dir" rev-parse --show-toplevel)
  OWNER_REL=${_abs#"$OWNER_REPO"/}
}
