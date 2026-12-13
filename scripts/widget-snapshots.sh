#!/usr/bin/env bash
# Runs the instrumented widget render test on the (already booted) emulator, pulls the PNGs and logs.
# Invoked from the "Widget snapshots" workflow. Exit code = the test's exit code, but artifacts are always pulled.
set +e
mkdir -p snapshots
( cd android && ./gradlew --no-daemon :app:connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.package=app.rjtracker.pro > ../gradle-test.log 2>&1 )
code=$?
tail -60 gradle-test.log
tail -400 gradle-test.log > snapshots/gradle-tail.txt
adb pull /data/local/tmp/widget-shots/. snapshots/ 2>&1 | tail -2
ls snapshots | wc -l
adb logcat -d -s RJWidget:V AndroidRuntime:E 2>&1 | tail -300 > snapshots/logcat.txt
if [ "$code" -ne 0 ]; then
  MSG=$(grep -E -A12 "Widget render failures|error:|What went wrong|FAILED|AssertionError" gradle-test.log | head -70)
  echo "::error title=Widget snapshot run failed::${MSG}"
fi
exit $code
