#!/bin/sh
# Writes the HTML report of an ArchiMate file: report.sh <directory of Archi> <file> <directory>
# JAVA_HOME says where the Java is that Archi runs with.
set -eu

# What it keeps for the next run is in the way there, and of one that has not ended yet. In the
# directory of the report it also goes when this is killed, since that is then removed.
home=$3/.archi
mkdir -p "$home"
trap 'rm -rf "$home"' EXIT

# A plain background behind the names of lines. As it comes, Archi cuts a hole for each name instead,
# of which every one goes over the whole diagram: with hundreds of them, that takes minutes.
settings=$home/data/.metadata/.plugins/org.eclipse.core.runtime/.settings
mkdir -p "$settings"
printf 'eclipse.preferences.version=1\nconnectionLabelStrategy=1\n' \
  >"$settings/com.archimatetool.editor.prefs"

# It opens no window, but it draws the diagrams with a library that needs a screen. It also ends well
# after an error, which its output then tells; the templates of the report write a lot next to that.
GDK_BACKEND=x11 xvfb-run --auto-servernum "$JAVA_HOME/bin/java" \
  --add-modules=ALL-SYSTEM \
  -Duser.home="$home" \
  -Dfile.encoding=UTF-8 \
  -Dosgi.instance.area="$home/data" \
  -Dosgi.configuration.area="$home/configuration" \
  -jar "$1"/plugins/org.eclipse.equinox.launcher_*.jar \
  -application com.archimatetool.commandline.app \
  -nosplash \
  --xmlexchange.import "$2" \
  --html.createReport "$3" >"$home/output" 2>&1 || true

test -f "$3/index.html" || {
  cat "$home/output" "$home/data/.metadata/.log" 2>/dev/null | grep -E -m 3 'Exception|Error' >&2 ||
    tail -n 5 "$home/output" >&2
  exit 1
}
