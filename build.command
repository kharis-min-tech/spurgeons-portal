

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
