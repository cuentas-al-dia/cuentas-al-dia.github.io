#!/bin/sh
# Comprobaciones del entorno: E1 a E11 de PF §4 (punto 7) y la de I0-3 (03-herramientas.md §3).
# Corre dentro del contenedor, por el envoltorio (subcomando verificar). E12 se mide desde Windows.
# Uso: sh entorno/verificar.sh sinred
#      sh entorno/verificar.sh instalar <puerto> [<puerto> ...]
# Cada línea dice OK, FALLA o INFO. Sale con 1 si alguna falla.
set -u
modo=${1:-}
[ $# -gt 0 ] && shift
fallas=0
ok() { echo "OK     $1 · $2"; }
falla() { echo "FALLA  $1 · $2"; fallas=$((fallas + 1)); }
info() { echo "INFO   $1 · $2"; }

case "$modo" in
  sinred) montajes_esperados="/app /app/node_modules /app/dist /app/test-results" ;;
  instalar) montajes_esperados="/app /app/node_modules /home/node/.npm" ;;
  *) echo "Uso: sh entorno/verificar.sh sinred | instalar <puerto> ..." >&2; exit 2 ;;
esac
echo "Servicio: $modo"

# E1: usuario sin privilegios.
uid=$(id -u)
if [ "$uid" = 1000 ]; then ok E1 "uid $uid"; else falla E1 "uid $uid"; fi

# E2: sin capacidades y sin poder ganar privilegios.
cap_eff=$(awk '/^CapEff/ {print $2}' /proc/self/status)
cap_bnd=$(awk '/^CapBnd/ {print $2}' /proc/self/status)
nnp=$(awk '/^NoNewPrivs/ {print $2}' /proc/self/status)
if [ "$cap_eff" = 0000000000000000 ] && [ "$cap_bnd" = 0000000000000000 ] && [ "$nnp" = 1 ]; then
  ok E2 "CapEff y CapBnd en cero, NoNewPrivs 1"
else
  falla E2 "CapEff $cap_eff, CapBnd $cap_bnd, NoNewPrivs $nnp"
fi

# E3: git no entrega credenciales.
if command -v git >/dev/null 2>&1; then
  if printf 'protocol=https\nhost=github.com\n\n' | GIT_TERMINAL_PROMPT=0 git credential fill 2>/dev/null | grep -q '^password='; then
    falla E3 "git credential fill entregó una contraseña"
  else
    ok E3 "git credential fill sin contraseña"
  fi
else
  ok E3 "no hay git en la imagen"
fi

# E4: sin agente SSH.
if [ -n "${SSH_AUTH_SOCK:-}" ]; then
  falla E4 "SSH_AUTH_SOCK está definida"
elif command -v ssh-add >/dev/null 2>&1 && ssh-add -l >/dev/null 2>&1; then
  falla E4 "hay un agente SSH con llaves"
else
  ok E4 "sin agente SSH"
fi

# E5: sin variables que traigan credenciales o canales al anfitrión.
sensibles=$(env | cut -d= -f1 | grep -E '^(SSH_AUTH_SOCK|GIT_ASKPASS|SSH_ASKPASS|REMOTE_CONTAINERS_IPC|VSCODE_.*|GITHUB_TOKEN|GH_TOKEN|NPM_TOKEN|NODE_AUTH_TOKEN|DOCKER_HOST)$' | tr '\n' ' ')
if [ -z "$sensibles" ]; then ok E5 "ninguna variable sensible ($(env | wc -l) variables en total)"; else falla E5 "$sensibles"; fi

# E6: sin configuración de git del anfitrión ni socket de Docker.
presentes=""
for f in "$HOME/.gitconfig" /etc/gitconfig /var/run/docker.sock /run/docker.sock; do
  [ -e "$f" ] && presentes="$presentes $f"
done
if [ -z "$presentes" ]; then ok E6 "sin .gitconfig, /etc/gitconfig ni socket de Docker"; else falla E6 "existen:$presentes"; fi

# E7: solo los montajes esperados, /app en solo lectura, y nada de insumos ni perfiles de navegador.
raros=""
while read -r punto opciones; do
  case "$punto" in
    / | /proc | /proc/* | /sys | /sys/* | /dev | /dev/* | /etc/hosts | /etc/hostname | /etc/resolv.conf | /usr/sbin/docker-init) continue ;;
  esac
  esperado=no
  for m in $montajes_esperados; do [ "$punto" = "$m" ] && esperado=si; done
  if [ "$esperado" = no ]; then raros="$raros $punto"; continue; fi
  if [ "$punto" = /app ] || { [ "$modo" = sinred ] && [ "$punto" = /app/node_modules ]; }; then
    case "$opciones" in ro | ro,*) ;; *) raros="$raros $punto(escribible)" ;; esac
  fi
done <<EOF
$(awk '{print $5, $6}' /proc/self/mountinfo)
EOF
if [ -z "$raros" ]; then ok E7 "montajes: $(echo $montajes_esperados)"; else falla E7 "montajes inesperados:$raros"; fi
hallados=$(find / \( -path /proc -o -path /sys \) -prune -o \( -iname insumos -o -iname 'User Data' \) -print 2>/dev/null | head -n 5)
if [ -z "$hallados" ]; then ok E7 "no existen carpetas insumos ni User Data"; else falla E7 "encontradas: $hallados"; fi

# E8: no se puede escribir en la carpeta de la app.
escribibles=""
rutas="/app/x /app/.git/hooks/x"
[ "$modo" = sinred ] && rutas="$rutas /app/node_modules/x"
for r in $rutas; do
  if touch "$r" 2>/dev/null; then escribibles="$escribibles $r"; rm -f "$r"; fi
done
if [ -z "$escribibles" ]; then ok E8 "no se puede escribir en: $rutas"; else falla E8 "se pudo escribir en:$escribibles"; fi

if [ "$modo" = sinred ]; then
  # E9: la configuración de npm que exige 03 §3.
  valores="$(npm config get ignore-scripts) $(npm config get min-release-age) $(npm config get allow-git) $(npm config get allow-remote) $(npm config get allow-file)"
  if [ "$valores" = "true 3 none none none" ]; then ok E9 "ignore-scripts, min-release-age, allow-git, allow-remote y allow-file: $valores"; else falla E9 "$valores"; fi

  # E10: un postinstall no corre; el control con --ignore-scripts=false sí lo corre.
  d=$(mktemp -d)
  mkdir -p "$d/paquete" "$d/proyecto"
  printf '{"name":"paquete-e10","version":"1.0.0","scripts":{"postinstall":"touch %s/marca"}}\n' "$d" > "$d/paquete/package.json"
  printf '{"name":"proyecto-e10","version":"1.0.0","private":true}\n' > "$d/proyecto/package.json"
  cp /app/.npmrc "$d/proyecto/.npmrc"
  opciones_e10="--allow-directory=all --install-links --offline --no-audit --no-fund"
  (cd "$d/proyecto" && npm install ../paquete $opciones_e10 >/dev/null 2>&1)
  if [ -e "$d/marca" ]; then
    falla E10 "el postinstall corrió con ignore-scripts=true"
  else
    (cd "$d/proyecto" && rm -rf node_modules package-lock.json && npm install ../paquete $opciones_e10 --ignore-scripts=false >/dev/null 2>&1)
    if [ -e "$d/marca" ]; then ok E10 "el postinstall no corre; el control sí lo corre"; else falla E10 "el control tampoco corrió el postinstall: la prueba no sirve"; fi
  fi
  rm -rf "$d"

  # E11: sin red.
  if node -e "fetch('https://registry.npmjs.org/', { signal: AbortSignal.timeout(5000) }).then(() => process.exit(0), () => process.exit(1))"; then
    falla E11 "hay red: el registro de npm responde"
  else
    ok E11 "sin red"
  fi
else
  # I0-3: el demonio de Docker sin TLS no responde, y qué servicios del PC responden.
  for p in "$@"; do
    if node -e "const s = require('node:net').connect({ host: 'host.docker.internal', port: Number(process.argv[1]), timeout: 3000 }); s.on('connect', () => process.exit(0)); s.on('timeout', () => process.exit(1)); s.on('error', () => process.exit(1));" "$p"; then
      r=responde
    else
      r="no responde"
    fi
    if [ "$p" = 2375 ]; then
      if [ "$r" = "no responde" ]; then ok I0-3 "host.docker.internal:2375 no responde"; else falla I0-3 "host.docker.internal:2375 responde"; fi
    else
      info I0-3 "host.docker.internal:$p $r"
    fi
  done
fi

echo "Fallas: $fallas"
[ "$fallas" -eq 0 ]
