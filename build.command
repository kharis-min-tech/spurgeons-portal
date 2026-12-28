#!/bin/sh


cd "$(dirname "$0")"
rm -rf dist
mkdir -p dist

cp index.html dist/
cp kharis-logo.png dist/
cp -R assets dist/

# A browser is told to check back before using what it has. A browser that
# has been left open for a fortnight, or a page saved to a phone's home
# screen, does not always listen, and then the church is looking at last
# week's portal and nothing anybody ships ever appears.
#
# So every file is asked for by its own fingerprint. Change the file and the
# address changes with it, and there is nothing left to hold on to. Leave the
# file alone and the address does not move, so the browser rightly keeps it.
for ref in $(grep -o 'assets/[A-Za-z0-9._/-]*\.\(js\|css\|jpg\|png\|svg\|webp\)' index.html | sort -u); do
  if [ ! -f "dist/$ref" ]; then
    echo "STOPPED: index.html asks for $ref and there is no such file."
    exit 1
  fi
  stamp=$(md5 -q "dist/$ref" | cut -c1-10)
  pattern=$(printf '%s' "$ref" | sed 's/\./\\./g')
  sed -i '' "s|\"$pattern\"|\"$ref?v=$stamp\"|g" dist/index.html
done

if grep -q 'assets/[A-Za-z0-9._/-]*\.\(js\|css\|jpg\|png\|svg\|webp\)"' dist/index.html; then
  echo "STOPPED: something in dist/index.html is still asked for without a fingerprint."
  grep -n 'assets/[A-Za-z0-9._/-]*\.\(js\|css\|jpg\|png\|svg\|webp\)"' dist/index.html
  exit 1
fi

if find dist -name '.dev.vars*' -o -name '.env*' -o -name '*.sql' | grep -q .; then
  echo "STOPPED: something that must not be published is in dist/."
  find dist -name '.dev.vars*' -o -name '.env*' -o -name '*.sql'
  exit 1
fi

echo "dist/ holds:"
find dist -type f | sed 's/^/  /'
