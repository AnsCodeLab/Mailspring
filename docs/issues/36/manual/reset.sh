#!/bin/bash
rm -rf /tmp/ms36/app/cfg && mkdir -p /tmp/ms36/app/cfg
CONFIG_DIR_PATH=/tmp/ms36/app/cfg IDENTITY_SERVER=unknown /run/media/anscodelab/DATA/GenericWork/Mailspring-merge/app/mailsync --mode migrate </dev/null >/dev/null 2>&1
python3 /tmp/ms36/app/fixture.py
: > /tmp/ms36/app/requests.jsonl
