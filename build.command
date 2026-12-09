#!/bin/zsh
# Spurgeons Hub — put only the portal into dist/, ready to publish.
#
# This exists for one reason. The folder this script sits in holds the API's
# source, the database migrations, and api/.dev.vars — which contains the
# church's database password. Publishing the folder would publish that file at
# a public address.
#
# So nothing is published except what is listed here, by name.

cd "$(dirname "$0")"
rm -rf dist
mkdir -p dist

cp index.html dist/
cp kharis-logo.png dist/
cp -R assets dist/

# Belt and braces: if anything that should never leave this machine has found
# its way in, stop rather than publish it.
if find dist -name '.dev.vars*' -o -name '.env*' -o -name '*.sql' | grep -q .; then
  echo "STOPPED: something that must not be published is in dist/."
  find dist -name '.dev.vars*' -o -name '.env*' -o -name '*.sql'
  exit 1
fi

echo "dist/ holds:"
find dist -type f | sed 's/^/  /'
