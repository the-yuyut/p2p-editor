#!/bin/sh
set -eu

yarn install --frozen-lockfile

exec yarn "$@"
