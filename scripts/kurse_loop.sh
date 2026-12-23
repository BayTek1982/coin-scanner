#!/usr/bin/env bash
# Dauerlauf für die Aktienkurse (statt unzuverlässiger GitHub-Zeitpläne):
# alle 10 Min. 5-Minuten-Kurse (markt.py intraday), alle 30 Min. Kurse (stocks.py).
# Arbeitet Mo-Fr 06:00-23:59 UTC, wartet sonst; max. ca. 5 Std. 40 Min. pro Lauf, danach startet er sich selbst neu.
set -u
git config user.name "kurs-bot"
git config user.email "kurs-bot@users.noreply.github.com"
ENDE=$((SECONDS + 340*60))
n=0
im_fenster() { [ "$(date -u +%u)" -le 5 ] && [ "$(date -u +%H)" -ge 6 ]; }
# Startet die täglichen Berechnungen (Risiko, Hitze) pünktlich; die GitHub-Zeitpläne kommen oft Stunden zu spät und bleiben nur Reserve.
# $1 Workflow, $2 früheste Uhrzeit UTC (HHMM), $3 letzter Wochentag (5 = nur Mo-Fr), $4 Merkername
taeglich() {
  local heute; heute=$(date -u +%F)
  [ "$(eval echo "\${$4:-}")" = "$heute" ] && return
  [ "$(date -u +%u)" -le "$3" ] || return
  [ "$((10#$(date -u +%H%M)))" -ge "$((10#$2))" ] || return
  local n; n=$(gh run list -R "$GITHUB_REPOSITORY" --workflow "$1" --limit 20 --json createdAt,status,conclusion \
    --jq "[.[]|select(.createdAt>=\"${heute}T${2:0:2}:${2:2:2}\" and (.status!=\"completed\" or .conclusion==\"success\"))]|length") || return
  if [ "$n" = "0" ]; then gh workflow run "$1" --ref main -R "$GITHUB_REPOSITORY" && echo "$1 gestartet" || return; fi
  eval "$4=$heute"
}
while [ $SECONDS -lt $ENDE ]; do
  taeglich risk.yml 0020 7 MERK_RISK
  taeglich stock-risk.yml 2240 5 MERK_AKTIEN
  # außerhalb der Handelszeit (Nacht, Wochenende) nur warten, damit die Kette nie abreißt
  if ! im_fenster; then sleep 600; continue; fi
  start=$SECONDS
  if python markt.py intraday; then
    ( cd markt_out && rm -rf .git && git init -q && git checkout -q -b markt-data && git add . \
      && git -c user.name=kurs-bot -c user.email=kurs-bot@users.noreply.github.com commit -q -m "Markt Tagesverlauf $(date -u +%H:%MZ)" \
      && git push -q -f "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" markt-data ) || echo "Tagesverlauf: Hochladen fehlgeschlagen"
  fi
  if [ $((n % 3)) -eq 0 ]; then
    if python stocks.py; then
      git add data/
      if ! git diff --staged --quiet; then
        git commit -q -m "Kurse aktualisiert"
        for i in 1 2 3 4; do git pull -q --rebase origin main && git push -q origin HEAD:main && ok=1 && break; ok=0; git rebase --abort 2>/dev/null; sleep $((i*5)); done
        # hängt das Hochladen fest: sauber auf den Stand von GitHub zurück, nächste Runde versucht es neu
        [ "${ok:-1}" = 0 ] && git fetch -q origin main && git reset -q --hard origin/main
      fi
    fi
  fi
  # Kerzen (alle 2 Std.) und Russell 2000 (alle 2 Std. zur US-Zeit): die GitHub-Zeitpläne fallen oft aus
  if [ $((n % 12)) -eq 0 ]; then
    gh workflow run gz-stocks.yml --ref main -R "$GITHUB_REPOSITORY" || true
    h=$(date -u +%H); if [ "$h" -ge 14 ]; then gh workflow run russell.yml --ref main -R "$GITHUB_REPOSITORY" || true; fi
  fi
  n=$((n+1))
  rest=$((600 - (SECONDS - start)))
  [ $rest -gt 0 ] && sleep $rest
done
# immer den nächsten Lauf anstoßen (auch nachts/am Wochenende), damit die Kette nie abreißt
for i in 1 2 3; do gh workflow run kurse-live.yml --ref main -R "$GITHUB_REPOSITORY" && echo "Nächster Lauf gestartet" && break; sleep 20; done
