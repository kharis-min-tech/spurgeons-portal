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

# The page itself must never be kept.
#
# Every file it asks for carries its own fingerprint, so a changed file is a
# changed address. That protects the files and not the page: a browser
# holding yesterday's index.html asks for yesterday's fingerprints, those
# addresses still answer, and the whole of yesterday's portal comes back
# looking perfectly whole. Ruth, 28 December 2026, on buttons that had been
# redrawn an hour earlier: "i dont know why you replaced this with this".
# Nothing had been replaced. She was being served the page she already had.
#
# no-cache does not mean do not keep it. It means ask first, every time,
# which with an ETag is a few bytes and no download when nothing has moved.
cat > dist/_headers <<'HEADERS'
/*
  Cache-Control: no-cache
HEADERS

if find dist -name '.dev.vars*' -o -name '.env*' -o -name '*.sql' | grep -q .; then
  echo "STOPPED: something that must not be published is in dist/."
  find dist -name '.dev.vars*' -o -name '.env*' -o -name '*.sql'
  exit 1
fi

echo "dist/ holds:"
find dist -type f | sed 's/^/  /'
