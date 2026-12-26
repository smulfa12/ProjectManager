#!/bin/sh
# =============================================================
#  Build untuk hosting Cloudflare Pages (atau hosting statis lain).
#  Menyalin HANYA file yang dibutuhkan browser ke folder dist/ — file migrasi SQL,
#  Edge Function, README, dan file repo lain TIDAK ikut ter-publish.
#
#  Cloudflare Pages → Settings → Build:
#    Framework preset : None
#    Build command    : sh deploy/build.sh
#    Build output dir : dist
# =============================================================
set -eu
cd "$(dirname "$0")/.."

rm -rf dist
mkdir -p dist/service

# halaman & modul aplikasi
cp index.html boot.js app.js sw.js manifest.webmanifest dist/
cp -R program style dist/
cp service/*.js dist/service/          # hanya file .js langsung di service/ (tanpa database/ & functions/)

# header keamanan Cloudflare Pages (file ini tidak ikut ter-publish, hanya dibaca Cloudflare)
cp deploy/_headers dist/_headers

# pengaman: gagalkan build bila ada file yang tidak seharusnya ikut
bad=$(find dist -type f \( -name '*.sql' -o -name '*.ts' -o -name '*.md' -o -name '*.xlsx' -o -name '*.csv' -o -name '.*' \) | head -5)
if [ -n "$bad" ]; then
  echo "Build dibatalkan — file tidak boleh ikut di-deploy:"
  echo "$bad"
  exit 1
fi

echo "Build selesai: $(find dist -type f | wc -l | tr -d ' ') file di dist/"
