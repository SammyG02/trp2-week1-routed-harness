set -eu
mkdir -p /opt/pi && tar -xzf /vendor/pi-bundle-1.8.0-node22.23.5-linux-x64.tar.gz -C /opt/pi
export PATH=/opt/pi/bin:$PATH
cp -r /task-src /work && cd /work
export PI_CODING_AGENT_DIR=/out/pi-config COPPERLINE_TRACE_DIR=/out/traces

printf '%s' "The tests in tests/test_tokens.py fail. First use the delegate tool once (kind search) to find which function the tests call and where it is defined. Then fix the bug in the code (not the tests). Check with: python -m unittest -v. Keep the change minimal." | \
 timeout 900 pi --print --mode json --session-dir /out/sessions --extension /repo/plugin/src/index.ts --provider copperline --model auto > /out/pi.jsonl 2>/out/pi.stderr
echo "exit $?"; python -m unittest 2>&1 | tail -1; git diff > /out/fix.diff
