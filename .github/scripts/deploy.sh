#!/usr/bin/env bash
set -euo pipefail

for name in SSH_HOST SSH_USER SSH_PASSWORD SSH_KNOWN_HOSTS DEPLOY_PATH RUNNER_TEMP; do
  if [[ -z "${!name:-}" ]]; then
    printf 'Missing configuration: %s\n' "$name" >&2
    exit 1
  fi
done

[[ "$SSH_HOST" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ]] || { echo 'Invalid SSH_HOST' >&2; exit 1; }
[[ "$SSH_USER" =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$ ]] || { echo 'Invalid SSH_USER' >&2; exit 1; }
[[ "$DEPLOY_PATH" =~ ^/[a-zA-Z0-9_./-]+$ ]] || { echo 'DEPLOY_PATH must be an absolute directory' >&2; exit 1; }
directory="${DEPLOY_PATH%/}"
if [[ "$directory" != /*/* || "$directory" == *'..'* || "$directory" == *'//'* ||
      "$directory/" == *'/./'* ]]; then
  echo 'Invalid DEPLOY_PATH' >&2
  exit 1
fi

umask 077
work="$(mktemp -d "$RUNNER_TEMP/dimateo-deploy.XXXXXXXX")"
known_hosts="$work/known_hosts"
printf '%s\n' "$SSH_KNOWN_HOSTS" > "$known_hosts"
export SSHPASS="$SSH_PASSWORD"
options=(-o "UserKnownHostsFile=$known_hosts" -o StrictHostKeyChecking=yes
  -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=2
  -o PreferredAuthentications=password,keyboard-interactive -o PubkeyAuthentication=no
  -o NumberOfPasswordPrompts=1)
target="$SSH_USER@$SSH_HOST"
staging=''
cleanup() {
  if [[ "$staging" =~ ^/tmp/dimateo-deploy\.[a-zA-Z0-9]{8}$ ]]; then
    sshpass -e ssh "${options[@]}" "$target" "rm -rf -- '$staging'" >/dev/null 2>&1 || true
  fi
  rm -f -- "$work/known_hosts" "$work/site.tar.gz" "$work/SHA256SUMS" "$work/files"
  rmdir -- "$work"
}
trap cleanup EXIT

# Select the public Vite output and give index.html the last position in the manifest.
(
  [[ -d dist && ! -L dist ]]
  cd dist
  [[ -d assets && ! -L assets ]]
  shopt -s globstar nullglob
  files=(favicon.svg manifest.webmanifest robots.txt sitemap.xml)
  for file in assets/**/*; do
    if [[ -d "$file" && ! -L "$file" ]]; then
      continue
    fi
    files+=("$file")
  done
  files+=(index.html)
  for file in "${files[@]}"; do
    [[ "$file" =~ ^[a-zA-Z0-9_./-]+$ && "$file" != *'..'* ]]
    [[ -s "$file" && -f "$file" && ! -L "$file" ]] || { echo "Invalid build file: $file" >&2; exit 1; }
  done
  grep -Fq 'rel="canonical" href="https://dimateo.creativecrafts.pl/"' index.html
  readarray -t entry_assets < <(grep -oE '/assets/[a-zA-Z0-9_./-]+\.(js|css)"' index.html | sed 's|^/||;s|"$||')
  if (( ${#entry_assets[@]} == 0 )); then
    echo 'Vite entry assets are missing from index.html' >&2
    exit 1
  fi
  for file in "${entry_assets[@]}"; do
    [[ -s "$file" && -f "$file" && ! -L "$file" ]] || { echo "Missing entry asset: $file" >&2; exit 1; }
  done
  printf '%s\n' "${files[@]}" > "$work/files"
  sha256sum -- "${files[@]}" > "$work/SHA256SUMS"
  tar -czf "$work/site.tar.gz" --verbatim-files-from -T "$work/files"
)

sshpass -e ssh "${options[@]}" "$target" "bash -s -- '$directory'" <<'PREFLIGHT'
set -euo pipefail
directory="$1"
if [[ ! -d "$directory" || -L "$directory" || ! -w "$directory" ]]; then
  echo 'The destination must be an existing writable directory.' >&2
  exit 1
fi
index="$directory/index.html"
if [[ -e "$index" || -L "$index" ]] &&
   { [[ ! -f "$index" || -L "$index" ]] ||
     ! grep -Fq 'rel="canonical" href="https://dimateo.creativecrafts.pl/"' "$index"; }; then
  echo 'The destination already contains a different website.' >&2
  exit 1
fi
command -v tar >/dev/null
command -v sha256sum >/dev/null
PREFLIGHT

staging="$(sshpass -e ssh "${options[@]}" "$target" 'umask 077; mktemp -d /tmp/dimateo-deploy.XXXXXXXX')"
[[ "$staging" =~ ^/tmp/dimateo-deploy\.[a-zA-Z0-9]{8}$ ]] || { echo 'Invalid staging directory' >&2; exit 1; }
sshpass -e scp "${options[@]}" "$work/site.tar.gz" "$work/SHA256SUMS" "$work/files" "$target:$staging/"

sshpass -e ssh "${options[@]}" "$target" "bash -s -- '$directory' '$staging'" <<'REMOTE'
set -euo pipefail
umask 022
directory="$1"
staging="$2"
mkdir "$staging/site"
tar -xzf "$staging/site.tar.gz" -C "$staging/site" --no-same-owner --no-same-permissions
cd "$staging/site"
sha256sum --strict -c "$staging/SHA256SUMS"

# Check every destination before publishing any file.
while IFS= read -r file; do
  [[ -f "$file" && ! -L "$file" ]]
  parent="$directory"
  relative="${file%/*}"
  if [[ "$relative" != "$file" ]]; then
    IFS=/ read -ra parts <<< "$relative"
    for part in "${parts[@]}"; do
      parent="$parent/$part"
      [[ ! -L "$parent" && ( ! -e "$parent" || -d "$parent" ) ]]
    done
  fi
  [[ ! -L "$directory/$file" && ! -d "$directory/$file" ]]
done < "$staging/files"

while IFS= read -r file; do
  (
    destination="$directory/$file"
    mkdir -p -m 755 -- "${destination%/*}"
    temporary="$(mktemp "${destination%/*}/.${destination##*/}.deploy.XXXXXXXX")"
    trap 'rm -f -- "$temporary"' EXIT
    cat -- "$file" > "$temporary"
    chmod 644 "$temporary"
    mv -fT -- "$temporary" "$destination"
  )
done < "$staging/files"
REMOTE
