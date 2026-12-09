#!/bin/bash
# usage: run_checks.sh <tag>
cd "$(dirname "$0")/../../artifacts/mobile"
L="$(cd "$(dirname "$0")" && pwd)"; T=$1
node scripts/avatar/validate.mjs > $L/${T}_validate.txt 2>&1; echo "validate rc=$?" > $L/${T}_status.txt
node scripts/avatar/fitcheck.mjs > $L/${T}_fitcheck.txt 2>&1; echo "fitcheck rc=$?" >> $L/${T}_status.txt
node scripts/avatar/hatfit.mjs > $L/${T}_hatfit.txt 2>&1; echo "hatfit rc=$?" >> $L/${T}_status.txt
node scripts/avatar/budget.mjs > $L/${T}_budget.txt 2>&1; echo "budget rc=$?" >> $L/${T}_status.txt
echo done >> $L/${T}_status.txt
