#!/bin/sh
# Sestaví index.html ze src/ (potřebuje Node.js): ./build.sh
set -e
npm i --no-save three@0.170.0 esbuild >/dev/null
npx esbuild src/app.js --bundle --minify --format=iife --outfile=/tmp/koule-app.js
python3 -c "js=open('/tmp/koule-app.js').read().replace('</script','<\\\\/script');open('index.html','w').write(open('src/template.html').read().replace('/*APP*/',js))"
